import { reading, sportFromLabel, type WearableRecord } from "../../../../shared/wearables";
import { asId, asInstant, asList, asRecord, asText, bearer, collect, providerFetch, providerJson, type Json } from "./http";
import { oauth2 } from "./oauth2";
import type { ProviderModule, SyncContext } from "./types";

// Docs: https://cloud-api.wahooligan.com/
const API = "https://api.wahooligan.com";
const SOURCE = "wahoo";
const PAGE_SIZE = 30;
const MAX_PAGES = 10;

const TYPES: Record<number, string> = {
  0: "Cycling", 1: "Running", 2: "Fitness equipment", 3: "Track running", 4: "Trail running", 5: "Treadmill run", 6: "Walking", 7: "Speed walking",
  8: "Nordic walking", 9: "Hiking", 10: "Mountaineering", 11: "Cyclocross", 12: "Indoor cycling", 13: "Mountain biking", 14: "Recumbent cycling",
  15: "Road cycling", 16: "Track cycling", 20: "Elliptical"
};

export const wahoo: ProviderModule = {
  ...oauth2({
    id: SOURCE,
    clientId: "WAHOO_CLIENT_ID",
    clientSecret: "WAHOO_CLIENT_SECRET",
    tokenUrl: `${API}/oauth/token`,
    scopes: ["user_read", "workouts_read"],
    async identify(_token, accessToken, fetchImpl) {
      const user = asRecord(await providerJson(fetchImpl, "Wahoo", `${API}/v1/user`, { headers: bearer(accessToken) }));
      return { id: asId(user.id) ?? "wahoo" };
    }
  }),

  async revoke(credential, _env, fetchImpl) {
    await providerFetch(fetchImpl, "Wahoo", `${API}/v1/permissions`, { method: "DELETE", headers: bearer(credential.accessToken) });
  },

  sync: (context) => collect({ Workouts: () => workouts(context) })
};

/** Newest first, and there is no date filter, so stop at the first workout older than the range. */
async function workouts({ accessToken, end, fetchImpl, start }: SyncContext) {
  const records: (WearableRecord | null)[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const response = asRecord(
      await providerJson(fetchImpl, "Wahoo", `${API}/v1/workouts?page=${page}&per_page=${PAGE_SIZE}`, { headers: bearer(accessToken) })
    );
    const items = asList(response.workouts);
    for (const item of items) {
      const starts = asInstant(item.starts);
      if (starts && starts >= start.toISOString() && starts <= end.toISOString()) records.push(workout(item, starts));
    }
    const oldest = asInstant(items.at(-1)?.starts);
    if (items.length < PAGE_SIZE || !oldest || oldest < start.toISOString()) break;
  }
  return records;
}

function workout(item: Json, startTime: string): WearableRecord | null {
  const id = asId(item.id);
  // Wahoo sends summary numbers as text.
  const summary = asRecord(item.workout_summary);
  const active = reading(summary.duration_active_accum);
  const seconds = reading(summary.duration_total_accum) ?? active ?? reading(item.minutes, 1, 60);
  if (!id || !seconds) return null;
  const label = TYPES[Number(item.workout_type_id)] ?? asText(item.name);
  return {
    kind: "activity",
    id,
    source: SOURCE,
    device: "Wahoo",
    name: asText(item.name) ?? label ?? "Workout",
    sport: sportFromLabel(label),
    startTime,
    endTime: new Date(Date.parse(startTime) + seconds * 1000).toISOString(),
    activeSeconds: active,
    distanceM: reading(summary.distance_accum),
    caloriesKcal: reading(summary.calories_accum),
    avgHeartRate: reading(summary.heart_rate_avg),
    maxHeartRate: null,
    elevationGainM: reading(summary.ascent_accum),
    steps: null
  };
}
