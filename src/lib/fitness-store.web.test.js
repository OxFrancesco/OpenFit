import { beforeEach, expect, test } from 'bun:test';
import * as store from './fitness-store.web.ts';

const LOGS = 'openfit.fitness.workout-logs.v1';
const log = (id, extra = {}) => ({ id, exerciseId: 'barbell-bench-press', performedAt: '2026-09-01T10:00:00.000Z', sets: 3, reps: 8, weightKg: 60, enteredUnit: 'kg', notes: '', ...extra });
beforeEach(() => {
  const data = new Map();
  globalThis.localStorage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => void data.set(key, String(value)), removeItem: key => void data.delete(key) };
});

test('saving a log keeps stored entries this version cannot read', async () => {
  const newer = { id: 'future', shape: 'from a newer version' };
  localStorage.setItem(LOGS, JSON.stringify([log('a'), newer, log('b', { exerciseId: 'not-in-this-catalog' })]));
  await store.saveWorkoutLog(log('c'));
  await store.deleteWorkoutLog('a');
  const stored = JSON.parse(localStorage.getItem(LOGS));
  expect(stored).toContainEqual(newer);
  expect(stored.map(item => item.id).sort()).toEqual(['b', 'c', 'future']);
  expect((await store.listWorkoutLogs(null)).map(item => item.id).sort()).toEqual(['b', 'c']);
});

test('a damaged log list is set aside instead of being overwritten', async () => {
  localStorage.setItem(LOGS, '[{"id":"a","exer');
  await store.saveWorkoutLog(log('c'));
  expect(localStorage.getItem(`${LOGS}.damaged`)).toBe('[{"id":"a","exer');
  expect(await store.listWorkoutLogs(null)).toHaveLength(1);
});
