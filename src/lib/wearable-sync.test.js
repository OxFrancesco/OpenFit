import { expect, test } from 'bun:test';
import { spawnSync } from 'bun';

// Module substitutes stay in a separate process so other tests see the real ones.
function run(scenario) {
  const result = spawnSync([process.execPath, '--eval', `
    import { expect, mock } from 'bun:test';
    const saved = []; const deleted = []; let times = {}; let connections = [];
    let respond = async (provider) => ({ provider, records: [{ source: provider }], warnings: [] });
    const requests = [];
    mock.module('./src/lib/wearable-store', () => ({
      saveWearableRecords: async (...args) => void saved.push(args), deleteWearableSource: async (source) => { deleted.push(source); delete times[source]; },
      clearCloudWearables: async () => void deleted.push('all'), loadSyncTimes: async () => ({ ...times }), saveSyncTime: async (source, at) => { times[source] = at; },
    }));
    mock.module('./src/lib/fitness-connections-client', () => ({
      fetchFitnessConnections: async () => ({ connections }), syncFitnessProvider: async (...args) => { requests.push(args); return respond(...args); },
    }));
    const sync = await import('./src/lib/wearable-sync');
    const HOUR = 3_600_000; const ago = (hours) => new Date(Date.now() - hours * HOUR).toISOString();
    ${scenario}
  `], { cwd: new URL('../..', import.meta.url).pathname });
  expect(result.exitCode, result.stderr.toString()).toBe(0);
}

test('first sync reads 30 days, later ones re-read a few, and no-copy providers always read everything', () => run(`
  const now = new Date(); const days = (w) => Math.floor((w.request.end - w.request.start) / (24 * HOUR));
  expect(days(sync.syncWindow('oura', undefined, now))).toBe(31);
  expect(days(sync.syncWindow('oura', ago(24), now))).toBe(5);
  expect(days(sync.syncWindow('whoop', ago(24), now))).toBe(31);
`));

test('an incomplete answer never deletes stored records', () => run(`
  respond = async (provider) => ({ provider, records: [], warnings: ['sleep'] });
  await sync.syncProvider('oura');
  expect(saved[0][2]).toBeUndefined();
  respond = async (provider) => ({ provider, records: [], warnings: [] });
  await sync.syncProvider('oura');
  expect(saved[1][2].start).toBeInstanceOf(Date);
`));

test('only connected, importing and stale providers are read, and one failure does not stop the rest', () => run(`
  connections = [{ provider: 'oura', state: 'connected' }, { provider: 'polar', state: 'connected' }, { provider: 'withings', state: 'connected' },
    { provider: 'strava', state: 'connected' }, { provider: 'wahoo', state: 'reauth_required' }];
  times = { polar: ago(0.5), withings: ago(3) };
  respond = async (provider) => { if (provider === 'oura') throw new Error('Oura is down'); return { provider, records: [], warnings: [] }; };
  expect(await sync.syncDueProviders()).toEqual({ changed: true, errors: ['Oura is down'] });
  expect(requests.map((r) => r[0]).sort()).toEqual(['oura', 'withings']);
`));

test('disconnecting during a sync keeps the data from coming back', () => run(`
  let release; respond = () => new Promise((resolve) => { release = () => resolve({ records: [{}], warnings: [] }); });
  const pending = sync.syncProvider('oura');
  while (!release) await new Promise((r) => setTimeout(r, 1));
  await sync.forgetProvider('oura'); release();
  await expect(pending).rejects.toThrow('changed');
  expect(saved).toEqual([]);
`));

test('records a provider does not let apps keep expire', () => run(`
  times = { whoop: ago(30), oura: ago(300) };
  await sync.dropExpiredRecords();
  expect(deleted).toEqual(['whoop']);
`));

test('another account never sees the previous one\'s data', () => run(`
  await sync.bindWearableAccount('a'); await sync.bindWearableAccount('a');
  expect(deleted).toEqual([]);
  await sync.bindWearableAccount('b');
  expect(deleted).toEqual(['all']); expect(times.owner).toBe('b');
`));

test('a temporary failure reads the whole period again, a refused permission does not', () => run(`
  respond = async (provider) => ({ provider, records: [], warnings: ['Sleep'], retry: true });
  await sync.syncProvider('oura');
  expect(times.oura).toBeUndefined();
  connections = [{ provider: 'oura', state: 'connected' }];
  await sync.syncDueProviders(); expect(requests).toHaveLength(1); // Not again within the hour.
  respond = async (provider) => ({ provider, records: [], warnings: ['Sleep'], retry: false });
  await sync.syncProvider('oura');
  expect(times.oura).toBeDefined();
  // WHOOP data must still expire, so its time is always kept.
  respond = async (provider) => ({ provider, records: [], warnings: ['Sleep'], retry: true });
  await sync.syncProvider('whoop'); expect(times.whoop).toBeDefined();
`));

// Real provider modules and the real browser store, with a provider that answers by its own idea of a day.
const zones = ['America/Los_Angeles', 'Europe/Rome', 'Australia/Sydney', 'Pacific/Auckland'];
for (const zone of zones) for (const hour of [8, 20]) {
  test(`daily syncs at ${hour}:00 in ${zone} never lose or cut a stored day`, () => {
    const result = spawnSync([process.execPath, '--eval', `
      import { expect, mock, setSystemTime } from 'bun:test';
      const data = new Map();
      globalThis.localStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
      const store = await import('./src/lib/wearable-store.web.ts');
      mock.module('./src/lib/wearable-store', () => store);
      const { PROVIDER_MODULES } = await import('./workers/health-agent/src/providers');
      const { calendarDate, parseLastDay } = await import('./shared/wearables');
      const between = (from, to) => { const days = []; for (let t = Date.parse(from); t <= Date.parse(to); t += 86400000) days.push(new Date(t).toISOString().slice(0, 10)); return days; };
      const known = (dates) => dates.filter((d) => d >= '2026-11-20' && d <= calendarDate(new Date()));
      const fetchImpl = async (url, init) => {
        const query = new URL(url).searchParams; const form = new URLSearchParams(init?.body);
        if (url.includes('daily_activity')) return Response.json({ data: known(between(query.get('start_date'), query.get('end_date'))).map((day) => ({ day, steps: 1000 })) });
        if (url.includes('dailysummaries')) return Response.json({ data: known(between(query.get('startDate'), query.get('endDate'))).map((calendarDate) => ({ calendarDate, movement: { steps: { value: 1000 } } })) });
        if (url.includes('usercollection')) return Response.json({ data: [] });
        if (form.get('action') === 'getmeas') {
          // One morning and one evening weigh-in a day: an average that differs from 70 means half a day was read.
          const groups = [];
          for (const day of known(between('2026-11-20', '2026-12-31'))) for (const [at, value] of [[7, 69], [19, 71]]) {
            const [y, m, d] = day.split('-').map(Number); const date = new Date(y, m - 1, d, at).getTime() / 1000;
            if (date >= Number(form.get('startdate')) && date <= Number(form.get('enddate'))) groups.push({ date, attrib: 0, measures: [{ type: 1, value, unit: 0 }] });
          }
          return Response.json({ status: 0, body: { timezone: process.env.TZ, measuregrps: groups } });
        }
        if (form.get('action')) return Response.json({ status: 0, body: { activities: [], series: [] } });
        return Response.json(url.includes('activities') || url.includes('dailySleep') ? [] : {});
      };
      mock.module('./src/lib/fitness-connections-client', () => ({ fetchFitnessConnections: async () => ({ connections: [] }), syncFitnessProvider: (provider, start, end) =>
        PROVIDER_MODULES[provider].sync({ start, end, lastDay: parseLastDay(calendarDate(end), end), accessToken: 'x', fetchImpl }) }));
      const sync = await import('./src/lib/wearable-sync');
      for (let day = 5; day <= 20; day += 1) {
        setSystemTime(new Date(2026, 11, day, ${hour}));
        for (const provider of ['oura', 'withings', 'garmin-personal']) await sync.syncProvider(provider);
      }
      const all = await store.listWearableRecords({ start: new Date(2026, 10, 20), end: new Date() });
      const expected = between('2026-11-20', '2026-12-20');
      for (const provider of ['oura', 'withings', 'garmin-personal']) {
        const rows = all.filter((record) => record.source === provider);
        const dates = rows.map((record) => record.date).sort();
        // At 8:00 the day has one weigh-in so far; every finished day has both.
        expect([provider, dates]).toEqual([provider, expected]);
        if (provider === 'withings') expect(rows.filter((row) => row.date !== '2026-12-20' && row.metrics.weight !== 70)).toEqual([]);
      }
    `], { cwd: new URL('../..', import.meta.url).pathname, env: { ...process.env, TZ: zone } });
    expect(result.exitCode, result.stderr.toString()).toBe(0);
  });
}
