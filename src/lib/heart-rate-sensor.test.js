import { expect, test } from 'bun:test';
import { isWearableRecord } from '../../shared/wearables';
import { addReading, bytesFromBase64, parseHeartRateMeasurement, recordingActivity, startRecording } from './heart-rate-sensor';

const parse = (...bytes) => parseHeartRateMeasurement(Uint8Array.from(bytes));

test('reads 8-bit, 16-bit and contact flags as the Bluetooth Heart Rate service defines them', () => {
  expect(parse(0x00, 72)).toEqual({ bpm: 72, skinContact: null });
  expect(parse(0x01, 0x2c, 0x01)).toEqual({ bpm: 300, skinContact: null });
  expect(parse(0x06, 65)).toEqual({ bpm: 65, skinContact: true });
  expect(parse(0x04, 0)).toEqual({ bpm: 0, skinContact: false });
  // 0x10 adds beat intervals after the rate, which must not shift it.
  expect(parse(0x10, 80, 0x00, 0x03)).toEqual({ bpm: 80, skinContact: null });
  expect(parseHeartRateMeasurement(bytesFromBase64('AEg='))?.bpm).toBe(72);
});

test('ignores packets that are too short', () => {
  expect(parse()).toBeNull();
  expect(parse(0x00)).toBeNull();
  expect(parse(0x01, 72)).toBeNull();
});

test('a recording ignores missing pulses and becomes a valid activity', () => {
  const start = Date.parse('2026-09-10T08:00:00Z');
  const recording = [0, 100, 150, 255].reduce((current, bpm, i) => addReading(current, bpm, start + i * 1000), startRecording(start));
  const activity = recordingActivity(recording, 'strength', 'Polar H10', start + 1_800_000);
  expect(activity).toMatchObject({ source: 'bluetooth', name: 'Strength', avgHeartRate: 125, maxHeartRate: 150, activeSeconds: 1800, caloriesKcal: null });
  expect(isWearableRecord(activity)).toBe(true);
  expect(isWearableRecord(recordingActivity(startRecording(start), 'other', null, start))).toBe(true);
});
