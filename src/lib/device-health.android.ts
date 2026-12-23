import {
  aggregateGroupByPeriod, aggregateRecord, getGrantedPermissions, getSdkStatus, initialize, openHealthConnectSettings,
  readRecords, requestPermission, SdkAvailabilityStatus,
  type AggregateResultRecordType, type BackgroundAccessPermission, type Permission, type RecordType, type RecordResult,
} from 'react-native-health-connect';
import { getMetricDef } from './metric-catalog';
import { healthAppName, healthAppNames } from './health-connect-apps';
import { exerciseTypeName } from './health-connect-exercise-names';
import { detailsEpoch, forgetDetails, getKnownDetails, rememberDetails, type WorkoutDetails } from './health-cache';
import type { ExerciseSummary, HealthParts } from './health-data';
import { fillWorkoutDetails, localDate, intervalMinutes, mergeSleepSessions, type DeviceHealthResult, type DeviceMetric, type OnHealthPart } from './device-health-core';

export const healthSourceName = 'Health Connect';
type AggregateMapping = { type: AggregateResultRecordType; path: string[]; scale?: number };
const aggregates: Record<string, AggregateMapping> = {
  steps: { type: 'Steps', path: ['COUNT_TOTAL'] },
  'active-energy-burned': { type: 'ActiveCaloriesBurned', path: ['ACTIVE_CALORIES_TOTAL', 'inKilocalories'] },
  'total-calories': { type: 'TotalCaloriesBurned', path: ['ENERGY_TOTAL', 'inKilocalories'] },
  'active-minutes': { type: 'ExerciseSession', path: ['EXERCISE_DURATION_TOTAL', 'inSeconds'], scale: 1 / 60 },
  distance: { type: 'Distance', path: ['DISTANCE', 'inKilometers'] },
  floors: { type: 'FloorsClimbed', path: ['FLOORS_CLIMBED_TOTAL'] },
  altitude: { type: 'ElevationGained', path: ['ELEVATION_GAINED_TOTAL', 'inMeters'] },
  'heart-rate': { type: 'HeartRate', path: ['BPM_AVG'] },
  'daily-resting-heart-rate': { type: 'RestingHeartRate', path: ['BPM_AVG'] },
  weight: { type: 'Weight', path: ['WEIGHT_AVG', 'inKilograms'] },
  'nutrition-log': { type: 'Nutrition', path: ['ENERGY_TOTAL', 'inKilocalories'] },
  'hydration-log': { type: 'Hydration', path: ['VOLUME_TOTAL', 'inMilliliters'] },
};
const samples: Record<string, { type: RecordType; path: string[] }> = {
  'lean-body-mass': { type: 'LeanBodyMass', path: ['mass', 'inKilograms'] },
  'blood-pressure-systolic': { type: 'BloodPressure', path: ['systolic', 'inMillimetersOfMercury'] },
  'blood-pressure-diastolic': { type: 'BloodPressure', path: ['diastolic', 'inMillimetersOfMercury'] },
  // Change from the wearer's own baseline. Each night is one record holding many changes.
  'skin-temperature': { type: 'SkinTemperature', path: ['delta', 'inCelsius'] },
  'body-fat': { type: 'BodyFat', path: ['percentage'] },
  'core-body-temperature': { type: 'BodyTemperature', path: ['temperature', 'inCelsius'] },
  'blood-glucose': { type: 'BloodGlucose', path: ['level', 'inMilligramsPerDeciliter'] },
  'daily-oxygen-saturation': { type: 'OxygenSaturation', path: ['percentage'] },
  'daily-respiratory-rate': { type: 'RespiratoryRate', path: ['rate'] },
  'daily-vo2-max': { type: 'Vo2Max', path: ['vo2MillilitersPerMinuteKilogram'] },
  'daily-heart-rate-variability': { type: 'HeartRateVariabilityRmssd', path: ['heartRateVariabilityMillis'] },
};
const permissions: Permission[] = [...new Set<RecordType>([
  ...Object.values(aggregates).map(x => x.type), ...Object.values(samples).map(x => x.type), 'SleepSession', 'ExerciseSession',
])].map(recordType => ({ accessType: 'read', recordType }));
// Lets the headless widget task read Health Connect when OpenFit is not on screen.
const backgroundAccess: BackgroundAccessPermission = { accessType: 'read', recordType: 'BackgroundAccessPermission' };
async function ready() {
  const status = await getSdkStatus();
  if (status !== SdkAvailabilityStatus.SDK_AVAILABLE || !await initialize()) {
    throw new Error('Install or update Health Connect, then try connecting again.');
  }
}
export async function requestDeviceHealth() {
  await ready();
  const granted = await requestPermission([...permissions, backgroundAccess]);
  if (!granted.some(p => p.accessType === 'read' && permissions.some(w => w.recordType === p.recordType))) {
    throw new Error('No health permissions were granted. Choose the data you want OpenFit to read.');
  }
}
export async function canReadDeviceHealthInBackground() {
  await ready();
  return (await getGrantedPermissions()).some(p => p.accessType === 'read' && p.recordType === backgroundAccess.recordType);
}
export async function openHealthSettings() { openHealthConnectSettings(); }
function numberAt(value: unknown, path: string[]) {
  for (const key of path) {
    if (!value || typeof value !== 'object') return null;
    value = (value as Record<string, unknown>)[key];
  }
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
async function allRecords<T extends RecordType>(type: T, start: Date, end: Date): Promise<RecordResult<T>[]> {
  const records: RecordResult<T>[] = [];
  let pageToken: string | undefined;
  do {
    const page = await readRecords(type, { timeRangeFilter: { operator: 'between', startTime: start.toISOString(), endTime: end.toISOString() }, pageSize: 1000, pageToken });
    records.push(...page.records);
    pageToken = page.pageToken;
  } while (pageToken);
  return records;
}
type Reading = { date: string; value: number; origin: string };
function sampleReadings(record: RecordResult<RecordType>, path: string[]): Reading[] {
  const origin = record.metadata?.dataOrigin ?? '';
  const samples: unknown[] = 'deltas' in record && Array.isArray(record.deltas) ? record.deltas : [record];
  return samples.flatMap((sample) => {
    const time = sample && typeof sample === 'object' ? 'time' in sample ? sample.time : 'startTime' in sample ? sample.startTime : null : null;
    const value = numberAt(sample, path);
    return typeof time === 'string' && value !== null ? [{ date: localDate(new Date(time)), value, origin }] : [];
  });
}
/**
 * Health Connect removes duplicates only from totals. For averages, mixing a watch
 * with a ring would describe neither, so the app that covers the most days is used alone.
 */
function mainOrigin(readings: Reading[]) {
  const days = new Map<string, Set<string>>();
  for (const { date, origin } of readings) days.set(origin, (days.get(origin) ?? new Set()).add(date));
  return [...days].sort((a, b) => b[1].size - a[1].size)[0]?.[0] ?? '';
}
const NO_DETAILS: WorkoutDetails = { caloriesKcal: null, distanceKm: null, avgHeartRate: null, maxHeartRate: null, elevationGainM: null };
/** Watches can deliver calories or heart rate some time after the workout itself. */
const SETTLED_AFTER_MS = 6 * 60 * 60 * 1000;

/**
 * Health Connect stores calories, distance and heart rate apart from the workout, so every
 * workout costs several requests, and Health Connect limits how many an app may make.
 * Ask only for workouts that are on screen or exported; finished ones are remembered.
 */
async function workoutDetails(startTime: string, endTime: string, allowed: ReadonlySet<string>): Promise<WorkoutDetails> {
  const key = `${startTime}/${endTime}/${[...allowed].sort().join()}`;
  const known = getKnownDetails(key);
  if (known) return known;
  const epoch = detailsEpoch();
  let failed = false;
  const total = async (type: AggregateResultRecordType, paths: string[][]) => {
    const none = paths.map(() => null);
    if (!allowed.has(type)) return none;
    try {
      const result = await aggregateRecord({ recordType: type, timeRangeFilter: { operator: 'between', startTime, endTime } });
      return result.dataOrigins?.length ? paths.map(path => numberAt(result, path)) : none;
    } catch { failed = true; return none; }
  };
  const [[active], [distanceKm], [avgHeartRate, maxHeartRate], [elevationGainM]] = await Promise.all([
    total('ActiveCaloriesBurned', [['ACTIVE_CALORIES_TOTAL', 'inKilocalories']]),
    total('Distance', [['DISTANCE', 'inKilometers']]),
    total('HeartRate', [['BPM_AVG'], ['BPM_MAX']]),
    total('ElevationGained', [['ELEVATION_GAINED_TOTAL', 'inMeters']]),
  ]);
  // Some apps, Google Health among them, write only total calories.
  const caloriesKcal = active ?? (await total('TotalCaloriesBurned', [['ENERGY_TOTAL', 'inKilocalories']]))[0];
  const details = { caloriesKcal, distanceKm, avgHeartRate, maxHeartRate, elevationGainM };
  if (!failed && Date.now() - Date.parse(endTime) > SETTLED_AFTER_MS) rememberDetails(key, details, epoch);
  return details;
}
async function addDetails(exercises: ExerciseSummary[], allowed: ReadonlySet<string>) {
  return Promise.all(exercises.map(async exercise => exercise.startTime && exercise.endTime
    ? fillWorkoutDetails(exercise, await workoutDetails(exercise.startTime, exercise.endTime, allowed)) : exercise));
}
/** Adds calories, distance, heart rate and climb to workouts that were read as a list. */
export async function readWorkoutDetails(exercises: ExerciseSummary[]) {
  await ready();
  return addDetails(exercises, await grantedTypes());
}
export function forgetWorkoutDetails() { forgetDetails(); }
async function grantedTypes(): Promise<ReadonlySet<string>> {
  return new Set((await getGrantedPermissions()).filter(p => p.accessType === 'read').map(p => p.recordType));
}

/** `onPart` receives each metric and the sleep sessions as soon as they are read: one slow type must not hold back the rest. */
export async function readDeviceHealth(ids: string[], start: Date, end: Date, parts: HealthParts = {}, onPart?: OnHealthPart): Promise<DeviceHealthResult> {
  await ready();
  const allowed = await grantedTypes();
  const readMetric = async (id: string): Promise<DeviceMetric> => {
    const mapping = aggregates[id] ?? samples[id];
    if (!mapping) return { id, value: null, error: 'This metric is not available from Health Connect.' };
    if (!allowed.has(mapping.type)) return { id, value: null, error: 'Allow this data type in Health Connect to display it.' };
    try {
      let dailyValues: { date: string; value: number }[];
      let sources: string[];
      if (aggregates[id]) {
        const a = aggregates[id];
        const read = (dataOriginFilter?: string[]) => aggregateGroupByPeriod({ recordType: a.type,
          timeRangeFilter: { operator: 'between', startTime: start.toISOString(), endTime: end.toISOString() },
          timeRangeSlicer: { period: 'DAYS', length: 1 }, ...(dataOriginFilter ? { dataOriginFilter } : null) });
        let groups = await read();
        const seen = groups.flatMap(g => (g.result.dataOrigins ?? []).map(origin => ({ date: g.startTime, value: 0, origin })));
        if (getMetricDef(id)?.aggregate === 'avg' && new Set(seen.map(item => item.origin)).size > 1) groups = await read([mainOrigin(seen)]);
        dailyValues = groups.flatMap(g => {
          // The bridge converts absent aggregate quantities to zero. An empty origin list means no data.
          const value = g.result.dataOrigins?.length ? numberAt(g.result, a.path) : null;
          return value === null ? [] : [{ date: localDate(new Date(g.startTime)), value: value * (a.scale ?? 1) }];
        });
        sources = healthAppNames(groups.flatMap(g => g.result.dataOrigins ?? []));
      } else {
        const readings = (await allRecords(mapping.type, start, end)).flatMap(record => sampleReadings(record, mapping.path));
        const origin = mainOrigin(readings);
        const byDay = new Map<string, number[]>();
        for (const reading of readings) {
          if (reading.origin === origin) byDay.set(reading.date, [...(byDay.get(reading.date) ?? []), reading.value]);
        }
        dailyValues = [...byDay].map(([date, values]) => ({ date, value: values.reduce((a,b) => a+b,0)/values.length })).sort((a,b) => a.date.localeCompare(b.date));
        sources = readings.length ? healthAppNames([origin]) : [];
      }
      const value = dailyValues.length ? dailyValues.reduce((sum, d) => sum + d.value, 0) / (getMetricDef(id)?.aggregate === 'avg' ? dailyValues.length : 1) : null;
      return { id, value, dailyValues, ...(sources.length ? { sources } : null) };
    } catch (cause) { return { id, value: null, error: cause instanceof Error ? cause.message : 'Health Connect could not read this metric.' }; }
  };
  const sleepStart = new Date(Math.max(start.getTime() - 36 * 60 * 60 * 1000, end.getTime() - 30 * 24 * 60 * 60 * 1000));
  const readSleep = async () => {
    const nights = (await allRecords('SleepSession', sleepStart, end)).map(night => ({ ...night, source: night.metadata?.dataOrigin, sourceName: healthAppName(night.metadata?.dataOrigin) ?? undefined }));
    return mergeSleepSessions(nights, start, end);
  };
  const [metrics, workouts, sleepSessions] = await Promise.all([
    Promise.all(ids.map(async id => { const metric = await readMetric(id); onPart?.({ metric }); return metric; })),
    parts.workouts !== 'none' && allowed.has('ExerciseSession') ? allRecords('ExerciseSession', start, end) : [],
    parts.sleep !== false && allowed.has('SleepSession') ? readSleep().then(sleep => { onPart?.({ sleep }); return sleep; }) : [],
  ]);
  const exercises = workouts.sort((a, b) => b.startTime.localeCompare(a.startTime)).map((w): ExerciseSummary => {
    const app = healthAppName(w.metadata?.dataOrigin);
    return {
      id: w.metadata?.id ?? w.startTime, name: w.title || exerciseTypeName(w.exerciseType),
      type: String(w.exerciseType), startTime: w.startTime, endTime: w.endTime,
      activeMinutes: intervalMinutes(w.startTime, w.endTime), steps: null, ...NO_DETAILS,
      ...(app ? { source: w.metadata?.dataOrigin, sources: [app] } : null),
    };
  });

  return { metrics, exercises: parts.workouts === 'list' ? exercises : await addDetails(exercises, allowed), sleepSessions };
}
