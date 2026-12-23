import { requireOptionalNativeModule } from 'expo';
import { Linking } from 'react-native';
import type { DeviceHealthResult, OnHealthPart } from './device-health-core';
import type { ExerciseSummary, HealthParts } from './health-data';
import { healthKitWorkoutName } from './healthkit-workout-names';

type Reader = { isAvailable(): Promise<boolean>; requestReadAuthorization(): Promise<void>;
  read(ids: string[], start: string, end: string): Promise<DeviceHealthResult> };
const reader = requireOptionalNativeModule<Reader>('OpenFitDeviceHealth');
export const healthSourceName = 'Apple Health';
async function requireReader() {
  if (!reader || !await reader.isAvailable()) throw new Error('Apple Health is unavailable. Install the latest OpenFit iPhone build.');
  return reader;
}
export async function requestDeviceHealth() { await (await requireReader()).requestReadAuthorization(); }
export async function readDeviceHealth(ids: string[], start: Date, end: Date, _parts?: HealthParts, _onPart?: OnHealthPart) {
  const result = await (await requireReader()).read(ids, start.toISOString(), end.toISOString());
  return { ...result, exercises: result.exercises.map(exercise =>
    exercise.name === 'Workout' ? { ...exercise, name: healthKitWorkoutName(exercise.type) } : exercise) };
}
/** HealthKit workouts already carry their totals. */
export async function readWorkoutDetails(exercises: ExerciseSummary[]) { return exercises; }
export function forgetWorkoutDetails() {}
export async function openHealthSettings() { await Linking.openURL('x-apple-health://'); }
/** HealthKit has no separate background grant; the BGTask reads with the normal authorization. */
export async function canReadDeviceHealthInBackground() { return Boolean(reader); }
