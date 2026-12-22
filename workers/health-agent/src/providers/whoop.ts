import { reading, readableLabel, sportFromLabel, wearableDay, type WearableRecord } from "../../../../shared/wearables";
import { allPages, asId, asInstant, asRecord, asText, bearer, collect, dayAtOffset, joinDays, providerFetch, providerJson, type Json } from "./http";
import { oauth2 } from "./oauth2";
import type { ProviderModule, SyncContext } from "./types";

// Docs: https://developer.whoop.com/api
const API = "https://api.prod.whoop.com/developer/v2";
const SOURCE = "whoop";
const MS_TO_MINUTES = 1 / 60_000;
const KJ_TO_KCAL = 1 / 4.184;

export const whoop: ProviderModule = {
  ...oauth2({
    id: SOURCE,
    clientId: "WHOOP_CLIENT_ID",
    clientSecret: "WHOOP_CLIENT_SECRET",
    tokenUrl: "https://api.prod.whoop.com/oauth/oauth2/token",
    // `offline` is what makes WHOOP issue a refresh token.
    scopes: ["read:recovery", "read:cycles", "read:workout", "read:sleep", "offline"],
    extraRefreshParams: { scope: "offline" },
    identify: async () => ({ id: "whoop" })
  }),

  async revoke(credential, _env, fetchImpl) {
    await providerFetch(fetchImpl, "WHOOP", `${API}/user/access`, { method: "DELETE", headers: bearer(credential.accessToken) });
  },

  async sync(context) {
    const sleeps = list(context, "activity/sleep");
    const result = await collect({
      Workouts: async () => (await list(context, "activity/workout")).map(workout),
      Sleep: async () => (await sleeps).map(sleep),
      Recovery: async () => {
        const nights = new Map((await sleeps).map((item) => [asId(item.id), item]));
        return (await list(context, "recovery")).map((item) => {
          // A recovery has no date of its own; it belongs to the morning its sleep ended.
          const night = nights.get(asId(item.sleep_id));
          const woke = asInstant(night?.end) ?? asInstant(item.created_at);
          if (!woke || item.score_state !== "SCORED") return null;
          const score = asRecord(item.score);
          return wearableDay(SOURCE, dayAtOffset(woke, night?.timezone_offset), {
            "recovery-score": reading(score.recovery_score, 0),
            "daily-resting-heart-rate": reading(score.resting_heart_rate),
            "daily-heart-rate-variability": reading(score.hrv_rmssd_milli),
            "daily-oxygen-saturation": reading(score.spo2_percentage)
          });
        });
      },
      Energy: async () =>
        (await list(context, "cycle")).map((item) => {
          const start = asInstant(item.start);
          // The running cycle has no end yet, so its totals would look like a finished day.
          if (!start || !asInstant(item.end) || item.score_state !== "SCORED") return null;
          // A cycle runs from one bedtime to the next. Twelve hours in is always the day it describes.
          const midday = new Date(Date.parse(start) + 12 * 3_600_000).toISOString();
          return wearableDay(SOURCE, dayAtOffset(midday, item.timezone_offset), {
            "total-calories": reading(asRecord(item.score).kilojoule, 1, KJ_TO_KCAL),
            steps: reading(item.step_count, 0)
          });
        })
    });
    return { ...result, records: joinDays(result.records) };
  }
};

function list({ accessToken, end, fetchImpl, start }: SyncContext, path: string) {
  const request = allPages(async (token) => {
    const query = new URLSearchParams({ limit: "25", start: start.toISOString(), end: end.toISOString(), ...(token ? { nextToken: token } : null) });
    const page = asRecord(await providerJson(fetchImpl, "WHOOP", `${API}/${path}?${query}`, { headers: bearer(accessToken) }));
    return { items: Array.isArray(page.records) ? page.records.map(asRecord) : [], next: asText(page.next_token) };
  });
  // Shared by two data types; each still sees the failure through its own await.
  request.catch(() => undefined);
  return request;
}

function workout(item: Json): WearableRecord | null {
  const [id, startTime, endTime] = [asId(item.id), asInstant(item.start), asInstant(item.end)];
  if (!id || !startTime || !endTime) return null;
  const score = asRecord(item.score);
  return {
    kind: "activity",
    id,
    source: SOURCE,
    device: "WHOOP",
    name: readableLabel(asText(item.sport_name)),
    sport: sportFromLabel(asText(item.sport_name)),
    startTime,
    endTime,
    activeSeconds: null,
    distanceM: reading(score.distance_meter),
    caloriesKcal: reading(score.kilojoule, 1, KJ_TO_KCAL),
    avgHeartRate: reading(score.average_heart_rate),
    maxHeartRate: reading(score.max_heart_rate),
    elevationGainM: reading(score.altitude_gain_meter),
    steps: null
  };
}

function sleep(item: Json): WearableRecord | null {
  const [id, startTime, endTime] = [asId(item.id), asInstant(item.start), asInstant(item.end)];
  if (!id || !startTime || !endTime) return null;
  const stages = asRecord(asRecord(item.score).stage_summary);
  const [light, deep, rem] = [stages.total_light_sleep_time_milli, stages.total_slow_wave_sleep_time_milli, stages.total_rem_sleep_time_milli].map(
    (value) => reading(value, 0, MS_TO_MINUTES)
  );
  return {
    kind: "sleep",
    id,
    source: SOURCE,
    device: "WHOOP",
    startTime,
    endTime,
    nap: item.nap === true,
    asleepMinutes: light === null && deep === null && rem === null ? null : (light ?? 0) + (deep ?? 0) + (rem ?? 0),
    deepMinutes: deep,
    lightMinutes: light,
    remMinutes: rem,
    awakeMinutes: reading(stages.total_awake_time_milli, 0, MS_TO_MINUTES)
  };
}
