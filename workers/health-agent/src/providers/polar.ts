import { reading, readableLabel, sportFromLabel, wearableDay, type WearableRecord } from "../../../../shared/wearables";
import { HttpError } from "../http";
import { addDays, asId, asInstant, asList, asRecord, asText, bearer, collect, isoDay, joinDays, providerFetch, providerJson, type Json } from "./http";
import { oauth2 } from "./oauth2";
import type { ProviderModule } from "./types";

// Docs: https://www.polar.com/accesslink-api/ (v3; v4 has no daily step or calorie totals)
const API = "https://www.polaraccesslink.com";
const SOURCE = "polar";
const MINUTE = 1 / 60;
/** Polar serves at most 28 days of daily activity at a time. */
const MAX_DAYS = 28;

export const polar: ProviderModule = {
  ...oauth2({
    id: SOURCE,
    clientId: "POLAR_CLIENT_ID",
    clientSecret: "POLAR_CLIENT_SECRET",
    tokenUrl: "https://polarremote.com/v2/oauth2/token",
    clientAuth: "basic",
    scopes: ["accesslink.read_all"],
    // Access lasts about a year, then the user signs in again.
    refreshable: false,
    async identify(token, accessToken, fetchImpl) {
      const id = asId(token.x_user_id);
      if (!id) throw new HttpError(502, "Polar returned an invalid token response");
      try {
        // No data is served until the user is registered. The member id is random: Polar does not need ours.
        await providerFetch(fetchImpl, "Polar", `${API}/v3/users`, {
          method: "POST",
          headers: { ...bearer(accessToken), "Content-Type": "application/json" },
          body: JSON.stringify({ "member-id": crypto.randomUUID() })
        });
      } catch (error) {
        const status = error instanceof HttpError ? asRecord(error.details).upstreamStatus : undefined;
        if (status === 403) throw new HttpError(409, "Accept the consents in Polar Flow, then connect again");
        const alreadyRegistered = status === 409;
        if (!alreadyRegistered) throw error;
      }
      return { id };
    }
  }),

  async revoke(credential, _env, fetchImpl) {
    await providerFetch(fetchImpl, "Polar", `${API}/v3/users/${encodeURIComponent(credential.externalAccountId)}`, {
      method: "DELETE",
      headers: bearer(credential.accessToken)
    });
  },

  async sync({ accessToken, fetchImpl, lastDay, start }) {
    const get = (path: string) => providerJson(fetchImpl, "Polar", `${API}/v3/${path}`, { headers: bearer(accessToken) });
    const earliest = isoDay(addDays(new Date(lastDay), 1 - MAX_DAYS));
    const from = isoDay(start) > earliest ? isoDay(start) : earliest;
    const inRange = (date: unknown) => typeof date === "string" && date >= isoDay(start) && date <= lastDay;
    const result = await collect({
      Workouts: async () => asList(await get("exercises")).map(exercise).filter((record) => record !== null && record.endTime >= start.toISOString()),
      Activity: async () =>
        asList(await get(`users/activities?${new URLSearchParams({ from, to: lastDay })}`)).map((item) =>
          wearableDay(SOURCE, String(item.start_time).slice(0, 10), {
            steps: reading(item.steps, 0),
            "active-energy-burned": reading(item.active_calories, 0),
            "total-calories": reading(item.calories),
            distance: reading(item.distance_from_steps, 0)
          })
        ),
      Sleep: async () => asList(asRecord(await get("users/sleep")).nights).filter((item) => inRange(item.date)).map(sleep),
      "Nightly Recharge": async () =>
        asList(asRecord(await get("users/nightly-recharge")).recharges).filter((item) => inRange(item.date)).map((item) =>
          wearableDay(SOURCE, String(item.date), {
            "daily-heart-rate-variability": reading(item.heart_rate_variability_avg),
            "daily-respiratory-rate": reading(item.breathing_rate_avg)
          })
        )
    });
    return { ...result, records: joinDays(result.records) };
  }
};

/** `PT2H44M10.5S` → seconds. */
export function durationSeconds(value: unknown): number | null {
  const match = typeof value === "string" ? value.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/) : null;
  if (!match) return null;
  const [days, hours, minutes, seconds] = match.slice(1).map((part) => Number(part ?? 0));
  return days * 86_400 + hours * 3600 + minutes * 60 + seconds;
}

function exercise(item: Json): Extract<WearableRecord, { kind: "activity" }> | null {
  const id = asId(item.id);
  const local = asInstant(item.start_time);
  const seconds = durationSeconds(item.duration);
  if (!id || !local || !seconds) return null;
  // `start_time` is the watch's local time; the offset in minutes makes it a real instant.
  const start = Date.parse(local) - (Number(item.start_time_utc_offset) || 0) * 60_000;
  const label = asText(item.detailed_sport_info) ?? asText(item.sport);
  const heartRate = asRecord(item.heart_rate);
  return {
    kind: "activity",
    id,
    source: SOURCE,
    device: asText(item.device) ?? "Polar",
    name: readableLabel(label),
    sport: sportFromLabel(label),
    startTime: new Date(start).toISOString(),
    endTime: new Date(start + seconds * 1000).toISOString(),
    activeSeconds: seconds,
    distanceM: reading(item.distance),
    caloriesKcal: reading(item.calories),
    avgHeartRate: reading(heartRate.average),
    maxHeartRate: reading(heartRate.maximum),
    elevationGainM: null,
    steps: null
  };
}

function sleep(item: Json): WearableRecord | null {
  const [startTime, endTime] = [asInstant(item.sleep_start_time), asInstant(item.sleep_end_time)];
  if (!startTime || !endTime) return null;
  const [light, deep, rem] = [item.light_sleep, item.deep_sleep, item.rem_sleep].map((value) => reading(value, 0, MINUTE));
  const unrecognized = reading(item.unrecognized_sleep_stage, 0, MINUTE) ?? 0;
  return {
    kind: "sleep",
    id: String(item.date),
    source: SOURCE,
    device: "Polar",
    startTime,
    endTime,
    nap: false,
    asleepMinutes: light === null && deep === null && rem === null ? null : (light ?? 0) + (deep ?? 0) + (rem ?? 0) + unrecognized,
    deepMinutes: deep,
    lightMinutes: light,
    remMinutes: rem,
    awakeMinutes: reading(item.total_interruption_duration, 0, MINUTE)
  };
}
