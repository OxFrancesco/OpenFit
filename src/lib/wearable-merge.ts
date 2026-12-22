import { dedupeExercises, localDate, pickSleepSource } from '@/lib/device-health-core';
import type { ExerciseSummary, HealthMetric, HealthSnapshot, SleepSummary } from '@/lib/health-data';
import { getMetricDef } from '@/lib/metric-catalog';
import { CLOUD_PROVIDERS, isCloudProviderId, sourceName } from '../../shared/wearable-providers';
import type { DayMetric, WearableActivity, WearableRecord, WearableSleep } from '../../shared/wearables';

/** Shared records use metres; the dashboard shows kilometres. */
const SCALE: Partial<Record<DayMetric, number>> = { distance: 1 / 1000 };

/**
 * A phone left on the desk counts fewer steps than the watch on a wrist, so for
 * these the larger daily count is the better one. They are never added together.
 */
const LARGER_WINS = new Set(['steps', 'distance', 'floors']);

/** Name shown for a record: the device when the source reports one, otherwise the brand. */
export function recordSourceName(record: { source: string; device: string | null }) {
  const name = sourceName(record.source);
  if (!record.device || record.device === name) return name;
  return record.source === 'file' || record.source === 'bluetooth' ? record.device : record.device.startsWith(name) ? record.device : `${name} · ${record.device}`;
}

export function activitySummary(activity: WearableActivity): ExerciseSummary {
  const elapsed = (Date.parse(activity.endTime) - Date.parse(activity.startTime)) / 60_000;
  return {
    id: `${activity.source}:${activity.id}`,
    name: activity.name,
    type: activity.sport,
    startTime: activity.startTime,
    endTime: activity.endTime,
    activeMinutes: activity.activeSeconds !== null ? activity.activeSeconds / 60 : elapsed,
    caloriesKcal: activity.caloriesKcal,
    distanceKm: activity.distanceM === null ? null : activity.distanceM / 1000,
    steps: activity.steps,
    avgHeartRate: activity.avgHeartRate,
    maxHeartRate: activity.maxHeartRate,
    elevationGainM: activity.elevationGainM,
    source: activity.source,
    sources: [recordSourceName(activity)],
  };
}

function sleepSummary(sleep: WearableSleep): SleepSummary {
  return {
    id: `${sleep.source}:${sleep.id}`,
    kind: sleep.nap ? 'nap' : 'sleep',
    startTime: sleep.startTime,
    endTime: sleep.endTime,
    minutesAsleep: sleep.asleepMinutes,
    minutesInSleepPeriod: (Date.parse(sleep.endTime) - Date.parse(sleep.startTime)) / 60_000,
    deepMinutes: sleep.deepMinutes,
    remMinutes: sleep.remMinutes,
    sources: [recordSourceName(sleep)],
  };
}

type Series = { name: string; days: Map<string, number> };

function mergeMetric(id: string, device: HealthMetric | undefined, wearables: Series[]): HealthMetric | undefined {
  const def = getMetricDef(id);
  if (!def || !wearables.length) return device;
  const deviceDays = new Map((device?.dailyValues ?? []).flatMap((day) => (day.value === null ? [] : [[day.date, day.value] as const])));
  const bySize = [...wearables].sort((a, b) => b.days.size - a.days.size);
  const all: (Series & { device?: true })[] = [
    ...(deviceDays.size ? [{ name: '', days: deviceDays, device: true as const }] : []),
    ...bySize,
  ];
  // Averages such as HRV are measured differently by each brand, so a trend uses one source only.
  const series = def.aggregate === 'avg' ? all.slice(0, 1) : all;
  const used = new Set<(typeof all)[number]>();
  const dates = [...new Set(series.flatMap((item) => [...item.days.keys()]))].sort((a, b) => b.localeCompare(a));
  const dailyValues = dates.map((date) => {
    const options = series.filter((item) => item.days.has(date));
    const best = LARGER_WINS.has(id) ? options.reduce((a, b) => (b.days.get(date)! > a.days.get(date)! ? b : a)) : options[0];
    used.add(best);
    return { date, value: best.days.get(date)! };
  });
  if (!dailyValues.length) return device;
  const total = dailyValues.reduce((sum, day) => sum + day.value, 0);
  const sources = [...new Set([...used].flatMap((item) => (item.device ? device?.sources ?? [] : [item.name])))];
  return {
    id,
    label: def.label,
    unit: def.unit,
    status: 'loaded',
    value: def.aggregate === 'avg' ? total / dailyValues.length : total,
    dailyValues,
    ...(sources.length ? { sources } : null),
  };
}

export type MergeOptions = {
  ids: readonly string[];
  start: Date;
  end: Date;
  /** For the AI export: leaves out records whose provider forbids that use. */
  forAi?: boolean;
};

/**
 * Adds imported records to what the phone's health store returned, without
 * counting anything twice. The phone comes first because it already combines
 * its own sources.
 */
export function mergeWearables(snapshot: HealthSnapshot, records: readonly WearableRecord[], { ids, start, end, forAi }: MergeOptions): HealthSnapshot {
  const usable = forAi ? records.filter((record) => !isCloudProviderId(record.source) || CLOUD_PROVIDERS[record.source].aiExport) : records;
  if (!usable.length) return snapshot;
  const [firstDay, lastDay] = [localDate(start), localDate(end)];
  const series = new Map<string, Map<string, Series>>();
  for (const record of usable) {
    if (record.kind !== 'day' || record.date < firstDay || record.date > lastDay) continue;
    for (const [id, value] of Object.entries(record.metrics) as [DayMetric, number][]) {
      const sources = series.get(id) ?? new Map<string, Series>();
      series.set(id, sources);
      const item = sources.get(record.source) ?? { name: sourceName(record.source), days: new Map<string, number>() };
      sources.set(record.source, item);
      item.days.set(record.date, value * (SCALE[id] ?? 1));
    }
  }
  const device = new Map(snapshot.metrics.map((metric) => [metric.id, metric]));
  const metrics = ids.flatMap((id) => mergeMetric(id, device.get(id), [...(series.get(id)?.values() ?? [])]) ?? []);

  const inRange = (item: { endTime: string; startTime: string }) => Date.parse(item.endTime) > start.getTime() && Date.parse(item.startTime) <= end.getTime();
  const activities = usable.filter((record): record is WearableActivity => record.kind === 'activity' && inRange(record)).map(activitySummary);
  const sleeps = usable.filter((record): record is WearableSleep => record.kind === 'sleep' && inRange(record)).map(sleepSummary);
  return {
    ...snapshot,
    metrics,
    exercises: dedupeExercises([...snapshot.exercises, ...activities]).sort((a, b) => (b.startTime ?? '').localeCompare(a.startTime ?? '')),
    sleepSessions: pickSleepSource([...snapshot.sleepSessions, ...sleeps]),
  };
}
