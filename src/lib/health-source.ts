import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { clerkSession, knownUserId } from './clerk-session';
import { canReadDeviceHealthInBackground, forgetWorkoutDetails, requestDeviceHealth, readDeviceHealth, readWorkoutDetails } from './device-health';
import { healthWindow, deviceSnapshot, type DeviceMetric } from './device-health-core';
import { DEFAULT_CARD_IDS, DEFAULT_RING_IDS } from './metric-catalog';
import type { OnPartial } from './health-cache';
import type { ExerciseSummary, HealthSnapshot, HealthSnapshotOptions } from './health-data';
import { deviceProvidesMetric } from './supported-health-metrics';
import { mergeWearables } from './wearable-merge';
import { hasWearableRecords, listWearableRecords } from './wearable-store';
export { canReadDeviceHealthInBackground, healthSourceName, openHealthSettings } from './device-health';
const KEY = 'openfit.device-health-owner.v1';
export async function isHealthEnabled() {
  return Boolean(await healthOwner());
}
/**
 * The account that allowed reading this phone's health store, or null. The consent is stored on
 * the device and removed on disconnect and sign-out, so reading does not wait for online sign-in.
 */
async function healthOwner() {
  if (Platform.OS === 'web') return null;
  const owner = await SecureStore.getItemAsync(KEY);
  const userId = knownUserId();
  return owner && (userId === undefined || userId === owner) ? owner : null;
}
/** The same without waiting, for the first frame. */
export function rememberedHealthOwner() {
  if (Platform.OS === 'web') return null;
  try { return SecureStore.getItem(KEY); } catch { return null; }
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
/** Metrics that finish close together are shown together. */
const PARTIAL_DELAY_MS = 60;
/** What the phone's health store and imported wearables know about a period, combined without double counting. */
export async function fetchHealthSnapshot(options: HealthSnapshotOptions = {}, onPartial?: OnPartial) {
  const owner = await healthOwner();
  const enabled = Boolean(owner);
  if (!enabled && !await hasWearableRecords()) throw new Error('Connect device health or a wearable first.');
  const { start, end } = healthWindow(Platform.OS === 'android' ? Math.min(options.days ?? 7, 30) : options.days ?? 7);
  const ids = options.metricIds ?? [...DEFAULT_RING_IDS, ...DEFAULT_CARD_IDS];
  const reading = listWearableRecords({ start, end });
  const done: DeviceMetric[] = [];
  let sleep: HealthSnapshot['sleepSessions'] | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let finished = false;
  const showPart = async () => {
    timer = undefined;
    const records = await reading;
    if (finished) return;
    const known = ids.filter((id) => !deviceProvidesMetric(id) || done.some((metric) => metric.id === id));
    const part = mergeWearables(deviceSnapshot({ ...EMPTY_RESULT, metrics: done, sleepSessions: sleep ?? [] }, known, start, end), records, { ids: known, start, end });
    onPartial?.({ metrics: part.metrics, ...(sleep ? { sleepSessions: part.sleepSessions } : null) });
  };
  const read = readDeviceHealth.bind(null, ids.filter(deviceProvidesMetric), start, end, { workouts: options.workouts, sleep: options.sleep });
  const [result, records] = await Promise.all([
    !enabled ? EMPTY_RESULT : read(onPartial && ((part) => {
      if (part.metric) done.push(part.metric);
      if (part.sleep) sleep = part.sleep;
      timer ??= setTimeout(() => void showPart().catch(() => undefined), PARTIAL_DELAY_MS);
    })),
    reading,
  ]).finally(() => { finished = true; clearTimeout(timer); });
  if (enabled && await healthOwner() !== owner) throw new Error('Your health connection changed. Please try again.');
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
