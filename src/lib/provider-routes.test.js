import { afterEach, beforeEach, expect, mock, test } from 'bun:test';

mock.module('@clerk/backend', () => ({
  verifyToken: async (token) => { if (token !== 'good') throw new Error('bad token'); return { sub: 'user_1', sid: 'session' }; },
}));
const { getFitnessProviderRedirectUri } = await import('./fitness-connections-server.ts');
const { storageIdForAccount } = await import('../../shared/account-identity.ts');
const sync = await import('../app/api/fitness/[provider]/sync+api.ts');
const start = await import('../app/api/fitness/[provider]/start+api.ts');
const account = await import('../app/api/account/index+api.ts');
const coach = await import('../app/api/coach/ask+api.ts');

const realFetch = globalThis.fetch;
const realEnv = { ...process.env };
let calls;
let worker;
let user;
beforeEach(() => {
  Object.assign(process.env, {
    CLERK_SECRET_KEY: 'clerk', HEALTH_AGENT_URL: 'https://agent.test', HEALTH_AGENT_API_TOKEN: 'bridge',
    FITNESS_OAUTH_STATE_KEY: 'k'.repeat(40), FITNESS_PUBLIC_ORIGIN: 'https://openfit.test',
  });
  calls = [];
  user = { id: 'user_1', external_accounts: [] };
  worker = () => Response.json({});
  globalThis.fetch = async (url, init = {}) => {
    calls.push(`${init.method ?? 'GET'} ${url}`);
    if (!String(url).startsWith('https://api.clerk.com')) return worker(String(url), init);
    if (init.method === 'PATCH') Object.assign(user, JSON.parse(init.body));
    return Response.json(user);
  };
});
afterEach(() => { globalThis.fetch = realFetch; for (const key of Object.keys(process.env)) if (!(key in realEnv)) delete process.env[key]; Object.assign(process.env, realEnv); });

const post = (body, token = 'good') => new Request('https://openfit.test/api', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
const range = { start: '2026-01-01T00:00:00Z', end: '2026-01-30T00:00:00Z' };
const activity = { kind: 'activity', id: '1', source: 'oura', device: null, name: 'Run', sport: 'running', startTime: '2026-01-02T00:00:00Z', endTime: '2026-01-02T01:00:00Z', activeSeconds: null, distanceM: null, caloriesKcal: null, avgHeartRate: null, maxHeartRate: null, elevationGainM: null, steps: null };

test('every provider gets its callback from one origin, and an override wins', () => {
  expect(getFitnessProviderRedirectUri('oura')).toBe('https://openfit.test/api/fitness/oura/callback');
  process.env.OURA_REDIRECT_URI = 'https://other.test/api/fitness/oura/callback';
  expect(getFitnessProviderRedirectUri('oura')).toBe('https://other.test/api/fitness/oura/callback');
  process.env.OURA_REDIRECT_URI = 'https://other.test/api/fitness/whoop/callback';
  expect(() => getFitnessProviderRedirectUri('oura')).toThrow('OURA_REDIRECT_URI');
});

test('sync needs a session, a known provider and a sensible range, and passes on only valid records of that provider', async () => {
  worker = () => Response.json({ provider: 'oura', records: [activity, { ...activity, id: '2', source: 'whoop' }, { kind: 'activity' }], warnings: ['Sleep', 7], retry: true });
  expect((await sync.POST(post(range, 'bad'), { provider: 'oura' })).status).toBe(401);
  expect((await sync.POST(post(range), { provider: 'fitbit' })).status).toBe(404);
  expect((await sync.POST(post({ start: '2020-01-01', end: '2026-01-01' }), { provider: 'oura' })).status).toBe(400);
  expect(calls.some((call) => call.includes('agent.test'))).toBeFalse();
  expect(await (await sync.POST(post(range), { provider: 'oura' })).json()).toEqual({ provider: 'oura', records: [activity], warnings: ['Sleep'], retry: true });
});

test('the reason to reconnect reaches the user, other worker errors stay generic', async () => {
  worker = () => Response.json({ error: 'Reconnect Oura to continue', details: { code: 'reauth_required' } }, { status: 409 });
  expect(await (await sync.POST(post(range), { provider: 'oura' })).json()).toEqual({ error: 'Reconnect Oura to continue', code: 'reauth_required' });
  worker = () => Response.json({ error: 'secret internals' }, { status: 502 });
  expect(await (await sync.POST(post(range), { provider: 'oura' })).text()).not.toContain('internals');
});

test('users are only sent to the provider’s own sign-in page', async () => {
  const body = { returnUri: 'fitty://fitness-oauth', linkChallenge: 'A'.repeat(43) };
  const answer = (origin) => (_url, init) => {
    const { redirectUri, state } = JSON.parse(init.body);
    return Response.json({ authorizationUrl: `${origin}?${new URLSearchParams({ response_type: 'code', redirect_uri: redirectUri, state })}` });
  };
  worker = answer('https://cloud.ouraring.com/oauth/authorize');
  expect((await start.POST(post(body), { provider: 'oura' })).status).toBe(200);
  worker = answer('https://evil.test/oauth/authorize');
  expect((await start.POST(post(body), { provider: 'oura' })).status).toBe(502);
});

test('linking Google later does not move an account to different storage', async () => {
  expect(await storageIdForAccount('clerk', 'user_1')).toBe('user_1');
  user.external_accounts = [{ provider: 'oauth_google', provider_user_id: '123' }];
  expect(await storageIdForAccount('clerk', 'user_1')).toBe('user_1');
  expect(calls.filter((call) => call.startsWith('PATCH'))).toHaveLength(1);
});

test('account deletion erases server data first and keeps the sign-in when that fails', async () => {
  const request = () => new Request('https://openfit.test/api/account', { method: 'DELETE', headers: { Authorization: 'Bearer good' } });
  worker = () => new Response('down', { status: 500 });
  expect((await account.DELETE(request())).status).toBe(502);
  expect(calls.some((call) => call === 'DELETE https://api.clerk.com/v1/users/user_1')).toBeFalse();
  worker = () => Response.json({ notRevoked: ['Oura'] });
  expect(await (await account.DELETE(request())).json()).toEqual({ notRevoked: ['Oura'] });
  expect(calls.slice(-2)).toEqual(['DELETE https://agent.test/agents/fitty-health-agent/user_1/account', 'DELETE https://api.clerk.com/v1/users/user_1']);
});

test('the retired coach endpoint costs nothing', async () => {
  expect((await coach.POST(post({ question: 'hi' }))).status).toBe(410);
  expect(calls).toEqual([]);
});
