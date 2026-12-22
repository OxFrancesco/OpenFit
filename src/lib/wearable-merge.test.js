import { expect, test } from 'bun:test';
import { mergeWearables } from './wearable-merge';

const start = new Date(2026, 8, 9), end = new Date(2026, 8, 10, 23);
const options = (ids, extra) => ({ ids, start, end, ...extra });
const day = (source, date, metrics) => ({ kind: 'day', id: date, source, date, metrics });
const activity = (source, extra = {}) => ({ kind: 'activity', id: 'a', source, device: null, name: 'Morning run', sport: 'running',
  startTime: new Date(2026, 8, 10, 8).toISOString(), endTime: new Date(2026, 8, 10, 9).toISOString(), activeSeconds: 3300, distanceM: 10_000,
  caloriesKcal: null, avgHeartRate: 150, maxHeartRate: null, elevationGainM: null, steps: null, ...extra });
const metric = (id, days, sources = ['Garmin Connect']) => ({ id, label: id, unit: '', status: days.length ? 'loaded' : 'empty', value: days.reduce((sum, d) => sum + d[1], 0) || null, dailyValues: days.map(([date, value]) => ({ date, value })), sources });
const snapshot = (metrics = [], exercises = [], sleepSessions = []) => ({ rangeLabel: '', metrics, exercises, sleepSessions, raw: { rollups: {}, exercises: {}, sleep: {} } });

test('steps from a watch and a phone are never added together', () => {
  const merged = mergeWearables(snapshot([metric('steps', [['2026-09-10', 4000], ['2026-09-09', 9000]])]),
    [day('oura', '2026-09-10', { steps: 7000 }), day('oura', '2026-09-09', { steps: 100 })], options(['steps']));
  expect(merged.metrics[0]).toMatchObject({ value: 16_000, sources: ['Oura', 'Garmin Connect'] });
});

test('an averaged metric uses one source and names it', () => {
  const device = metric('daily-heart-rate-variability', [['2026-09-10', 40]]);
  const records = [day('oura', '2026-09-10', { 'daily-heart-rate-variability': 90 }), day('oura', '2026-09-09', { 'daily-heart-rate-variability': 90 })];
  expect(mergeWearables(snapshot([device]), records, options(['daily-heart-rate-variability'])).metrics[0]).toMatchObject({ value: 40, sources: ['Garmin Connect'] });
  expect(mergeWearables(snapshot([metric('daily-heart-rate-variability', [])]), records, options(['daily-heart-rate-variability'])).metrics[0]).toMatchObject({ value: 90, status: 'loaded', sources: ['Oura'] });
});

test('distance is shown in kilometres and days outside the period are ignored', () => {
  const merged = mergeWearables(snapshot(), [day('polar', '2026-09-10', { distance: 5200 }), day('polar', '2026-09-01', { distance: 9999 })], options(['distance']));
  expect(merged.metrics[0].value).toBeCloseTo(5.2);
});

test('the same run from the phone and a provider is one workout with both names', () => {
  const phone = { id: 'p', name: 'Run', type: '56', startTime: new Date(2026, 8, 10, 8, 1).toISOString(), endTime: new Date(2026, 8, 10, 9).toISOString(), activeMinutes: 59, caloriesKcal: 600, distanceKm: null, steps: null, source: 'com.garmin', sources: ['Garmin Connect'] };
  const { exercises } = mergeWearables(snapshot([], [phone]), [activity('polar')], options([]));
  expect(exercises).toHaveLength(1);
  expect(exercises[0]).toMatchObject({ caloriesKcal: 600, distanceKm: 10, avgHeartRate: 150 });
  expect([...exercises[0].sources].sort()).toEqual(['Garmin Connect', 'Polar']);
});

test('the AI export leaves out providers that forbid it and keeps files', () => {
  const records = [activity('whoop'), activity('file', { startTime: new Date(2026, 8, 9, 8).toISOString(), endTime: new Date(2026, 8, 9, 9).toISOString() }), day('oura', '2026-09-10', { steps: 7000 })];
  const merged = mergeWearables(snapshot(), records, options(['steps'], { forAi: true }));
  expect(merged.metrics).toEqual([]);
  expect(merged.exercises.map((exercise) => exercise.source)).toEqual(['file']);
});
