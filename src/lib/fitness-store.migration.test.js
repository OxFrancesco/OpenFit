import { Database } from 'bun:sqlite';
import { beforeAll, expect, mock, test } from 'bun:test';
import { fakeExpoSqlite } from '../../test-support/expo-sqlite';

// A version 3 database as shipped in APK build 10, including an exercise that has since left the catalog.
const sqlite = fakeExpoSqlite();
const old = new Database(':memory:');
old.exec(`
  CREATE TABLE exercise_catalog (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, primary_muscle TEXT NOT NULL,
    muscle_text TEXT NOT NULL, equipment TEXT NOT NULL, search_text TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1, payload TEXT NOT NULL);
  CREATE TABLE workout_logs (id TEXT PRIMARY KEY NOT NULL, exercise_id TEXT NOT NULL, performed_at TEXT NOT NULL, sets INTEGER NOT NULL,
    reps INTEGER NOT NULL, weight_kg REAL NOT NULL, entered_unit TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL,
    schedule_id TEXT, schedule_day TEXT, entry_key TEXT, FOREIGN KEY (exercise_id) REFERENCES exercise_catalog(id));
  CREATE TABLE schedule_checkins (id TEXT PRIMARY KEY NOT NULL, schedule_id TEXT NOT NULL, schedule_day TEXT NOT NULL, entry_key TEXT NOT NULL,
    name TEXT NOT NULL, kind TEXT NOT NULL, performed_at TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE app_meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
  INSERT INTO exercise_catalog VALUES ('retired-lift','Retired Lift','back','|back|','barbell','retired lift',1,
    '{"id":"retired-lift","name":"Retired Lift","primaryMuscle":"Back","secondaryMuscles":[],"equipment":"Barbell","category":"strength","aliases":[]}');
  INSERT INTO workout_logs VALUES ('log-1','retired-lift','2026-09-01T10:00:00.000Z',3,8,60,'kg','felt good','2026-09-01T10:00:00.000Z','plan','A','A#lift#0');
  INSERT INTO schedule_checkins VALUES ('check-1','plan','A','A#run#0','Run','cardio','2026-09-01T10:30:00.000Z','2026-09-01T10:30:00.000Z');
  PRAGMA user_version = 3;
`);
sqlite.files.set('openfit-fitness.db', old);
mock.module('expo-sqlite', () => sqlite);
mock.module('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }));
let store;
beforeAll(async () => { store = await import('./fitness-store.ts?migration'); });

test('upgrading keeps every log, check-in and retired exercise name', async () => {
  expect(await store.listWorkoutLogs(null)).toMatchObject([{ id: 'log-1', weightKg: 60, notes: 'felt good', schedule: { entryKey: 'A#lift#0' } }]);
  expect((await store.readAllForBackup()).checkins).toMatchObject([{ id: 'check-1', kind: 'cardio' }]);
  expect((await store.getExerciseById('retired-lift')).name).toBe('Retired Lift');
  expect(old.query('PRAGMA user_version').get().user_version).toBe(4);
});

test('custom exercises can be logged, survive a catalog reseed and are protected while used', async () => {
  const exercise = await store.saveCustomExercise({ name: '  Belt  squat ', primaryMuscle: 'Legs', equipment: 'Machine', category: 'strength' });
  expect(exercise.name).toBe('Belt squat');
  await expect(store.saveCustomExercise({ name: 'belt SQUAT', primaryMuscle: 'Legs', equipment: 'Machine', category: 'strength' })).rejects.toThrow('already exists');
  await store.saveWorkoutLog({ id: 'log-2', exerciseId: exercise.id, performedAt: '2026-09-02T10:00:00.000Z', sets: 3, reps: 5, weightKg: 100, enteredUnit: 'kg', notes: '' });
  await expect(store.deleteCustomExercise(exercise.id)).rejects.toThrow('logged sets');
  expect((await store.searchExerciseCatalog('belt')).map(item => item.id)).toContain(exercise.id);

  // A new app version ships a different catalog: the fingerprint no longer matches and the seed runs again.
  old.exec("UPDATE app_meta SET value = 'older' WHERE key = 'catalog_fingerprint'");
  store = await import("./fitness-store.ts?reopened");
  expect((await store.getExerciseById(exercise.id)).name).toBe('Belt squat');
  await store.deleteWorkoutLog('log-2');
  await store.deleteCustomExercise(exercise.id);
  expect(await store.getExerciseById(exercise.id)).toBeNull();
});
