import { beforeEach, expect, test } from 'bun:test';
import {
  bindSnapshotAccount,
  cachedAccount,
  clearSnapshotCache,
  detailsEpoch,
  forgetDetails,
  getKnownDetails,
  rememberDetails,
  restoreHealthCache,
  setCachedSnapshot,
  getCachedSnapshot,
  loadCachedSnapshot,
} from './health-cache';
const snapshot = {
  metrics: [{ id: 'steps', value: 42 }],
  exercises: [],
  sleepSessions: [],
  rangeLabel: 'Today',
  raw: {},
};
beforeEach(() => {
  clearSnapshotCache();
  bindSnapshotAccount('a');
});
test('returning to the same account retains cached ranges without another request', async () => {
  let calls = 0;
  const loader = async () => {
    calls++;
    return snapshot;
  };
  await loadCachedSnapshot(7, ['steps'], loader);
  bindSnapshotAccount('a');
  expect(await loadCachedSnapshot(7, ['steps'], loader)).toBe(snapshot);
  expect(calls).toBe(1);
});
test('a background prefetch and range tap share one request', async () => {
  let resolve;
  let calls = 0;
  const loader = () => {
    calls++;
    return new Promise((done) => {
      resolve = done;
    });
  };
  const first = loadCachedSnapshot(14, ['steps'], loader);
  const second = loadCachedSnapshot(14, ['steps'], loader);
  resolve(snapshot);
  expect(await first).toBe(await second);
  expect(calls).toBe(1);
});
test('an old account request cannot repopulate cache after switching accounts', async () => {
  let resolve;
  const pending = loadCachedSnapshot(
    30,
    ['steps'],
    () =>
      new Promise((done) => {
        resolve = done;
      })
  );
  bindSnapshotAccount('b');
  resolve(snapshot);
  await pending;
  expect(getCachedSnapshot(30)).toBeNull();
});
test('newly selected metrics require a top up and forced refresh bypasses fresh data', async () => {
  let calls = 0;
  const loader = async () => {
    calls++;
    return snapshot;
  };
  await loadCachedSnapshot(1, ['steps'], loader);
  await loadCachedSnapshot(1, ['steps', 'distance'], loader);
  await loadCachedSnapshot(1, ['steps'], loader, true);
  expect(calls).toBe(3);
});

const local = (daysAgo) => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const month = {
  ...snapshot,
  metrics: [
    { id: 'steps', status: 'loaded', value: 600, dailyValues: [0, 3, 20].map((ago, i) => ({ date: local(ago), value: (i + 1) * 100 })) },
    { id: 'heart-rate', status: 'loaded', value: 70, dailyValues: [{ date: local(1), value: 60 }, { date: local(20), value: 80 }] },
  ],
};
const fakeDisk = (text = null) => ({
  text,
  read() { return this.text; },
  write(next) { this.text = next; },
  remove() { this.text = null; },
});

test('a shorter period is shown from a longer one, but is still read', async () => {
  setCachedSnapshot(30, month);
  const week = getCachedSnapshot(7);
  expect(week.snapshot.metrics.map((metric) => metric.value)).toEqual([300, 60]);
  expect(getCachedSnapshot(1).snapshot.metrics.map((metric) => metric.value)).toEqual([100, null]);
  let calls = 0;
  await loadCachedSnapshot(7, ['steps'], async () => (calls++, month));
  expect(calls).toBe(1);
});
test('a slow metric does not hold back the others, also for whoever asks later', async () => {
  let emit;
  let finish;
  const seen = [];
  const first = loadCachedSnapshot(1, ['steps'], (send) => { emit = send; return new Promise((done) => { finish = done; }); }, false, (part) => seen.push(['first', part.metrics.length]));
  emit({ metrics: month.metrics.slice(0, 1) });
  const second = loadCachedSnapshot(1, ['steps'], null, false, (part) => seen.push(['second', part.metrics.length]));
  emit({ metrics: month.metrics });
  expect(seen).toEqual([['first', 1], ['second', 1], ['first', 2], ['second', 2]]);
  finish(month);
  expect(await first).toBe(await second);
});
test('the last numbers survive a restart for the same account only', async () => {
  const disk = fakeDisk(JSON.stringify({ version: 1, owner: 'a', savedAt: Date.now() - 3_600_000, snapshots: [[30, { snapshot: month, fetchedAt: Date.now() - 86_400_000 }]], workouts: [], details: [['run', { caloriesKcal: 5 }]] }));
  restoreHealthCache(disk);
  expect(cachedAccount()).toBe('a');
  expect(getCachedSnapshot(1).snapshot.metrics[0].value).toBe(100);
  expect(getKnownDetails('run').caloriesKcal).toBe(5);
  bindSnapshotAccount('b');
  expect(getCachedSnapshot(1)).toBeNull();
  expect(getKnownDetails('run')).toBeUndefined();
  expect(disk.text).toBeNull();
});
test('sign-out leaves nothing on the device, even when a read is still running', async () => {
  const disk = fakeDisk();
  restoreHealthCache(disk);
  setCachedSnapshot(1, month);
  rememberDetails('run', { caloriesKcal: 5 }, detailsEpoch());
  await new Promise((done) => setTimeout(done, 450));
  expect(JSON.parse(disk.text).owner).toBe('a');
  const started = detailsEpoch();
  forgetDetails();
  clearSnapshotCache();
  rememberDetails('run', { caloriesKcal: 5 }, started);
  await new Promise((done) => setTimeout(done, 450));
  expect(disk.text).toBeNull();
});
test('damaged, old and time-limited copies are thrown away', () => {
  const stored = (age, name) => fakeDisk(JSON.stringify({ version: 1, owner: 'z', savedAt: Date.now() - age * 86_400_000, snapshots: [[1, { snapshot: { ...month, sleepSessions: [{ id: 's', sources: [name] }] }, fetchedAt: 1 }]], workouts: [], details: [] }));
  for (const disk of [fakeDisk('{'), stored(8, 'Oura'), stored(2, 'WHOOP')]) {
    restoreHealthCache(disk);
    expect(disk.text).toBeNull();
    expect(cachedAccount()).toBe('a');
  }
  const kept = stored(2, 'Oura');
  restoreHealthCache(kept);
  expect(cachedAccount()).toBe('z');
});
