/**
 * One data model for everything a wearable can give OpenFit, whether it came
 * from a cloud API, an exported file or a live Bluetooth sensor. Providers
 * convert to this shape and nothing downstream knows about brands.
 *
 * Units are fixed: seconds, metres, kilocalories, beats per minute, ISO 8601
 * instants for `startTime`/`endTime` and local calendar dates for `date`.
 * A value a source did not supply is `null`, never zero.
 */

export type WearableActivity = {
  kind: 'activity';
  /** Stable id within `source`, so importing the same workout twice replaces it. */
  id: string;
  /** Provider id such as `oura`, or `file` / `bluetooth`. */
  source: string;
  /** Watch, sensor or app that recorded it, when the source says. */
  device: string | null;
  name: string;
  sport: Sport;
  startTime: string;
  endTime: string;
  /** Moving or active time; falls back to elapsed time in the UI. */
  activeSeconds: number | null;
  distanceM: number | null;
  caloriesKcal: number | null;
  avgHeartRate: number | null;
  maxHeartRate: number | null;
  elevationGainM: number | null;
  steps: number | null;
};

export type WearableSleep = {
  kind: 'sleep';
  id: string;
  source: string;
  device: string | null;
  startTime: string;
  endTime: string;
  nap: boolean;
  asleepMinutes: number | null;
  deepMinutes: number | null;
  lightMinutes: number | null;
  remMinutes: number | null;
  awakeMinutes: number | null;
};

export type WearableDay = {
  kind: 'day';
  /** Same as `date`: one row per source per day. */
  id: string;
  source: string;
  date: string;
  metrics: Partial<Record<DayMetric, number>>;
};

export type WearableRecord = WearableActivity | WearableSleep | WearableDay;

/** Ids match the dashboard metric catalog. */
export const DAY_METRICS = [
  'steps',
  'active-energy-burned',
  'total-calories',
  'active-minutes',
  'distance',
  'floors',
  'altitude',
  'heart-rate',
  'daily-resting-heart-rate',
  'daily-heart-rate-variability',
  'daily-oxygen-saturation',
  'daily-respiratory-rate',
  'daily-vo2-max',
  'skin-temperature',
  'recovery-score',
  'weight',
  'body-fat',
  'lean-body-mass',
  'blood-pressure-systolic',
  'blood-pressure-diastolic',
] as const;
export type DayMetric = (typeof DAY_METRICS)[number];

export const SPORTS = [
  'running',
  'cycling',
  'walking',
  'hiking',
  'swimming',
  'rowing',
  'strength',
  'hiit',
  'yoga',
  'pilates',
  'elliptical',
  'stairs',
  'skiing',
  'climbing',
  'team',
  'racket',
  'combat',
  'dance',
  'other',
] as const;
export type Sport = (typeof SPORTS)[number];

const SPORT_WORDS: [Sport, RegExp][] = [
  ['stairs', /stair|step.?machine/],
  ['elliptical', /elliptical|cross.?trainer/],
  ['hiit', /hiit|interval|crossfit|functional|bootcamp|circuit|f45|hyrox/],
  ['pilates', /pilates|barre/],
  ['yoga', /yoga|stretch|flexib|mobility|meditat|breath/],
  ['rowing', /row|kayak|canoe|paddl/],
  ['swimming', /swim|pool|open.?water/],
  ['skiing', /ski|snow|skat/],
  ['climbing', /climb|boulder/],
  ['strength', /strength|weight.?(lift|train)|power.?lift|gym|resistance|bodybuild|core|kettlebell|muscle/],
  ['hiking', /hik|trek|mountaineer|ruck/],
  ['cycling', /cycl|bik|ride|spin/],
  ['running', /run|jog|treadmill|track|marathon|ultra/],
  ['walking', /walk/],
  ['racket', /tennis|squash|badminton|padel|pickleball|racquet|racket/],
  ['combat', /box|martial|judo|karate|wrestl|mma|fenc|kickbox/],
  ['dance', /danc|zumba/],
  ['team', /soccer|football|basketball|volleyball|hockey|rugby|cricket|baseball|handball|lacrosse|softball/],
];

/** Maps a provider's sport label (`WeightTraining`, `trail_running`, …) to a shared one. */
export function sportFromLabel(label: string | null | undefined): Sport {
  const text = (label ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return SPORT_WORDS.find(([, pattern]) => pattern.test(text))?.[0] ?? 'other';
}

/** `TRAIL_RUNNING` / `WeightTraining` → `Trail running` / `Weight training`. */
export function readableLabel(label: string | null | undefined, fallback = 'Workout') {
  const text = (label ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
  return text ? text[0].toUpperCase() + text.slice(1) : fallback;
}

/** A finite number at or above `min`, otherwise null. Providers use 0 and -1 for "no reading". */
export function reading(value: unknown, min = Number.MIN_VALUE, scale = 1): number | null {
  const number = typeof value === 'string' && value.trim() ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) && number >= min ? number * scale : null;
}

/** Builds a day row, dropping metrics that have no reading. Returns null when nothing is left. */
export function wearableDay(source: string, date: string, metrics: Partial<Record<DayMetric, number | null>>): WearableDay | null {
  const kept = Object.entries(metrics).filter((entry): entry is [DayMetric, number] => entry[1] !== null && entry[1] !== undefined);
  return kept.length ? { kind: 'day', id: date, source, date, metrics: Object.fromEntries(kept) } : null;
}

/** Combines rows for the same source and date, for providers that split a day over several endpoints. */
export function mergeDays(days: readonly (WearableDay | null)[]): WearableDay[] {
  const byDate = new Map<string, WearableDay>();
  for (const day of days) {
    if (!day) continue;
    const existing = byDate.get(day.date);
    byDate.set(day.date, existing ? { ...existing, metrics: { ...existing.metrics, ...day.metrics } } : day);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function isWearableRecord(value: unknown): value is WearableRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  const text = (key: string) => typeof record[key] === 'string' && (record[key] as string).length > 0;
  const instant = (key: string) => text(key) && Number.isFinite(Date.parse(record[key] as string));
  const optional = (...keys: string[]) =>
    keys.every((key) => record[key] === null || (typeof record[key] === 'number' && Number.isFinite(record[key])));
  if (!text('id') || !text('source')) return false;
  switch (record.kind) {
    case 'activity':
      return (
        text('name') &&
        SPORTS.includes(record.sport as Sport) &&
        instant('startTime') &&
        instant('endTime') &&
        optional('activeSeconds', 'distanceM', 'caloriesKcal', 'avgHeartRate', 'maxHeartRate', 'elevationGainM', 'steps')
      );
    case 'sleep':
      return (
        instant('startTime') &&
        instant('endTime') &&
        typeof record.nap === 'boolean' &&
        optional('asleepMinutes', 'deepMinutes', 'lightMinutes', 'remMinutes', 'awakeMinutes')
      );
    case 'day':
      return (
        /^\d{4}-\d{2}-\d{2}$/.test(String(record.date)) &&
        Boolean(record.metrics) &&
        typeof record.metrics === 'object' &&
        Object.values(record.metrics as object).every((item) => typeof item === 'number' && Number.isFinite(item))
      );
    default:
      return false;
  }
}

export type WearableSyncResponse = {
  provider: string;
  records: WearableRecord[];
  /** Data types the provider refused or failed to return; the rest is still usable. */
  warnings: string[];
  /** True when a warning looks temporary, such as an outage, so the same period should be read again. */
  retry?: boolean;
};

/** Sources that exist only on this device and survive sign-out. */
export const LOCAL_SOURCES = ['file', 'bluetooth'] as const;
export const isLocalSource = (source: string) => (LOCAL_SOURCES as readonly string[]).includes(source);

export type RecordWindow = { start: Date; end: Date };

/** The user's own date for the end of a sync. Falls back to the UTC date when it is missing or cannot belong to that instant. */
export function parseLastDay(value: unknown, end: Date) {
  const nearby = [-1, 0, 1].map((days) => new Date(end.getTime() + days * 86_400_000).toISOString().slice(0, 10));
  return typeof value === 'string' && nearby.includes(value) ? value : nearby[1];
}

export function calendarDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** Text that sorts records by time: a UTC instant, or the local date for day rows. */
export function recordSortKey(record: WearableRecord) {
  return record.kind === 'day' ? record.date : new Date(record.startTime).toISOString();
}

/** Bounds for `recordSortKey`. `earliestStart` reaches back far enough to catch a night or a long ride already under way. */
export function recordRange({ start, end }: RecordWindow) {
  return {
    start: start.toISOString(),
    earliestStart: new Date(start.getTime() - 36 * 3_600_000).toISOString(),
    end: end.toISOString(),
    firstDay: calendarDate(start),
    lastDay: calendarDate(end),
  };
}
