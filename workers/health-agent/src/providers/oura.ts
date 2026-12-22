import { reading, readableLabel, sportFromLabel, wearableDay, type WearableRecord } from "../../../../shared/wearables";
import { addDays, allPages, asId, asInstant, asRecord, asText, bearer, collect, isoDay, joinDays, providerFetch, providerJson, sumReadings, type Json } from "./http";
import { oauth2 } from "./oauth2";
import type { ProviderModule, SyncContext } from "./types";

// Docs: https://cloud.ouraring.com/v2/docs
const API = "https://api.ouraring.com";
const SOURCE = "oura";
const MINUTE = 1 / 60;

export const oura: ProviderModule = {
  ...oauth2({
    id: SOURCE,
    clientId: "OURA_CLIENT_ID",
    clientSecret: "OURA_CLIENT_SECRET",
    tokenUrl: `${API}/oauth/token`,
    // No email or profile: OpenFit does not need them.
    scopes: ["daily", "heartrate", "workout", "spo2"],
    identify: async () => ({ id: "oura" })
  }),

  async revoke(credential, _env, fetchImpl) {
    await providerFetch(fetchImpl, "Oura", `${API}/oauth/revoke?${new URLSearchParams({ access_token: credential.accessToken })}`, { method: "POST" });
  },

  async sync(context) {
    const list = (type: string) => collection(context, type);
    const result = await collect({
      Workouts: async () => (await list("workout")).map(workout),
      Sleep: async () => {
        const nights = (await list("sleep")).filter((item) => item.type !== "deleted" && item.type !== "rest");
        return [
          ...nights.map(sleep),
          ...nights.filter((item) => item.type === "long_sleep").map((item) =>
            wearableDay(SOURCE, String(item.day), {
              "daily-heart-rate-variability": reading(item.average_hrv),
              "daily-resting-heart-rate": reading(item.lowest_heart_rate),
              "daily-respiratory-rate": reading(item.average_breath)
            })
          )
        ];
      },
      Activity: async () =>
        (await list("daily_activity")).map((item) =>
          wearableDay(SOURCE, String(item.day), {
            steps: reading(item.steps, 0),
            "active-energy-burned": reading(item.active_calories, 0),
            "total-calories": reading(item.total_calories),
            distance: reading(item.equivalent_walking_distance, 0),
            "active-minutes": sumReadings([item.high_activity_time, item.medium_activity_time], MINUTE)
          })
        ),
      Readiness: async () =>
        (await list("daily_readiness")).map((item) =>
          wearableDay(SOURCE, String(item.day), {
            "recovery-score": reading(item.score),
            "skin-temperature": reading(item.temperature_deviation, -20)
          })
        ),
      "Blood oxygen": async () =>
        (await list("daily_spo2")).map((item) =>
          wearableDay(SOURCE, String(item.day), { "daily-oxygen-saturation": reading(asRecord(item.spo2_percentage).average) })
        )
    });
    return { ...result, records: joinDays(result.records) };
  }
};

function collection({ accessToken, end, fetchImpl, start }: SyncContext, type: string) {
  return allPages(async (token) => {
    const query = new URLSearchParams({ start_date: isoDay(start), end_date: isoDay(addDays(end, 1)), ...(token ? { next_token: token } : null) });
    const page = asRecord(await providerJson(fetchImpl, "Oura", `${API}/v2/usercollection/${type}?${query}`, { headers: bearer(accessToken) }));
    return { items: Array.isArray(page.data) ? page.data.map(asRecord) : [], next: asText(page.next_token) };
  });
}

function workout(item: Json): WearableRecord | null {
  const [id, startTime, endTime] = [asId(item.id), asInstant(item.start_datetime), asInstant(item.end_datetime)];
  if (!id || !startTime || !endTime) return null;
  return {
    kind: "activity",
    id,
    source: SOURCE,
    device: "Oura Ring",
    name: asText(item.label) ?? readableLabel(asText(item.activity)),
    sport: sportFromLabel(asText(item.activity)),
    startTime,
    endTime,
    activeSeconds: null,
    distanceM: reading(item.distance),
    caloriesKcal: reading(item.calories),
    avgHeartRate: null,
    maxHeartRate: null,
    elevationGainM: null,
    steps: null
  };
}

function sleep(item: Json): WearableRecord | null {
  const [id, startTime, endTime] = [asId(item.id), asInstant(item.bedtime_start), asInstant(item.bedtime_end)];
  if (!id || !startTime || !endTime) return null;
  return {
    kind: "sleep",
    id,
    source: SOURCE,
    device: "Oura Ring",
    startTime,
    endTime,
    nap: item.type !== "long_sleep",
    asleepMinutes: reading(item.total_sleep_duration, 0, MINUTE),
    deepMinutes: reading(item.deep_sleep_duration, 0, MINUTE),
    lightMinutes: reading(item.light_sleep_duration, 0, MINUTE),
    remMinutes: reading(item.rem_sleep_duration, 0, MINUTE),
    awakeMinutes: reading(item.awake_time, 0, MINUTE)
  };
}
