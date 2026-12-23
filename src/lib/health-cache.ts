import type { ExerciseSummary, HealthMetric, HealthSnapshot, SleepSummary } from '@/lib/health-data';
import { getMetricDef } from '@/lib/metric-catalog';
import { CLOUD_PROVIDERS } from '../../shared/wearable-providers';
import { calendarDate } from '../../shared/wearables';

/**
 * What was last read, kept in memory and in one file on the device. Screens show
 * it at once, also right after the app starts, and replace it when a new read is done.
 */

/** Snapshots younger than this are shown without reading again. */
const FRESH_TTL_MS = 2 * 60 * 1000;
const DAY_MS = 86_400_000;
/** Older numbers say little about now, so a start after a long break begins empty. */
const MAX_AGE_MS = 7 * DAY_MS;
const WRITE_DELAY_MS = 400;
const MAX_DETAILS = 400;

export type SnapshotCacheEntry = {
  snapshot: HealthSnapshot;
  fetchedAt: number;
};
/** The parts of a read that are already done. */
export type PartialSnapshot = { metrics: HealthMetric[]; sleepSessions?: SleepSummary[] };
export type OnPartial = (partial: PartialSnapshot) => void;
type Pending = { promise: Promise<HealthSnapshot>; listeners: Set<OnPartial>; last?: PartialSnapshot };
type WorkoutList = { workouts: ExerciseSummary[]; fetchedAt: number };
export type WorkoutDetails = Pick<ExerciseSummary, 'caloriesKcal' | 'distanceKm' | 'avgHeartRate' | 'maxHeartRate' | 'elevationGainM'>;

/** Where the last results survive a restart. Reading is synchronous, so the first frame can use them. */
export type HealthDisk = { read(): string | null; write(text: string): void; remove(): void };
type Stored = {
  version: 1;
  owner: string;
  savedAt: number;
  snapshots: [number, SnapshotCacheEntry][];
  workouts: [number, WorkoutList][];
  details: [string, WorkoutDetails][];
};

let accountId: string | null = null;
let generation = 0;
let epoch = 0;
let disk: HealthDisk | null = null;
let writeTimer: ReturnType<typeof setTimeout> | undefined;
const pending = new Map<string, Pending>();
const cache = new Map<number, SnapshotCacheEntry>();
const workoutLists = new Map<number, WorkoutList>();
const details = new Map<string, WorkoutDetails>();

/** The account the remembered numbers belong to. */
export const cachedAccount = () => accountId;

function save() {
  clearTimeout(writeTimer);
  writeTimer = undefined;
  if (!disk) return;
  try {
    if (!accountId || (!cache.size && !workoutLists.size && !details.size)) return disk.remove();
    const stored: Stored = {
      version: 1,
      owner: accountId,
      savedAt: Date.now(),
      snapshots: [...cache].map(([days, entry]) => [days, { ...entry, snapshot: { ...entry.snapshot, raw: { rollups: {}, exercises: {}, sleep: {} } } }]),
      workouts: [...workoutLists],
      details: [...details].slice(-MAX_DETAILS),
    };
    disk.write(JSON.stringify(stored));
  } catch {
    // Only the next start is slower without the file.
  }
}

function saveSoon() {
  if (disk) writeTimer ??= setTimeout(save, WRITE_DELAY_MS);
}

/** Some providers let an app keep their data for a short time only. */
function maxAge(text: string) {
  const limits = Object.values(CLOUD_PROVIDERS).flatMap(({ name, keepDays }) => (keepDays !== undefined && text.includes(`"${name}`) ? [keepDays * DAY_MS] : []));
  return Math.min(MAX_AGE_MS, ...limits);
}

/** Loads the previous run's results. Call once, before the first screen. */
export function restoreHealthCache(from: HealthDisk) {
  disk = from;
  try {
    const text = from.read();
    if (!text) return;
    const stored = JSON.parse(text) as Stored;
    const age = Date.now() - stored.savedAt;
    if (stored.version !== 1 || !stored.owner || !(age >= 0 && age < maxAge(text))) return from.remove();
    const [snapshots, workouts, known] = [new Map(stored.snapshots), new Map(stored.workouts), new Map(stored.details)];
    accountId = stored.owner;
    for (const [days, entry] of snapshots) cache.set(days, entry);
    for (const [days, list] of workouts) workoutLists.set(days, list);
    for (const [key, value] of known) details.set(key, value);
  } catch {
    try {
      from.remove();
    } catch {}
  }
}

export function bindSnapshotAccount(next: string | null) {
  if (accountId === next) return;
  // Workouts read before the account was known belong to this device, but never carry over to another account.
  ++epoch;
  details.clear();
  clearSnapshotCache();
  accountId = next;
}

export async function loadCachedSnapshot(
  days: number,
  metricIds: string[],
  loader: (emit: OnPartial) => Promise<HealthSnapshot>,
  force = false,
  onPartial?: OnPartial
): Promise<HealthSnapshot> {
  const cached = cache.get(days);
  if (
    !force &&
    cached &&
    isSnapshotFresh(cached) &&
    metricIds.every((id) => cached.snapshot.metrics.some((metric) => metric.id === id))
  )
    return cached.snapshot;
  const key = `${days}:${[...metricIds].sort().join(',')}`;
  const existing = pending.get(key);
  if (existing) {
    if (onPartial) {
      existing.listeners.add(onPartial);
      if (existing.last) onPartial(existing.last);
    }
    return existing.promise;
  }
  const version = generation;
  const listeners = new Set(onPartial ? [onPartial] : []);
  const entry = { listeners } as Pending;
  pending.set(key, entry);
  entry.promise = loader((partial) => {
    if (version !== generation) return;
    entry.last = partial;
    for (const listener of listeners) listener(partial);
  })
    .then((snapshot) => {
      if (version === generation) setCachedSnapshot(days, snapshot);
      return snapshot;
    })
    .finally(() => {
      if (pending.get(key) === entry) pending.delete(key);
    });
  return entry.promise;
}

const isToday = (time: number) => calendarDate(new Date(time)) === calendarDate(new Date());

/** The last `days` days of a longer or older period, worked out from its daily values. */
export function sliceSnapshot(snapshot: HealthSnapshot, days: number, now = new Date()): HealthSnapshot {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1);
  const firstDay = calendarDate(start);
  const recent = (item: { endTime?: string }) => Date.parse(item.endTime ?? '') > start.getTime();
  return {
    ...snapshot,
    metrics: snapshot.metrics.flatMap((metric): HealthMetric[] => {
      if (metric.status === 'error') return [metric];
      // Without daily values nothing can be said about a part of the period.
      if (!metric.dailyValues) return metric.status === 'empty' ? [metric] : [];
      const dailyValues = metric.dailyValues.filter((day) => day.date >= firstDay);
      const values = dailyValues.flatMap((day) => (day.value === null ? [] : [day.value]));
      const total = values.reduce((sum, value) => sum + value, 0);
      const value = values.length ? (getMetricDef(metric.id)?.aggregate === 'avg' ? total / values.length : total) : null;
      return [{ ...metric, dailyValues, value, status: value === null ? 'empty' : 'loaded' }];
    }),
    exercises: snapshot.exercises.filter(recent),
    sleepSessions: snapshot.sleepSessions.filter(recent),
  };
}

/** The newest numbers known for a period. Taken from a longer period or an earlier day when needed. */
export function getCachedSnapshot(days: number): SnapshotCacheEntry | null {
  const own = cache.get(days);
  if (own && isToday(own.fetchedAt)) return own;
  const longer = [...cache].filter(([length]) => length >= days).sort((a, b) => b[1].fetchedAt - a[1].fetchedAt)[0]?.[1];
  // Never fresh: it is only shown until the period itself has been read.
  return longer ? { snapshot: sliceSnapshot(longer.snapshot, days), fetchedAt: 0 } : null;
}

export function setCachedSnapshot(days: number, snapshot: HealthSnapshot) {
  cache.set(days, { snapshot, fetchedAt: Date.now() });
  saveSoon();
}

export function isSnapshotFresh(entry: SnapshotCacheEntry) {
  return Date.now() - entry.fetchedAt < FRESH_TTL_MS && isToday(entry.fetchedAt);
}

/** The last workout list for a period, however old, to show while a new one loads. */
export const getCachedWorkouts = (days: number) => workoutLists.get(days)?.workouts ?? null;

export async function loadCachedWorkouts(days: number, loader: () => Promise<ExerciseSummary[]>, force = false) {
  const cached = workoutLists.get(days);
  if (!force && cached && Date.now() - cached.fetchedAt < FRESH_TTL_MS) return cached.workouts;
  const version = generation;
  const workouts = await loader();
  if (version === generation) {
    workoutLists.set(days, { workouts, fetchedAt: Date.now() });
    saveSoon();
  }
  return workouts;
}

/** Calories, distance and heart rate of finished workouts. They no longer change, so they are read once. */
export const getKnownDetails = (key: string) => details.get(key);
/** Pass to `rememberDetails`, so a read that outlives a disconnect cannot bring the data back. */
export const detailsEpoch = () => epoch;
export function rememberDetails(key: string, value: WorkoutDetails, startedIn: number) {
  if (startedIn !== epoch) return;
  details.set(key, value);
  saveSoon();
}
export function forgetDetails() {
  ++epoch;
  details.clear();
  save();
}

/** Drop everything that was read, on the device too. Call when a source changes and on sign-out. */
export function clearSnapshotCache() {
  ++generation;
  pending.clear();
  cache.clear();
  workoutLists.clear();
  save();
}
