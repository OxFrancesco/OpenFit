import { readableLabel, type Sport, type WearableActivity } from '../../shared/wearables';

/** Bluetooth SIG Heart Rate service and its measurement characteristic, used by straps, armbands and watches that broadcast. */
export const HEART_RATE_SERVICE = '0000180d-0000-1000-8000-00805f9b34fb';
export const HEART_RATE_MEASUREMENT = '00002a37-0000-1000-8000-00805f9b34fb';

export function bytesFromBase64(value: string) {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

export type HeartRateMeasurement = { bpm: number; /** Null when the sensor cannot tell. */ skinContact: boolean | null };

/** Heart Rate Service 1.0, section 3.1: a flags byte, then the rate in 8 or 16 bits. */
export function parseHeartRateMeasurement(bytes: Uint8Array): HeartRateMeasurement | null {
  if (bytes.length < 2) return null;
  const flags = bytes[0];
  const wide = (flags & 1) === 1;
  if (wide && bytes.length < 3) return null;
  const bpm = wide ? bytes[1] | (bytes[2] << 8) : bytes[1];
  return { bpm, skinContact: (flags & 0b100) !== 0 ? (flags & 0b10) !== 0 : null };
}

/** Straps report 0 while they search for a pulse. */
export const isPlausibleBpm = (bpm: number) => bpm >= 25 && bpm <= 250;

export type HeartRateRecording = { startedAt: number; lastAt: number; count: number; sum: number; max: number };

export const startRecording = (now: number): HeartRateRecording => ({ startedAt: now, lastAt: now, count: 0, sum: 0, max: 0 });

export function addReading(recording: HeartRateRecording, bpm: number, now: number): HeartRateRecording {
  if (!isPlausibleBpm(bpm)) return recording;
  return { ...recording, lastAt: now, count: recording.count + 1, sum: recording.sum + bpm, max: Math.max(recording.max, bpm) };
}

export function recordingAverage(recording: HeartRateRecording) {
  return recording.count ? Math.round(recording.sum / recording.count) : null;
}

export function recordingActivity(recording: HeartRateRecording, sport: Sport, device: string | null, end: number): WearableActivity {
  const startTime = new Date(recording.startedAt).toISOString();
  return {
    kind: 'activity',
    id: startTime,
    source: 'bluetooth',
    device,
    name: sport === 'other' ? 'Workout' : sport === 'hiit' ? 'HIIT' : readableLabel(sport),
    sport,
    startTime,
    endTime: new Date(Math.max(end, recording.startedAt + 1000)).toISOString(),
    activeSeconds: Math.max(1, Math.round((end - recording.startedAt) / 1000)),
    distanceM: null,
    caloriesKcal: null,
    avgHeartRate: recordingAverage(recording),
    maxHeartRate: recording.max || null,
    elevationGainM: null,
    steps: null,
  };
}
