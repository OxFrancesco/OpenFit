import type { DeviceHealthResult, OnHealthPart } from './device-health-core';
import type { ExerciseSummary, HealthParts } from './health-data';
export const healthSourceName = 'Device health';
export async function requestDeviceHealth(): Promise<void> {
  throw new Error('Open OpenFit on iPhone or Android to connect Apple Health or Health Connect.');
}
export async function readDeviceHealth(_ids: string[], _start: Date, _end: Date, _parts?: HealthParts, _onPart?: OnHealthPart): Promise<DeviceHealthResult> {
  throw new Error('Health data is available in the iPhone and Android apps.');
}
export async function readWorkoutDetails(exercises: ExerciseSummary[]) { return exercises; }
export function forgetWorkoutDetails() {}
export async function openHealthSettings() { await requestDeviceHealth(); }
export async function canReadDeviceHealthInBackground() { return false; }
