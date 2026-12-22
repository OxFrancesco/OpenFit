import { reading, readableLabel, sportFromLabel, wearableDay, type WearableRecord } from "../../../../shared/wearables";
import { HttpError } from "../http";
import { asId, asInstant, asList, asRecord, asText, bearer, collect, isoDay, joinDays, providerFetch, providerJson, ReauthRequired, Unauthorized, type Json } from "./http";
import type { Fetch, ProviderModule, SyncContext, TokenUpdate } from "./types";

// Endpoints from Garmin's own client: https://github.com/garmin/connect-personal-api-python
const API = "https://personal.connectapi.garmin.com";
const SOURCE = "garmin-personal";
const MINUTE = 1 / 60;
const PAGE_SIZE = 99;
const MAX_PAGES = 10;

export const garminPersonal: ProviderModule = {
  id: SOURCE,
  requiredEnv: ["GARMIN_PERSONAL_API_ENABLED"],

  async connectWithKey({ fetchImpl, key }) {
    try {
      const token = await accessToken(key, fetchImpl);
      return { ...token, externalAccountId: SOURCE, grantedScopes: [], provider: SOURCE, version: 1 };
    } catch (error) {
      if (error instanceof Unauthorized) throw new HttpError(400, "Garmin did not accept this key", { code: "invalid_key" });
      throw error;
    }
  },

  async refresh(credential, _env, fetchImpl) {
    try {
      return await accessToken(credential.refreshToken, fetchImpl);
    } catch (error) {
      if (error instanceof Unauthorized) throw new ReauthRequired("Garmin");
      throw error;
    }
  },

  // The key belongs to the user, who can delete it in Garmin Connect. OpenFit only forgets it.
  async revoke() {},

  async sync(context) {
    const range = { startDate: isoDay(context.start), endDate: context.lastDay };
    const get = (path: string) => providerJson(context.fetchImpl, "Garmin", `${API}${path}`, { headers: bearer(context.accessToken) });
    const result = await collect({
      Workouts: () => activities(context, range),
      Activity: async () =>
        asList(asRecord(await get(`/usersummary-service/v2/dailysummaries?${new URLSearchParams(range)}`)).data).map((item) => {
          const steps = asRecord(asRecord(item.movement).steps);
          const calories = asRecord(item.calories);
          return wearableDay(SOURCE, String(item.calendarDate), {
            steps: reading(steps.value, 0),
            distance: reading(steps.distanceInMeters, 0),
            "active-energy-burned": reading(calories.burnedActive, 0),
            "total-calories": reading(calories.burnedTotal),
            "daily-resting-heart-rate": reading(asRecord(item.heartRate).restingValue)
          });
        }),
      Sleep: async () => asList(await get(`/sleep-service/sleep/dailySleepSummariesByDate?${new URLSearchParams(range)}`)).map(sleep),
      HRV: async () =>
        asList(asRecord(await get(`/hrv-service/hrv/daily/${range.startDate}/${range.endDate}`)).hrvSummaries).map((item) =>
          wearableDay(SOURCE, String(item.calendarDate), { "daily-heart-rate-variability": reading(item.lastNightAvg) })
        ),
      Weight: async () =>
        asList(asRecord(await get(`/weight-service/weight/range/${range.startDate}/${range.endDate}?includeAll=true`)).dailyWeightSummaries)
          .flatMap((day) => asList(day.allWeightMetrics))
          .map((item) => wearableDay(SOURCE, String(item.calendarDate), { weight: kilograms(item.weight), "body-fat": reading(item.bodyFat) }))
    });
    return { ...result, records: joinDays(result.records) };
  }
};

/** Garmin Connect reports grams, but the personal API does not document its unit. No person weighs 1,000 kg or 1,000 g. */
function kilograms(value: unknown) {
  const weight = reading(value);
  return weight !== null && weight >= 1000 ? weight / 1000 : weight;
}

/** The response body is the bare token. Its own `exp` claim says how long it lasts. */
async function accessToken(key: string, fetchImpl: Fetch): Promise<TokenUpdate> {
  const response = await providerFetch(fetchImpl, "Garmin", `${API}/personalapitoken-service/personal-api/personal-api-key/token`, {
    method: "POST",
    headers: { Accept: "*/*", Authorization: `ApiKey ${key}` }
  });
  const token = (await response.text()).trim();
  let expires = Number.NaN;
  try {
    const claims = token.split(".")[1].replaceAll("-", "+").replaceAll("_", "/");
    expires = Number(asRecord(JSON.parse(atob(claims.padEnd(Math.ceil(claims.length / 4) * 4, "=")))).exp);
  } catch {
    // Handled below: a token whose lifetime we cannot read is not usable.
  }
  if (!Number.isFinite(expires)) throw new HttpError(502, "Garmin returned an unreadable token");
  return { accessToken: token, expiresAt: expires * 1000, refreshToken: key };
}

async function activities({ accessToken: token, fetchImpl }: SyncContext, range: { startDate: string; endDate: string }) {
  const records: (WearableRecord | null)[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const query = new URLSearchParams({ start: String(page * PAGE_SIZE), limit: String(PAGE_SIZE), ...range });
    const items = asList(
      await providerJson(fetchImpl, "Garmin", `${API}/activitylist-service/activities/search/activities?${query}`, { headers: bearer(token) })
    );
    records.push(...items.map(activity));
    if (items.length < PAGE_SIZE) break;
  }
  return records;
}

function activity(item: Json): WearableRecord | null {
  const [id, startTime, seconds] = [asId(item.activityId), asInstant(item.startTimeGMT), reading(item.duration)];
  if (!id || !startTime || !seconds) return null;
  const type = asText(asRecord(item.activityType).typeKey) ?? asText(item.activityType);
  return {
    kind: "activity",
    id,
    source: SOURCE,
    device: "Garmin",
    name: asText(item.activityName) ?? readableLabel(type),
    sport: sportFromLabel(type),
    startTime,
    endTime: new Date(Date.parse(startTime) + seconds * 1000).toISOString(),
    activeSeconds: reading(item.movingDuration) ?? seconds,
    distanceM: reading(item.distance),
    caloriesKcal: reading(item.calories),
    avgHeartRate: reading(item.averageHR),
    maxHeartRate: reading(item.maxHR),
    elevationGainM: reading(item.elevationGain),
    steps: reading(item.steps)
  };
}

function sleep(item: Json): WearableRecord | null {
  const [startTime, endTime] = [asInstant(item.sleepStartTimestampGMT), asInstant(item.sleepEndTimestampGMT)];
  if (!startTime || !endTime) return null;
  return {
    kind: "sleep",
    id: String(item.calendarDate),
    source: SOURCE,
    device: "Garmin",
    startTime,
    endTime,
    nap: false,
    asleepMinutes: reading(item.sleepTimeSeconds, 0, MINUTE),
    deepMinutes: reading(item.deepSleepSeconds, 0, MINUTE),
    lightMinutes: reading(item.lightSleepSeconds, 0, MINUTE),
    remMinutes: reading(item.remSleepSeconds, 0, MINUTE),
    awakeMinutes: reading(item.awakeSleepSeconds, 0, MINUTE)
  };
}
