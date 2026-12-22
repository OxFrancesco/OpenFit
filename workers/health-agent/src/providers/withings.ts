import { reading, sportFromLabel, wearableDay, type DayMetric, type WearableRecord } from "../../../../shared/wearables";
import { HttpError } from "../http";
import { addDays, allPages, asId, asList, asRecord, asText, bearer, collect, isoDay, joinDays, providerJson, sumReadings, Unauthorized, type Json } from "./http";
import { oauth2, setting } from "./oauth2";
import type { Fetch, ProviderModule, SyncContext } from "./types";

// Docs: https://developer.withings.com/api-reference
const API = "https://wbsapi.withings.net";
const SOURCE = "withings";
const MINUTE = 1 / 60;

const MEASURES: Record<number, DayMetric> = {
  1: "weight",
  5: "lean-body-mass",
  6: "body-fat",
  9: "blood-pressure-diastolic",
  10: "blood-pressure-systolic"
};
const AMBIGUOUS_USER = 1;

const CATEGORIES: Record<number, string> = {
  1: "Walk", 2: "Run", 3: "Hiking", 4: "Skating", 5: "BMX cycling", 6: "Cycling", 7: "Swimming", 8: "Surfing", 12: "Tennis", 16: "Weight lifting",
  17: "Fitness", 18: "Elliptical", 19: "Pilates", 20: "Basketball", 21: "Soccer", 28: "Yoga", 30: "Boxing", 34: "Skiing", 36: "Workout",
  187: "Rowing", 188: "Zumba", 195: "Climbing", 272: "Multi-sport", 306: "Indoor walk", 307: "Indoor run", 308: "Indoor cycling",
  498: "Trail run", 546: "CrossFit", 550: "HIIT", 552: "Stretching"
};
const NO_ACTIVITY = 128;

/** Withings answers HTTP 200 for errors and puts the real result in `status`. */
function body(payload: unknown): Json {
  const { body: content, status } = asRecord(payload);
  if (status === 0) return asRecord(content);
  if (status === 401 || (typeof status === "number" && status >= 100 && status <= 102)) throw new Unauthorized("Withings");
  if (status === 601) throw new HttpError(429, "Withings is limiting requests. Try again later.");
  throw new HttpError(502, "Withings returned an error", { bodyStatus: status });
}

export const withings: ProviderModule = {
  ...oauth2({
    id: SOURCE,
    clientId: "WITHINGS_CLIENT_ID",
    clientSecret: "WITHINGS_CLIENT_SECRET",
    tokenUrl: `${API}/v2/oauth2`,
    scopes: ["user.metrics", "user.activity"],
    scopeSeparator: ",",
    extraTokenParams: { action: "requesttoken" },
    refusedRefresh: [401],
    // In the body, 503 means "invalid params", which includes a dead refresh token. As an HTTP status it is only an outage.
    refusedRefreshBody: [503],
    unwrap: body,
    identify: async (token) => {
      const id = asId(token.userid);
      if (!id) throw new HttpError(502, "Withings returned an invalid token response");
      return { id };
    }
  }),

  async revoke(credential, env, fetchImpl) {
    const clientId = setting(env, "WITHINGS_CLIENT_ID");
    const secret = setting(env, "WITHINGS_CLIENT_SECRET");
    const timestamp = String(Math.floor(Date.now() / 1000));
    const nonce = asText(
      body(await post(fetchImpl, "/v2/signature", { action: "getnonce", client_id: clientId, timestamp, signature: await hmacHex(secret, `getnonce,${clientId},${timestamp}`) })).nonce
    );
    if (!nonce) throw new HttpError(502, "Withings disconnect failed");
    body(await post(fetchImpl, "/v2/oauth2", {
      action: "revoke", client_id: clientId, nonce, signature: await hmacHex(secret, `revoke,${clientId},${nonce}`), userid: credential.externalAccountId
    }));
  },

  async sync(context) {
    const days = { startdateymd: isoDay(context.start), enddateymd: isoDay(addDays(context.end, 1)) };
    const result = await collect({
      "Body measurements": async () => measurements(context),
      Activity: async () =>
        (await series(context, "/v2/measure", { action: "getactivity", ...days, data_fields: "steps,distance,calories,totalcalories,moderate,intense" }, "activities")).map((item) =>
          wearableDay(SOURCE, String(item.date), {
            steps: reading(item.steps, 0),
            distance: reading(item.distance, 0),
            "active-energy-burned": reading(item.calories, 0),
            "total-calories": reading(item.totalcalories),
            "active-minutes": sumReadings([item.moderate, item.intense], MINUTE)
          })
        ),
      Workouts: async () =>
        (await series(context, "/v2/measure", { action: "getworkouts", ...days, data_fields: "calories,distance,steps,hr_average,hr_max,elevation,pause_duration" }, "series")).map(workout),
      Sleep: async () =>
        (await series(context, "/v2/sleep", {
          action: "getsummary", ...days,
          data_fields: "total_sleep_time,lightsleepduration,remsleepduration,deepsleepduration,wakeupduration,rr_average"
        }, "series")).flatMap((item) => [
          sleep(item),
          wearableDay(SOURCE, String(item.date), { "daily-respiratory-rate": reading(asRecord(item.data).rr_average) })
        ])
    });
    return { ...result, records: joinDays(result.records) };
  }
};

function post(fetchImpl: Fetch, path: string, params: Record<string, string>, accessToken?: string) {
  return providerJson(fetchImpl, "Withings", `${API}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", ...(accessToken ? bearer(accessToken) : null) },
    body: new URLSearchParams(params).toString()
  });
}

function pages({ accessToken, fetchImpl }: SyncContext, path: string, params: Record<string, string>, onPage: (content: Json) => Json[]) {
  return allPages(async (offset) => {
    const content = body(await post(fetchImpl, path, { ...params, ...(offset ? { offset } : null) }, accessToken));
    return { items: onPage(content), next: content.more ? asId(content.offset) : null };
  });
}

function series(context: SyncContext, path: string, params: Record<string, string>, key: string) {
  return pages(context, path, params, (content) => asList(content[key]));
}

async function measurements(context: SyncContext): Promise<(WearableRecord | null)[]> {
  let timeZone = "UTC";
  const groups = await pages(
    context,
    "/measure",
    {
      action: "getmeas",
      meastypes: Object.keys(MEASURES).join(","),
      category: "1",
      startdate: String(Math.floor(context.start.getTime() / 1000)),
      enddate: String(Math.ceil(context.end.getTime() / 1000))
    },
    (content) => {
      timeZone = asText(content.timezone) ?? timeZone;
      return asList(content.measuregrps);
    }
  );
  const byDay = new Map<string, Map<DayMetric, number[]>>();
  for (const group of groups) {
    // Withings could not tell which household member stepped on the scale.
    if (group.attrib === AMBIGUOUS_USER) continue;
    const seconds = Number(group.date);
    if (!Number.isFinite(seconds)) continue;
    const date = dayInZone(seconds * 1000, timeZone);
    const day = byDay.get(date) ?? new Map<DayMetric, number[]>();
    byDay.set(date, day);
    for (const measure of asList(group.measures)) {
      const metric = MEASURES[Number(measure.type)];
      const value = reading(Number(measure.value) * 10 ** Number(measure.unit));
      if (metric && value !== null) day.set(metric, [...(day.get(metric) ?? []), value]);
    }
  }
  return [...byDay].map(([date, metrics]) =>
    wearableDay(SOURCE, date, Object.fromEntries([...metrics].map(([metric, values]) => [metric, values.reduce((sum, value) => sum + value, 0) / values.length])))
  );
}

function dayInZone(ms: number, timeZone: string) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
  } catch {
    return isoDay(new Date(ms));
  }
}

function span(item: Json) {
  const [start, end] = [Number(item.startdate), Number(item.enddate)];
  return Number.isFinite(start) && Number.isFinite(end) && start > 0 && end > start
    ? { startTime: new Date(start * 1000).toISOString(), endTime: new Date(end * 1000).toISOString(), seconds: end - start }
    : null;
}

function workout(item: Json): WearableRecord | null {
  const time = span(item);
  if (!time || item.category === NO_ACTIVITY) return null;
  const data = asRecord(item.data);
  const name = CATEGORIES[Number(item.category)] ?? "Workout";
  const paused = reading(data.pause_duration, 0) ?? 0;
  return {
    kind: "activity",
    id: asId(item.id) ?? time.startTime,
    source: SOURCE,
    device: asText(item.model) ?? "Withings",
    name,
    sport: sportFromLabel(name),
    startTime: time.startTime,
    endTime: time.endTime,
    activeSeconds: Math.max(0, time.seconds - paused),
    distanceM: reading(data.distance),
    caloriesKcal: reading(data.calories),
    avgHeartRate: reading(data.hr_average),
    maxHeartRate: reading(data.hr_max),
    elevationGainM: null,
    steps: reading(data.steps)
  };
}

function sleep(item: Json): WearableRecord | null {
  const time = span(item);
  if (!time) return null;
  const data = asRecord(item.data);
  return {
    kind: "sleep",
    id: asId(item.id) ?? time.startTime,
    source: SOURCE,
    device: "Withings",
    startTime: time.startTime,
    endTime: time.endTime,
    nap: false,
    asleepMinutes: reading(data.total_sleep_time, 0, MINUTE),
    deepMinutes: reading(data.deepsleepduration, 0, MINUTE),
    lightMinutes: reading(data.lightsleepduration, 0, MINUTE),
    remMinutes: reading(data.remsleepduration, 0, MINUTE),
    awakeMinutes: reading(data.wakeupduration, 0, MINUTE)
  };
}

async function hmacHex(secret: string, message: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
  return [...signature].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
