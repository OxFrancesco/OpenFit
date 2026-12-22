import { describe, expect, test } from "bun:test";
import { isWearableRecord } from "../../../../shared/wearables";
import { PROVIDER_MODULES } from ".";
import { ReauthRequired, Unauthorized } from "./http";
import { durationSeconds } from "./polar";

// Response bodies follow each provider's published examples (linked in the modules). No real account was used.
const range = { start: new Date("2026-01-01T00:00:00Z"), end: new Date("2026-01-10T00:00:00Z"), lastDay: "2026-01-10", accessToken: "access" };
const env = Object.fromEntries(["OURA", "WHOOP", "WITHINGS", "POLAR", "WAHOO"].flatMap((name) => [[`${name}_CLIENT_ID`, "client"], [`${name}_CLIENT_SECRET`, "secret"]]));

/** Answers by the first route whose key appears in the URL or form body, and records every call. */
function fakeFetch(routes) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? "GET", body: String(init.body ?? ""), headers: new Headers(init.headers) });
    const key = Object.keys(routes).find((route) => `${url} ${init.body ?? ""}`.includes(route));
    const answer = typeof routes[key] === "function" ? routes[key](url, init) : routes[key];
    if (answer instanceof Response) return answer;
    return answer === undefined ? new Response("not found", { status: 404 }) : Response.json(answer);
  };
  return { calls, fetchImpl };
}
const sync = async (id, routes, overrides) => {
  const fake = fakeFetch(routes);
  const result = await PROVIDER_MODULES[id].sync({ ...range, ...overrides, fetchImpl: fake.fetchImpl });
  expect(result.records.every(isWearableRecord)).toBeTrue();
  expect(result.records.every((record) => record.source === id)).toBeTrue();
  return { ...result, calls: fake.calls, day: (date) => result.records.find((record) => record.kind === "day" && record.date === date)?.metrics };
};
const of = (result, kind) => result.records.filter((record) => record.kind === kind);
const credential = (provider, extra) => ({ version: 1, provider, accessToken: "access", refreshToken: "refresh-1", externalAccountId: "42", grantedScopes: [], ...extra });

describe("provider data", () => {
  test("Oura: seconds become minutes, one row per day, readiness contributors are not heart rates", async () => {
    const result = await sync("oura", {
      "usercollection/workout": (url) => (url.includes("next_token=p2")
        ? { data: [{ id: "w2", activity: "cycling", calories: null, distance: null, start_datetime: "2026-01-03T10:00:00+00:00", end_datetime: "2026-01-03T11:00:00+00:00" }], next_token: null }
        : { data: [{ id: "w1", activity: "running", calories: 310.5, distance: 5000, label: null, start_datetime: "2026-01-02T07:00:00.000+02:00", end_datetime: "2026-01-02T07:30:00.000+02:00" }], next_token: "p2" }),
      "usercollection/sleep": { data: [
        { id: "s1", day: "2026-01-02", type: "long_sleep", average_hrv: 56, lowest_heart_rate: 48, average_breath: 13.5, total_sleep_duration: 27000, deep_sleep_duration: 5400, light_sleep_duration: 14400, rem_sleep_duration: 7200, awake_time: 1800, bedtime_start: "2026-01-01T23:00:00+02:00", bedtime_end: "2026-01-02T07:00:00+02:00" },
        { id: "s2", day: "2026-01-02", type: "late_nap", average_hrv: 90, total_sleep_duration: 1200, bedtime_start: "2026-01-02T14:00:00+02:00", bedtime_end: "2026-01-02T14:30:00+02:00" },
        { id: "gone", day: "2026-01-02", type: "deleted", bedtime_start: "2026-01-02T14:00:00+02:00", bedtime_end: "2026-01-02T14:30:00+02:00" },
      ], next_token: null },
      daily_activity: { data: [{ day: "2026-01-02", steps: 9000, active_calories: 420, total_calories: 2600, equivalent_walking_distance: 7000, high_activity_time: 600, medium_activity_time: 1200 }], next_token: null },
      daily_readiness: { data: [{ day: "2026-01-02", score: 80, temperature_deviation: -0.3, contributors: { resting_heart_rate: 60 } }], next_token: null },
      daily_spo2: { data: [{ day: "2026-01-02", spo2_percentage: { average: 97.2 } }], next_token: null },
    });
    expect(of(result, "activity")).toMatchObject([
      { id: "w1", sport: "running", startTime: "2026-01-02T05:00:00.000Z", distanceM: 5000, caloriesKcal: 310.5 },
      { id: "w2", sport: "cycling", distanceM: null, caloriesKcal: null },
    ]);
    expect(of(result, "sleep").map((night) => [night.id, night.nap, night.asleepMinutes, night.deepMinutes])).toEqual([["s1", false, 450, 90], ["s2", true, 20, null]]);
    expect(of(result, "day")).toHaveLength(1);
    expect(result.day("2026-01-02")).toMatchObject({ steps: 9000, "active-minutes": 30, "daily-resting-heart-rate": 48, "daily-heart-rate-variability": 56, "recovery-score": 80, "skin-temperature": -0.3, "daily-oxygen-saturation": 97.2 });
    expect(result.calls.every((call) => call.headers.get("User-Agent") && call.headers.get("Authorization") === "Bearer access")).toBeTrue();
  });

  test("WHOOP: recovery lands on the wake-up day, kilojoules become kcal, unfinished cycles are skipped", async () => {
    const result = await sync("whoop", {
      "activity/workout": { records: [{ id: "w", start: "2026-01-02T17:00:00Z", end: "2026-01-02T18:00:00Z", sport_name: "weightlifting_msk", score_state: "SCORED", score: { average_heart_rate: 123, max_heart_rate: 146, kilojoule: 1255.2, distance_meter: null } },
        { id: "pending", start: "2026-01-03T17:00:00Z", end: "2026-01-03T18:00:00Z", sport_name: "running", score_state: "PENDING_SCORE" }] },
      "activity/sleep": { records: [{ id: "night", start: "2026-01-02T06:30:00Z", end: "2026-01-02T14:30:00Z", timezone_offset: "-08:00", nap: false, score_state: "SCORED", score: { stage_summary: { total_awake_time_milli: 1800000, total_light_sleep_time_milli: 14400000, total_slow_wave_sleep_time_milli: 5400000, total_rem_sleep_time_milli: 7200000 } } }] },
      recovery: { records: [{ sleep_id: "night", score_state: "SCORED", score: { recovery_score: 44, resting_heart_rate: 52, hrv_rmssd_milli: 61.8, spo2_percentage: 95.6, skin_temp_celsius: 33.7 } }, { sleep_id: "x", score_state: "PENDING_SCORE", created_at: "2026-01-03T10:00:00Z" }] },
      cycle: { records: [{ start: "2026-01-02T06:30:00Z", end: "2026-01-03T06:00:00Z", timezone_offset: "-08:00", score_state: "SCORED", score: { kilojoule: 8368 }, step_count: 8234 }, { start: "2026-01-03T06:30:00Z", timezone_offset: "-08:00", score_state: "SCORED", score: { kilojoule: 100 } }] },
    });
    expect(of(result, "activity")).toMatchObject([{ id: "w", sport: "strength", avgHeartRate: 123, distanceM: null }, { id: "pending", avgHeartRate: null }]);
    expect(of(result, "activity")[0].caloriesKcal).toBeCloseTo(300, 5);
    expect(of(result, "sleep")[0].asleepMinutes).toBe(450);
    expect(of(result, "day")).toHaveLength(1);
    expect(result.day("2026-01-02")).toMatchObject({ "recovery-score": 44, "daily-resting-heart-rate": 52, steps: 8234 });
    expect(result.day("2026-01-02")["total-calories"]).toBeCloseTo(2000, 5);
    // WHOOP reports absolute skin temperature; the app shows change from baseline, so it is not mixed in.
    expect(result.day("2026-01-02")).not.toHaveProperty("skin-temperature");
  });

  test("Withings: scaled measures, averaged per local day, unassigned readings ignored", async () => {
    const result = await sync("withings", {
      "action=getmeas": { status: 0, body: { timezone: "America/New_York", more: 0, offset: 0, measuregrps: [
        { attrib: 0, date: Date.parse("2026-01-03T02:00:00Z") / 1000, measures: [{ value: 65750, type: 1, unit: -3 }, { value: 182, type: 6, unit: -1 }] },
        { attrib: 0, date: Date.parse("2026-01-02T14:00:00Z") / 1000, measures: [{ value: 66250, type: 1, unit: -3 }, { value: 121, type: 10, unit: 0 }, { value: 78, type: 9, unit: 0 }] },
        { attrib: 1, date: Date.parse("2026-01-02T15:00:00Z") / 1000, measures: [{ value: 90, type: 1, unit: 0 }] },
      ] } },
      "action=getactivity": { status: 0, body: { activities: [{ date: "2026-01-02", steps: 6200, distance: 3000, calories: 400, totalcalories: 2500, moderate: 600, intense: 600 }], more: false, offset: 0 } },
      "action=getworkouts": { status: 0, body: { series: [{ id: 12, category: 2, startdate: 1767340800, enddate: 1767344400, data: { calories: 300, distance: 5000, hr_average: 140, hr_max: 170, pause_duration: 600 } }, { id: 13, category: 128, startdate: 1767340800, enddate: 1767344400, data: {} }], more: false } },
      "action=getsummary": { status: 0, body: { series: [{ id: 9, date: "2026-01-02", startdate: 1767301200, enddate: 1767330000, data: { total_sleep_time: 27000, deepsleepduration: 5400, rr_average: 14 } }], more: false } },
    });
    expect(result.day("2026-01-02")).toEqual({ weight: 66, "body-fat": 18.2, "blood-pressure-systolic": 121, "blood-pressure-diastolic": 78, steps: 6200, distance: 3000, "active-energy-burned": 400, "total-calories": 2500, "active-minutes": 20, "daily-respiratory-rate": 14 });
    expect(of(result, "activity")).toMatchObject([{ id: "12", sport: "running", activeSeconds: 3000, avgHeartRate: 140 }]);
    expect(of(result, "sleep")).toMatchObject([{ asleepMinutes: 450, deepMinutes: 90, remMinutes: null }]);
  });

  test("Polar: local start times use the offset, and an empty 204 is not an error", async () => {
    const result = await sync("polar", {
      "/v3/exercises": [{ id: "2AC312F", device: "Polar M400", start_time: "2026-01-02T10:40:02", start_time_utc_offset: 180, duration: "PT1H4M30S", calories: 530, distance: 1600, heart_rate: { average: 129, maximum: 147 }, sport: "OTHER", detailed_sport_info: "TRAIL_RUNNING" }],
      "users/activities": [{ start_time: "2026-01-02T00:00:00", active_calories: 500, calories: 2500, steps: 8823, distance_from_steps: 4590.5 }],
      "users/sleep": new Response(null, { status: 204 }),
      "nightly-recharge": { recharges: [{ date: "2026-01-02", heart_rate_variability_avg: 28, breathing_rate_avg: 14.1 }, { date: "2025-12-01", heart_rate_variability_avg: 99 }] },
    });
    expect(of(result, "activity")).toMatchObject([{ startTime: "2026-01-02T07:40:02.000Z", endTime: "2026-01-02T08:44:32.000Z", sport: "running", name: "Trail running", device: "Polar M400" }]);
    expect(result.day("2026-01-02")).toEqual({ steps: 8823, "active-energy-burned": 500, "total-calories": 2500, distance: 4590.5, "daily-heart-rate-variability": 28, "daily-respiratory-rate": 14.1 });
    expect(of(result, "day")).toHaveLength(1);
    expect(result.warnings).toEqual([]);
    expect([durationSeconds("PT2H44M"), durationSeconds("PT45.5S"), durationSeconds("nonsense")]).toEqual([9840, 45.5, null]);
  });

  test("Wahoo: numbers sent as text, stops paging once past the range", async () => {
    const page = Array.from({ length: 30 }, (_, index) => ({ id: index, starts: "2025-12-01T09:00:00.000Z", minutes: 10, workout_type_id: 0, workout_summary: null }));
    page[0] = { id: 900, starts: "2026-01-02T09:00:00.000Z", minutes: 12, name: "Easy Ride", workout_type_id: 15, workout_summary: { ascent_accum: "450.00", calories_accum: "1500.00", distance_accum: "24909.71", duration_active_accum: "3540.00", duration_total_accum: "3600.00", heart_rate_avg: "132.00" } };
    page[1] = { id: 901, starts: "2026-01-01T09:00:00.000Z", minutes: 12, name: "Lift", workout_type_id: 999, workout_summary: null };
    const result = await sync("wahoo", { "/v1/workouts": { workouts: page } });
    expect(result.calls).toHaveLength(1);
    expect(of(result, "activity")).toMatchObject([
      { id: "900", sport: "cycling", distanceM: 24909.71, avgHeartRate: 132, activeSeconds: 3540, endTime: "2026-01-02T10:00:00.000Z" },
      { id: "901", distanceM: null, endTime: "2026-01-01T09:12:00.000Z" },
    ]);
  });

  test("Garmin personal key: times without a zone are GMT", async () => {
    const result = await sync("garmin-personal", {
      "search/activities": [{ activityId: 1, activityName: "Morning Run", startTimeGMT: "2026-01-02 06:01:18", activityType: { typeKey: "running" }, distance: 5000, duration: 1800, movingDuration: 1750, calories: 320, averageHR: 150, maxHR: 171, elevationGain: 20 }],
      dailysummaries: { data: [{ calendarDate: "2026-01-02", movement: { steps: { value: 11000, distanceInMeters: 8200 } }, calories: { burnedActive: 600, burnedTotal: 2700 }, heartRate: { restingValue: 47 } }] },
      dailySleepSummariesByDate: [{ calendarDate: "2026-01-02", sleepTimeSeconds: 27000, deepSleepSeconds: 5400, sleepStartTimestampGMT: "2026-01-01 22:00:00", sleepEndTimestampGMT: "2026-01-02 06:00:00" }],
      "hrv/daily": { hrvSummaries: [{ calendarDate: "2026-01-02", lastNightAvg: 58 }] },
      "weight/range": { dailyWeightSummaries: [{ allWeightMetrics: [{ calendarDate: "2026-01-02", weight: 70.2, bodyFat: null }] }] },
    });
    expect(of(result, "activity")).toMatchObject([{ startTime: "2026-01-02T06:01:18.000Z", endTime: "2026-01-02T06:31:18.000Z", activeSeconds: 1750 }]);
    expect(result.day("2026-01-02")).toEqual({ steps: 11000, distance: 8200, "active-energy-burned": 600, "total-calories": 2700, "daily-resting-heart-rate": 47, "daily-heart-rate-variability": 58, weight: 70.2 });
    expect(of(result, "sleep")).toMatchObject([{ asleepMinutes: 450, startTime: "2026-01-01T22:00:00.000Z" }]);
  });
});

describe("failures", () => {
  test("one refused data type becomes a warning, a rejected token stops the sync", async () => {
    const empty = { data: [], next_token: null };
    const partial = await sync("oura", { daily_spo2: new Response("no", { status: 403 }), usercollection: () => Response.json(empty) });
    expect(partial.warnings).toEqual(["Blood oxygen"]);
    await expect(sync("oura", { daily_spo2: new Response("no", { status: 401 }), usercollection: () => Response.json(empty) })).rejects.toBeInstanceOf(Unauthorized);
    await expect(sync("oura", { usercollection: () => new Response("busy", { status: 429 }) })).rejects.toMatchObject({ status: 429 });
  });

  test("only temporary failures ask for the same period again", async () => {
    const answers = (status) => ({ daily_spo2: new Response("", { status }), usercollection: { data: [] } });
    expect(await sync("oura", answers(403))).toMatchObject({ warnings: ["Blood oxygen"], retry: false });
    expect(await sync("oura", answers(503))).toMatchObject({ warnings: ["Blood oxygen"], retry: true });
    expect(await sync("oura", answers(429))).toMatchObject({ warnings: ["Blood oxygen"], retry: true });
  });

  test("Garmin and Polar are asked for the user's own date, and Garmin grams become kilograms", async () => {
    const weight = (value) => ({ "weight-service": { dailyWeightSummaries: [{ allWeightMetrics: [{ calendarDate: "2026-01-11", weight: value }] }] } });
    const garmin = await sync("garmin-personal", weight(81_500), { lastDay: "2026-01-11" });
    expect(garmin.day("2026-01-11")).toEqual({ weight: 81.5 });
    expect((await sync("garmin-personal", weight(81.5))).day("2026-01-11")).toEqual({ weight: 81.5 });
    expect(garmin.calls.every((call) => call.url.includes("2026-01-11"))).toBeTrue();
    const polar = await sync("polar", { exercises: [], "users/": {} , activities: [] }, { lastDay: "2026-01-11", start: new Date("2025-12-01T00:00:00Z") });
    expect(polar.calls.find((call) => call.url.includes("activities")).url).toContain("from=2025-12-15&to=2026-01-11");
  });

  test("Withings errors hidden in a 200 response are noticed", async () => {
    await expect(sync("withings", { "": () => Response.json({ status: 401, body: {} }) })).rejects.toBeInstanceOf(Unauthorized);
    await expect(sync("withings", { "": () => Response.json({ status: 601, body: {} }) })).rejects.toMatchObject({ status: 429 });
  });
});

describe("connections", () => {
  const redirectUri = "https://app.example/api/fitness/x/callback";
  const token = { access_token: "a", refresh_token: "r", expires_in: 3600, token_type: "bearer" };

  test("authorization URLs carry each provider's scope format and never the secret", () => {
    const url = (id) => new URL(PROVIDER_MODULES[id].oauth.authorizationUrl({ env, redirectUri, state: "state-value" }));
    expect(url("withings").searchParams.get("scope")).toBe("user.metrics,user.activity");
    expect(url("whoop").searchParams.get("scope")).toContain(" offline");
    for (const id of ["oura", "whoop", "withings", "polar", "wahoo"]) {
      expect(url(id).searchParams.get("redirect_uri")).toBe(redirectUri);
      expect(url(id).searchParams.get("state")).toBe("state-value");
      expect(url(id).toString()).not.toContain("secret");
    }
  });

  test("Polar registers the user with a random id and tolerates an existing registration", async () => {
    const fake = fakeFetch({ "oauth2/token": { access_token: "a", expires_in: 31535999, x_user_id: 10579 }, "/v3/users": new Response("", { status: 409 }) });
    const connected = await PROVIDER_MODULES.polar.oauth.exchange({ code: "code", env, fetchImpl: fake.fetchImpl, redirectUri });
    expect(connected).toMatchObject({ provider: "polar", externalAccountId: "10579", refreshToken: "" });
    expect(fake.calls[0].headers.get("Authorization")).toBe(`Basic ${btoa("client:secret")}`);
    expect(fake.calls[0].body).not.toContain("secret");
    expect(JSON.parse(fake.calls[1].body)["member-id"]).toMatch(/^[0-9a-f-]{36}$/);
    const refused = fakeFetch({ "oauth2/token": { access_token: "a", x_user_id: 1 }, "/v3/users": new Response("", { status: 403 }) });
    await expect(PROVIDER_MODULES.polar.oauth.exchange({ code: "code", env, fetchImpl: refused.fetchImpl, redirectUri })).rejects.toThrow("consents");
  });

  test("refresh keeps the rotated token, and only a refusal asks the user to reconnect", async () => {
    for (const id of ["oura", "whoop", "wahoo"]) {
      const refresh = (answer) => PROVIDER_MODULES[id].refresh(credential(id), env, fakeFetch({ token: answer }).fetchImpl);
      expect(await refresh({ ...token, refresh_token: "refresh-2" })).toMatchObject({ accessToken: "a", refreshToken: "refresh-2" });
      await expect(refresh(new Response("", { status: 400 }))).rejects.toBeInstanceOf(ReauthRequired);
      await expect(refresh(new Response("", { status: 401 }))).rejects.toBeInstanceOf(ReauthRequired);
      await expect(refresh(new Response("", { status: 503 }))).rejects.not.toBeInstanceOf(ReauthRequired);
    }
    const withings = (answer) => PROVIDER_MODULES.withings.refresh(credential("withings"), env, fakeFetch({ requesttoken: answer }).fetchImpl);
    expect(await withings({ status: 0, body: { ...token, userid: 363 } })).toMatchObject({ refreshToken: "r" });
    await expect(withings({ status: 503, body: {}, error: "Invalid Params: invalid refresh_token" })).rejects.toBeInstanceOf(ReauthRequired);
    await expect(withings({ status: 601, body: {} })).rejects.toMatchObject({ status: 429 });
    // An outage must not cost the user the connection.
    const outage = await withings(new Response("", { status: 503 })).catch((error) => error);
    expect(outage).toMatchObject({ status: 502 });
    expect(outage).not.toBeInstanceOf(ReauthRequired);
  });

  test("Withings revocation is signed", async () => {
    const fake = fakeFetch({ "action=getnonce": { status: 0, body: { nonce: "abc" } }, "action=revoke": { status: 0, body: {} } });
    await PROVIDER_MODULES.withings.revoke(credential("withings"), env, fake.fetchImpl);
    const form = new URLSearchParams(fake.calls[1].body);
    const expected = new Bun.CryptoHasher("sha256", "secret").update("revoke,client,abc").digest("hex");
    expect([form.get("signature"), form.get("userid")]).toEqual([expected, "42"]);
    expect(fake.calls.some((call) => call.body.includes("secret="))).toBeFalse();
  });

  test("a Garmin key is exchanged for a token that reports its own expiry", async () => {
    const jwt = `h.${btoa(JSON.stringify({ exp: 1800000000 })).replace(/=+$/, "")}.s`;
    const connect = (answer) => PROVIDER_MODULES["garmin-personal"].connectWithKey({ key: "my-key", fetchImpl: fakeFetch({ token: answer }).fetchImpl });
    expect(await connect(new Response(jwt))).toMatchObject({ accessToken: jwt, refreshToken: "my-key", expiresAt: 1800000000000 });
    await expect(connect(new Response("", { status: 401 }))).rejects.toMatchObject({ status: 400 });
  });
});
