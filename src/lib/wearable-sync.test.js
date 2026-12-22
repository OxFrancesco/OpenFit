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
  const now = new Date(); const days = (w) => Math.round((w.end - w.start) / (24 * HOUR));
  expect(days(sync.syncWindow('oura', undefined, now))).toBe(30);
  expect(days(sync.syncWindow('oura', ago(24), now))).toBe(4);
  expect(days(sync.syncWindow('whoop', ago(24), now))).toBe(30);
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
