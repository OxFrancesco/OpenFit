import { getMetricDef } from './metric-catalog';
import type { HealthMetric, HealthSnapshot } from './health-data';
import { calendarDate } from '../../shared/wearables';

export type DeviceMetric = { id: string; value: number | null; dailyValues?: { date: string; value: number }[]; error?: string; /** Names of the apps that wrote the values. */ sources?: string[] };
export type DeviceHealthResult = {
  metrics: DeviceMetric[];
  exercises: HealthSnapshot['exercises'];
  sleepSessions: HealthSnapshot['sleepSessions'];
};

export type OnHealthPart = (part: { metric?: DeviceMetric; sleep?: HealthSnapshot['sleepSessions'] }) => void;

export function healthWindow(days: number, now = new Date()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - Math.max(0, Math.min(89, Math.round(days) - 1)));
  return { start, end: now };
}

export const localDate = calendarDate;

export function deviceSnapshot(result: DeviceHealthResult, ids: string[], start: Date, end: Date): HealthSnapshot {
  const metrics = ids.flatMap((id): HealthMetric[] => {
    const def = getMetricDef(id);
    if (!def) return [];
    const metric = result.metrics.find(item => item.id === id);
    const value = metric?.value ?? null;
    return [{ id, label: def.label, unit: def.unit, value,
      status: metric?.error ? 'error' : value === null ? 'empty' : 'loaded',
      error: metric?.error, sources: metric?.sources, dailyValues: metric?.dailyValues && [...metric.dailyValues].sort((a, b) => b.date.localeCompare(a.date)) }];
  });
  return { metrics, exercises: dedupeExercises(result.exercises), sleepSessions: result.sleepSessions,
    rangeLabel: `${start.toLocaleDateString()} – ${end.toLocaleDateString()}`,
    raw: { rollups: {}, exercises: {}, sleep: {} } };
}

const SAME_SESSION_MS = 60_000;
const SAME_ACTIVITY_OVERLAP = 0.6;
const DETAIL_FIELDS = ['caloriesKcal', 'distanceKm', 'steps', 'avgHeartRate', 'maxHeartRate', 'elevationGainM'] as const;

type Exercise = HealthSnapshot['exercises'][number];

/** Shared time as a fraction of the longer interval; 0 when either is unreadable. */
export function overlapRatio(a: { startTime?: string; endTime?: string }, b: { startTime?: string; endTime?: string }) {
  const [aStart, aEnd, bStart, bEnd] = [a.startTime, a.endTime, b.startTime, b.endTime].map((value) => Date.parse(value ?? ''));
  const longest = Math.max(aEnd - aStart, bEnd - bStart);
  const shared = Math.min(aEnd, bEnd) - Math.max(aStart, bStart);
  return longest > 0 && shared > 0 ? shared / longest : 0;
}

/** Fills the gaps of a workout. What it already says, for example from a connected account, stays. */
export function fillWorkoutDetails(exercise: Exercise, details: Partial<Exercise>): Exercise {
  const filled = { ...exercise };
  for (const field of DETAIL_FIELDS) if (typeof filled[field] !== 'number') filled[field] = details[field] ?? null;
  return filled;
}

/**
 * A watch, its phone app and Strava can all report one workout. Sessions from
 * different sources that mostly overlap are one activity. Within one source
 * only near-identical sessions of the same type are, because a source that
 * lists two overlapping activities usually means two. The most detailed record
 * is kept and fills its gaps from the others; every source stays listed.
 */
export function dedupeExercises(exercises: HealthSnapshot['exercises']): HealthSnapshot['exercises'] {
  const detail = (e: Exercise) =>
    DETAIL_FIELDS.reduce((count, field) => count + Number(typeof e[field] === 'number'), Number(e.name !== 'Workout'));
  const near = (a?: string, b?: string) => Math.abs(Date.parse(a ?? '') - Date.parse(b ?? '')) <= SAME_SESSION_MS;
  const identical = (a: Exercise, b: Exercise) => a.type === b.type && near(a.startTime, b.startTime) && near(a.endTime, b.endTime);
  const groups: Exercise[][] = [];
  for (const exercise of exercises) {
    const group = groups.find((members) =>
      members.some((member) => member.source && exercise.source && member.source !== exercise.source
        ? overlapRatio(member, exercise) >= SAME_ACTIVITY_OVERLAP
        : identical(member, exercise))
      && !members.some((member) => member.source && member.source === exercise.source && !identical(member, exercise)));
    if (group) group.push(exercise);
    else groups.push([exercise]);
  }
  return groups.map((group) => {
    if (group.length === 1) return group[0];
    const [best, ...others] = [...group].sort((a, b) => detail(b) - detail(a));
    const merged = { ...best };
    for (const field of DETAIL_FIELDS) {
      const value = merged[field] ?? others.find((other) => typeof other[field] === 'number')?.[field];
      if (value !== undefined) merged[field] = value;
    }
    const sources = [...new Set([best, ...others].flatMap((member) => member.sources ?? []))];
    return sources.length ? { ...merged, sources } : merged;
  });
}

export function intervalMinutes(start: string, end: string) {
  const duration = (Date.parse(end) - Date.parse(start)) / 60000;
  return Number.isFinite(duration) && duration > 0 ? duration : 0;
}

export function unionMinutes(intervals: { startTime: string; endTime: string }[]) {
  const sorted = intervals.map(x => [Date.parse(x.startTime), Date.parse(x.endTime)])
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a).sort((a,b) => a[0]-b[0]);
  let total = 0, end = -Infinity;
  for (const [a,b] of sorted) { total += Math.max(0, b - Math.max(a,end)); end = Math.max(end,b); }
  return total / 60000;
}

type SleepRecord = {
  startTime: string;
  endTime: string;
  stages?: { startTime: string; endTime: string; stage: number }[];
  source?: string;
  sourceName?: string;
};

/**
 * Joins one source's fragments of a night. When two sources tracked the same
 * night only the more detailed one is used, so their times are never mixed.
 */
export function mergeSleepSessions(records: SleepRecord[], start: Date, end: Date): HealthSnapshot['sleepSessions'] {
  const bySource = new Map<string, SleepRecord[]>();
  for (const record of records) bySource.set(record.source ?? '', [...(bySource.get(record.source ?? '') ?? []), record]);
  return pickSleepSource([...bySource.values()].flatMap((items) => joinSleepFragments(items, start, end)));
}

/** Of sessions that overlap, keeps the one with the most detail, then the longest. */
export function pickSleepSource(sessions: HealthSnapshot['sleepSessions']) {
  const span = (s: HealthSnapshot['sleepSessions'][number]) => Date.parse(s.endTime ?? '') - Date.parse(s.startTime ?? '');
  const detail = (s: HealthSnapshot['sleepSessions'][number]) => Number(s.minutesAsleep !== null) + Number(typeof s.deepMinutes === 'number');
  const kept: HealthSnapshot['sleepSessions'] = [];
  for (const session of [...sessions].sort((a, b) => detail(b) - detail(a) || span(b) - span(a))) {
    if (!kept.some((other) => overlapRatio(other, session) > 0)) kept.push(session);
  }
  return kept.sort((a, b) => (b.startTime ?? '').localeCompare(a.startTime ?? ''));
}

const ASLEEP_STAGES = [2, 4, 5, 6];
const DEEP_STAGE = 5;
const REM_STAGE = 6;

function joinSleepFragments(records: SleepRecord[], start: Date, end: Date): HealthSnapshot['sleepSessions'] {
  const sessions = records.map(record => ({ record, start: Date.parse(record.startTime), end: Math.min(end.getTime(), Date.parse(record.endTime)) }))
    .filter(x => Number.isFinite(x.start) && Number.isFinite(x.end) && x.end > x.start && x.end > start.getTime()).sort((a,b) => a.start - b.start);
  const groups: { start: number; end: number; stages: { startTime: string; endTime: string; stage: number }[]; staged: boolean }[] = [];
  for (const session of sessions) {
    const stages = (session.record.stages ?? []).filter(stage => ASLEEP_STAGES.includes(stage.stage)).flatMap(stage => {
      const a = Math.max(session.start, Date.parse(stage.startTime)), b = Math.min(session.end, Date.parse(stage.endTime));
      return Number.isFinite(a) && Number.isFinite(b) && b > a ? [{ startTime: new Date(a).toISOString(), endTime: new Date(b).toISOString(), stage: stage.stage }] : [];
    });
    const previous = groups.at(-1);
    if (previous && session.start <= previous.end) {
      previous.end = Math.max(previous.end, session.end);
      previous.stages.push(...stages);
      previous.staged ||= Boolean(session.record.stages?.length);
    } else groups.push({ start: session.start, end: session.end, stages, staged: Boolean(session.record.stages?.length) });
  }
  const sourceName = records[0]?.sourceName;
  return groups.reverse().map(group => {
    const minutes = (stage: number) => {
      const matching = group.stages.filter((item) => item.stage === stage);
      return matching.length ? unionMinutes(matching) : null;
    };
    return { id: new Date(group.start).toISOString(), kind: 'sleep', startTime: new Date(group.start).toISOString(), endTime: new Date(group.end).toISOString(),
      minutesAsleep: group.staged ? unionMinutes(group.stages) : null, minutesInSleepPeriod: (group.end-group.start)/60000,
      deepMinutes: minutes(DEEP_STAGE), remMinutes: minutes(REM_STAGE), ...(sourceName ? { sources: [sourceName] } : null) };
  });
}
