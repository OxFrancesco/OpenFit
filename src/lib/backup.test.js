import { afterAll, beforeEach, expect, mock, test } from 'bun:test';

const data = new Map();
const previous = globalThis.localStorage;
globalThis.localStorage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => void data.set(key, String(value)), removeItem: key => void data.delete(key) };
afterAll(() => { globalThis.localStorage = previous; });
const store = await import('./fitness-store.web.ts');
const wearables = await import('./wearable-store.web.ts');
const schedules = await import('./workout-schedule-store.web.ts');
mock.module('./fitness-store', () => store);
mock.module('./wearable-store', () => wearables);
mock.module('./workout-schedule-store', () => schedules);
const { createBackup, parseBackup, restoreBackup } = await import('./backup.ts?web');

beforeEach(() => data.clear());
const log = (extra = {}) => ({ exerciseId: 'barbell-bench-press', performedAt: '2026-09-01T10:00:00.000Z', sets: 3, reps: 8, weightKg: 60, enteredUnit: 'kg', notes: '', ...extra });
const activity = (source) => ({ kind: 'activity', id: 'a', source, device: null, name: 'Run', sport: 'running', startTime: '2026-09-10T08:00:00Z', endTime: '2026-09-10T09:00:00Z',
  activeSeconds: 3600, distanceM: null, caloriesKcal: null, avgHeartRate: null, maxHeartRate: null, elevationGainM: null, steps: null });

test('a backup restores to an empty device and changes nothing when restored again', async () => {
  const exercise = await store.saveCustomExercise({ name: 'Belt squat', primaryMuscle: 'Legs', equipment: 'Machine', category: 'strength' });
  await store.saveWorkoutLogs([log({ id: 'one' }), log({ id: 'two', exerciseId: exercise.id })]);
  await store.saveCheckin({ id: 'check', schedule: { scheduleId: 'plan', scheduleDay: 'A', entryKey: 'A#run#0' }, name: 'Run', kind: 'cardio', performedAt: '2026-09-01T10:00:00.000Z' });
  await schedules.saveScheduleTemplate('plan', { title: 'Plan', sourceLanguage: 'English', dayNotes: [], warnings: [], entries: [{ day: 'A', originalName: 'Run', displayName: 'Run', translatedName: 'Run', kind: 'cardio', muscleGroup: '', prescription: '10 min', notes: '', exerciseId: null, confidence: 0, alternatives: [] }] });
  await wearables.saveWearableRecords('file', [activity('file')]);
  await wearables.saveWearableRecords('oura', [activity('oura')]);
  const text = await createBackup();
  expect(JSON.parse(text).activities.map((item) => item.source)).toEqual(['file']);

  data.clear();
  await store.loadCustomExercises();
  expect(await restoreBackup(parseBackup(text))).toEqual({ workouts: 3, schedules: 1, exercises: 1, activities: 1, skipped: 0 });
  expect((await store.listWorkoutLogs(null)).map((item) => item.id).sort()).toEqual(['one', 'two']);
  expect((await store.getExerciseById(exercise.id)).name).toBe('Belt squat');
  expect(await restoreBackup(parseBackup(text))).toEqual({ workouts: 0, schedules: 0, exercises: 0, activities: 0, skipped: 0 });
});

test('restoring keeps newer edits on this device', async () => {
  await store.saveWorkoutLog(log({ id: 'one', weightKg: 60 }));
  const text = await createBackup();
  await store.saveWorkoutLog(log({ id: 'one', weightKg: 80 }));
  await restoreBackup(parseBackup(text));
  expect((await store.getWorkoutLog('one')).weightKg).toBe(80);
});

test('rejects other files and newer formats, and counts entries it cannot read', () => {
  expect(() => parseBackup('hello')).toThrow('not an OpenFit backup');
  expect(() => parseBackup('null')).toThrow('not an OpenFit backup');
  expect(() => parseBackup('{"workouts":[]}')).toThrow('not an OpenFit backup');
  expect(() => parseBackup('{"format":"openfit-backup","version":2}')).toThrow('newer version');
  expect(parseBackup(JSON.stringify({ format: 'openfit-backup', version: 1, workouts: [log({ id: 'a' }), { id: 'b' }], activities: [activity('oura')] }))).toMatchObject({ workouts: [{ id: 'a' }], unreadable: 2 });
});
