/**
 * Runs the bundled worker in workerd, the runtime Cloudflare uses, with every
 * outgoing request answered by the fakes below. `bun run test:agent`
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Miniflare } from "miniflare";

const root = fileURLToPath(new URL("..", import.meta.url));
const TOKEN = "bridge-token-for-tests";
/** The shipped class plus one route that recreates an account last used by an older version, then starts it again. */
const HARNESS = `
import worker, { FittyHealthAgent as Shipped } from "./index.js";
export default worker;
export class FittyHealthAgent extends Shipped {
  async onRequest(request) {
    if (!request.url.endsWith("/test-upgrade")) return super.onRequest(request);
    const sql = this.ctx.storage.sql;
    sql.exec("CREATE TABLE fitness_oauth_transactions (state TEXT PRIMARY KEY, provider TEXT NOT NULL CHECK (provider IN ('strava', 'garmin')))");
    for (const [id, age] of [["old", 91], ["recent", 10]])
      sql.exec("INSERT INTO coach_messages VALUES (?, 'user', 'plain text', ?)", id, new Date(Date.now() - age * 86400000).toISOString());
    await this.onStart();
    await this.onStart();
    const schedules = this.getSchedules().filter((item) => item.callback === "purgeCoachMessages");
    return Response.json({
      messages: sql.exec("SELECT id FROM coach_messages").toArray().map((row) => row.id),
      oldTables: sql.exec("SELECT name FROM sqlite_master WHERE name LIKE 'fitness_oauth%'").toArray(),
      daysUntilPurge: schedules.map((item) => Math.round((item.time * 1000 - Date.now()) / 86400000))
    });
  }
}`;
let agent;
let bundle;
let outbound = [];
/** Swapped by each test. Receives the request and its body text. */
let provider = () => new Response("unexpected", { status: 500 });

before(async () => {
  bundle = mkdtempSync(join(tmpdir(), "openfit-agent-"));
  execFileSync("npx", ["wrangler", "deploy", "--dry-run", "--outdir", bundle], { cwd: root, stdio: "pipe", env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });
  agent = new Miniflare({
    modules: [
      { type: "ESModule", path: "harness.js", contents: HARNESS },
      { type: "ESModule", path: "index.js", contents: readFileSync(join(bundle, "index.js"), "utf8") }
    ],
    compatibilityDate: "2026-07-10",
    compatibilityFlags: ["nodejs_compat"],
    durableObjects: { FittyHealthAgent: { className: "FittyHealthAgent", useSQLite: true } },
    bindings: {
      HEALTH_AGENT_API_TOKEN: TOKEN, TOKEN_ENCRYPTION_KEY: "a-test-encryption-key-of-32-characters",
      OURA_CLIENT_ID: "id", OURA_CLIENT_SECRET: "secret", GARMIN_PERSONAL_API_ENABLED: "false", STRAVA_CLIENT_ID: "", GARMIN_CLIENT_ID: ""
    },
    outboundService: async (request) => {
      const body = await request.text();
      outbound.push({ url: request.url, method: request.method, body });
      return provider(request, body);
    }
  });
});
after(async () => {
  await agent?.dispose();
  if (bundle) rmSync(bundle, { recursive: true, force: true });
});

async function call(account, method, path, body, token = TOKEN) {
  const response = await agent.dispatchFetch(`http://agent/agents/fitty-health-agent/${account}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body)
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}
const oura = async (account) => (await call(account, "GET", "/fitness/connections")).body.connections.find((item) => item.provider === "oura");
const tokens = (name, expires = 3600) => Response.json({ access_token: `access-${name}`, refresh_token: `refresh-${name}`, expires_in: expires });

async function connect(account, name = "1", expires) {
  const verifier = randomBytes(32).toString("base64url");
  const state = `state-${randomBytes(16).toString("hex")}`;
  const start = await call(account, "POST", "/fitness/oauth/oura/start", { state, redirectUri: "https://app.example/api/fitness/oura/callback" });
  assert.equal(start.status, 200);
  const done = await call(account, "POST", "/fitness/oauth/oura/complete", { state, code: "code", linkChallenge: createHash("sha256").update(verifier).digest("base64url") });
  assert.equal(done.status, 200);
  provider = () => tokens(name, expires);
  const completionId = done.body.completionId;
  assert.equal((await call(account, "POST", "/fitness/oauth/oura/finalize", { completionId, linkVerifier: randomBytes(32).toString("base64url") })).status, 409, "another device cannot claim the connection");
  const result = await call(account, "POST", "/fitness/oauth/oura/finalize", { completionId, linkVerifier: verifier });
  assert.equal(result.body.state, "connected");
  assert.equal((await call(account, "POST", "/fitness/oauth/oura/finalize", { completionId, linkVerifier: verifier })).status, 409, "a completion works once");
}
const range = { start: "2026-01-01T00:00:00Z", end: "2026-01-20T00:00:00Z" };

test("requests need the bridge token, and bad JSON is the caller's error", async () => {
  assert.equal((await call("auth", "GET", "/fitness/connections", undefined, "wrong")).status, 401);
  assert.equal((await call("auth", "DELETE", "/account", undefined, "wrong")).status, 401);
  assert.equal((await call("auth", "POST", "/fitness/sync/oura", "{not json")).status, 400);
  assert.equal((await call("auth", "POST", "/ask", { question: "hi" })).status, 410);
  assert.equal((await call("auth", "POST", "/fitness/key/garmin-personal", { key: "k".repeat(40) })).status, 503);
});

test("connect, sync, renew an expired token once, then disconnect", async () => {
  await connect("sync", "1", 1);
  outbound = [];
  provider = (request) => (request.url.includes("/oauth/token") ? tokens("2") : Response.json({ data: request.url.includes("daily_activity") ? [{ day: "2026-01-02", steps: 5000 }] : [], next_token: null }));
  const synced = await call("sync", "POST", "/fitness/sync/oura", range);
  assert.deepEqual(synced.body, { provider: "oura", records: [{ kind: "day", id: "2026-01-02", source: "oura", date: "2026-01-02", metrics: { steps: 5000 } }], warnings: [], retry: false });
  assert.equal(outbound.filter((item) => item.url.includes("/oauth/token")).length, 1);
  assert.match(outbound[0].body, /refresh_token=refresh-1/);
  assert.equal((await call("sync", "POST", "/fitness/sync/oura", range)).status, 429, "an immediate repeat is held back");
  assert.equal((await call("sync", "POST", "/fitness/sync/oura", { start: "2020-01-01", end: "2026-01-01" })).status, 400);

  outbound = [];
  provider = () => new Response(null, { status: 200 });
  assert.equal((await call("sync", "DELETE", "/fitness/connections/oura")).body.state, "disconnected");
  assert.match(outbound[0].url, /oauth\/revoke\?access_token=access-2/);
  assert.equal((await call("sync", "POST", "/fitness/sync/oura", range)).status, 429);
});

test("a revoked grant asks the user to reconnect and can still be removed", async () => {
  await connect("revoked");
  provider = (request) => new Response("{}", { status: request.url.includes("/oauth/token") ? 400 : 401 });
  assert.equal((await call("revoked", "POST", "/fitness/sync/oura", range)).status, 409);
  assert.equal((await oura("revoked")).state, "reauth-required");
  assert.equal((await call("revoked", "DELETE", "/fitness/connections/oura")).body.state, "disconnected");
});

test("a provider outage does not lose the connection", async () => {
  await connect("outage");
  provider = () => new Response("down", { status: 503 });
  assert.equal((await call("outage", "POST", "/fitness/sync/oura", range)).status, 502);
  assert.equal((await call("outage", "DELETE", "/fitness/connections/oura")).status, 502);
  assert.equal((await oura("outage")).state, "connected");
  assert.equal((await call("outage", "DELETE", "/fitness/connections/oura?forceLocal=true")).body.state, "disconnected");
});

test("starting an older account upgrades its tables and books message deletion once", async () => {
  assert.deepEqual((await call("older", "POST", "/test-upgrade")).body, { messages: ["recent"], oldTables: [], daysUntilPurge: [80] });
  await connect("older");
});

test("schedule imports stop at the daily limit", async () => {
  for (let count = 0; count < 20; count += 1) assert.equal((await call("limit", "POST", "/usage/schedule-import")).status, 204);
  assert.equal((await call("limit", "POST", "/usage/schedule-import")).status, 429);
  assert.equal((await call("someone-else", "POST", "/usage/schedule-import")).status, 204);
  assert.equal((await call("limit", "POST", "/usage/anything")).status, 404);
});

test("deleting the account removes connections even when a provider does not answer", async () => {
  await connect("gone");
  provider = () => new Response("down", { status: 503 });
  assert.deepEqual((await call("gone", "DELETE", "/account")).body, { notRevoked: ["Oura"] });
  assert.equal((await oura("gone")).state, "disconnected");
  assert.deepEqual((await call("gone", "GET", "/messages")).body, { messages: [] });
});
