import { afterAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import { fakeExpoSqlite } from '../../test-support/expo-sqlite';

mock.module('expo-sqlite', () => fakeExpoSqlite());
mock.module('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }));
const data = new Map();
const previous = globalThis.localStorage;
globalThis.localStorage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => void data.set(key, String(value)), removeItem: key => void data.delete(key) };
afterAll(() => { globalThis.localStorage = previous; });
const stores = { native: await import('./wearable-store.ts'), web: await import('./wearable-store.web.ts') };

const activity = (source, id, startTime, extra = {}) => ({ kind: 'activity', id, source, device: null, name: 'Run', sport: 'running', startTime,
  endTime: new Date(Date.parse(startTime) + 3_600_000).toISOString(), activeSeconds: 3600, distanceM: 10_000, caloriesKcal: null, avgHeartRate: null,
  maxHeartRate: null, elevationGainM: null, steps: null, ...extra });
const day = (source, date, metrics) => ({ kind: 'day', id: date, source, date, metrics });
const window = { start: new Date('2026-09-01T00:00:00Z'), end: new Date('2026-09-30T00:00:00Z') };
const ids = async (store) => (await store.listWearableRecords(window)).map((record) => record.id);

for (const [name, store] of Object.entries(stores)) {
  describe(name, () => {
    beforeEach(async () => { for (const source of ['oura', 'polar', 'file']) await store.deleteWearableSource(source); });

    test('saving the same record again updates it', async () => {
      await store.saveWearableRecords('file', [activity('file', 'a', '2026-09-10T08:00:00Z')]);
      await store.saveWearableRecords('file', [activity('file', 'a', '2026-09-10T08:00:00Z', { name: 'Edited' })]);
      expect(await store.listWearableRecords(window)).toMatchObject([{ id: 'a', name: 'Edited' }]);
    });

    test('workouts of any age can be listed, newest first', async () => {
      await store.saveWearableRecords('file', [activity('file', 'old', '2015-10-13T15:43:15Z'), activity('file', 'new', '2026-09-10T08:00:00Z'), day('file', '2026-09-10', { steps: 1 })]);
      expect((await store.listWearableActivities()).map((record) => record.id)).toEqual(['new', 'old']);
    });

    test('a complete sync removes what the provider deleted, only in its window and source', async () => {
      await store.saveWearableRecords('oura', [activity('oura', 'old', '2026-09-02T08:00:00Z'), activity('oura', 'gone', '2026-09-10T08:00:00Z'), day('oura', '2026-09-10', { steps: 5 })]);
      await store.saveWearableRecords('file', [activity('file', 'mine', '2026-09-10T08:00:00Z')]);
      await store.saveWearableRecords('oura', [activity('oura', 'new', '2026-09-11T08:00:00Z')], { start: new Date('2026-09-09T00:00:00Z'), end: window.end });
      expect((await ids(store)).sort()).toEqual(['mine', 'new', 'old']);
    });

    test('an answer without one data type keeps what is stored for that day', async () => {
      await store.saveWearableRecords('oura', [day('oura', '2026-09-10', { steps: 5, 'recovery-score': 80 })]);
      await store.saveWearableRecords('oura', [day('oura', '2026-09-10', { steps: 9 })]);
      expect(await store.listWearableRecords(window)).toMatchObject([{ metrics: { steps: 9, 'recovery-score': 80 } }]);
      await store.saveWearableRecords('oura', [day('oura', '2026-09-10', { steps: 9 })], window);
      expect((await store.listWearableRecords(window))[0].metrics).toEqual({ steps: 9 });
    });

    test('ignores records of another source and records that are not valid', async () => {
      await store.saveWearableRecords('oura', [activity('polar', 'x', '2026-09-10T08:00:00Z'), { kind: 'activity', id: 'y', source: 'oura' }]);
      expect(await ids(store)).toEqual([]);
      expect(await store.hasWearableRecords()).toBe(false);
    });

    test('sign-out drops connected accounts and keeps files', async () => {
      await store.saveWearableRecords('oura', [activity('oura', 'cloud', '2026-09-10T08:00:00Z')]);
      await store.saveSyncTime('oura', '2026-09-10T09:00:00Z');
      await store.saveWearableRecords('file', [activity('file', 'mine', '2026-09-10T08:00:00Z')]);
      expect(await store.loadSyncTimes()).toEqual({ oura: '2026-09-10T09:00:00Z' });
      await store.clearCloudWearables();
      expect(await ids(store)).toEqual(['mine']);
      expect(await store.loadSyncTimes()).toEqual({});
      expect(await store.readLocalWearables()).toHaveLength(1);
    });
  });
}
