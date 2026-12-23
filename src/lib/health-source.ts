import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { clerkSession } from './clerk-session';
import { canReadDeviceHealthInBackground, forgetWorkoutDetails, requestDeviceHealth, readDeviceHealth, readWorkoutDetails } from './device-health';
import { healthWindow, deviceSnapshot } from './device-health-core';
import { DEFAULT_CARD_IDS, DEFAULT_RING_IDS } from './metric-catalog';
import type { ExerciseSummary, HealthSnapshotOptions } from './health-data';
import { deviceProvidesMetric } from './supported-health-metrics';
import { mergeWearables } from './wearable-merge';
import { hasWearableRecords, listWearableRecords } from './wearable-store';
export { canReadDeviceHealthInBackground, healthSourceName, openHealthSettings } from './device-health';
const KEY = 'openfit.device-health-owner.v1';
export async function isHealthEnabled() {
  if (Platform.OS === 'web') return false;
  const session = await clerkSession();
  return Boolean(session && await SecureStore.getItemAsync(KEY) === session.user.id);
}
export async function connectDeviceHealth() {
  const session = await clerkSession();
  if (!session) throw new Error('Sign in to OpenFit first.');
  await requestDeviceHealth();
  if ((await clerkSession())?.id !== session.id) throw new Error('Your account changed. Please try again.');
  await SecureStore.setItemAsync(KEY, session.user.id, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
}
export async function disconnectDeviceHealth() {
  forgetWorkoutDetails();
  if (Platform.OS !== 'web') await SecureStore.deleteItemAsync(KEY);
}
/** True when there is anything to show: the phone's health store or imported wearable records. */
export async function hasHealthData() {
  return await isHealthEnabled() || await hasWearableRecords();
}
const EMPTY_RESULT = { metrics: [], exercises: [], sleepSessions: [] };
/** What the phone's health store and imported wearables know about a period, combined without double counting. */
export async function fetchHealthSnapshot(options: HealthSnapshotOptions = {}) {
  const enabled = await isHealthEnabled();
  if (!enabled && !await hasWearableRecords()) throw new Error('Connect device health or a wearable first.');
  const owner = (await clerkSession())?.id;
  const { start, end } = healthWindow(Platform.OS === 'android' ? Math.min(options.days ?? 7, 30) : options.days ?? 7);
  const ids = options.metricIds ?? [...DEFAULT_RING_IDS, ...DEFAULT_CARD_IDS];
  const [result, records] = await Promise.all([
    enabled ? readDeviceHealth(ids.filter(deviceProvidesMetric), start, end, { workouts: options.workouts, sleep: options.sleep }) : EMPTY_RESULT,
    listWearableRecords({ start, end }),
  ]);
  if (enabled && ((await clerkSession())?.id !== owner || !await isHealthEnabled())) throw new Error('Your health connection changed. Please try again.');
  return mergeWearables(deviceSnapshot(result, ids, start, end), records, { ids, start, end, forAi: options.forAi });
}
/** Adds calories, distance, heart rate and climb to workouts read with `workouts: 'list'`. */
export async function fetchWorkoutDetails(exercises: ExerciseSummary[]) {
  // Imported records already say everything they know.
  const wanted = exercises.filter((item) => !(item.source && item.id.startsWith(`${item.source}:`)));
  if (!wanted.length || !await isHealthEnabled()) return exercises;
  const detailed = new Map((await readWorkoutDetails(wanted)).map((item) => [item.id, item]));
  return exercises.map((item) => detailed.get(item.id) ?? item);
}
export async function fetchHealthMetrics(ids: string[], days: number) {
  const snapshot = await fetchHealthSnapshot({ metricIds: ids, days, workouts: 'none', sleep: false });
  return { metrics: snapshot.metrics, raw: snapshot.raw.rollups };
}

export async function fetchBackgroundHealthMetrics(ids: string[]) {
  if (Platform.OS === 'web') return null;
  // Local consent survives a headless launch, where Clerk has no mounted provider.
  // Disconnecting or signing out removes this marker before clearing the widgets.
  const owner = await SecureStore.getItemAsync(KEY);
  if (!owner || !await canReadDeviceHealthInBackground()) return null;
  const { start, end } = healthWindow(1);
  const [result, records] = await Promise.all([
    readDeviceHealth(ids.filter(deviceProvidesMetric), start, end, { workouts: 'none', sleep: false }),
    listWearableRecords({ start, end }).catch(() => []),
  ]);
  if (await SecureStore.getItemAsync(KEY) !== owner) return null;
  return mergeWearables(deviceSnapshot(result, ids, start, end), records, { ids, start, end }).metrics;
}
