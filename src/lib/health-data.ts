import type { MetricDay } from './metric-series';
import { getMetricDef } from './metric-catalog';

export type HealthMetric = {
  id: string;
  label: string;
  value: number | null;
  unit: string;
  status: 'loaded' | 'empty' | 'error';
  error?: string;
  dailyValues?: MetricDay[];
  /** Names of the apps or devices the values came from. */
  sources?: string[];
};

export type ExerciseSummary = {
  id: string;
  name: string;
  type: string;
  startTime?: string;
  endTime?: string;
  activeMinutes: number | null;
  caloriesKcal: number | null;
  distanceKm: number | null;
  steps: number | null;
  avgHeartRate?: number | null;
  maxHeartRate?: number | null;
  elevationGainM?: number | null;
  /** Stable id of the app or provider that recorded it, for telling sources apart. */
  source?: string;
  /** Every app or device that reported this workout, best record first. */
  sources?: string[];
};

export type SleepSummary = {
  id: string;
  /** 'nap' when the API flags the session as a nap (or it looks like one) */
  kind: 'sleep' | 'nap';
  startTime?: string;
  endTime?: string;
  minutesAsleep: number | null;
  minutesInSleepPeriod: number | null;
  deepMinutes?: number | null;
  remMinutes?: number | null;
  sources?: string[];
};

export type HealthSnapshot = {
  metrics: HealthMetric[];
  exercises: ExerciseSummary[];
  /** Sleep sessions in the range, most recent first */
  sleepSessions: SleepSummary[];
  rangeLabel: string;
  raw: {
    rollups: Record<string, unknown>;
    exercises: unknown;
    sleep: unknown;
  };
};

/** What to read next to the metrics. Workout details cost several requests per workout on Android. */
export type HealthParts = {
  /** `list` has names, times and sources only. Defaults to `full`. */
  workouts?: 'none' | 'list' | 'full';
  sleep?: boolean;
};

export type HealthSnapshotOptions = HealthParts & {
  days?: number;
  /** Metric ids to load; defaults to the default rings + cards */
  metricIds?: string[];
  /** Leaves out records whose provider forbids sharing them with an AI service. */
  forAi?: boolean;
};


export function formatMetricValue(metric: HealthMetric) {
  if (metric.value === null) {
    return '--';
  }

  const digits = getMetricDef(metric.id)?.fractionDigits ?? 0;
  return metric.value.toLocaleString(undefined, {
    maximumFractionDigits: digits,
  });
}
