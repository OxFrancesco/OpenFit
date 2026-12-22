import { Agent, routeAgentRequest } from "agents";

import { decryptJson, encryptJson, type EncryptedJson } from "./crypto";
import {
  buildAuthorizationUrl,
  connectionSummary,
  createOAuthTransaction,
  credentialNeedsRefresh,
  exchangeAuthorizationCode,
  FITNESS_PROVIDERS,
  generateFitnessOAuthCompletionId,
  parseFitnessOAuthCompleteInput,
  parseFitnessOAuthFinalizeInput,
  parseFitnessOAuthStartInput,
  parsePendingFitnessAuthorization,
  parseFitnessProvider,
  parseProviderCredential,
  refreshProviderCredential,
  revokeProviderCredential,
  verifyFitnessLinkChallenge
} from "./fitness-oauth";
import type {
  FitnessConnectionSummary,
  FitnessOAuthEnv,
  FitnessOAuthCompleteInput,
  FitnessOAuthFinalizeInput,
  FitnessOAuthPendingCompletion,
  FitnessOAuthStartInput,
  FitnessProvider,
  OAuthTransaction,
  ProviderCredential,
  StoredFitnessConnection
} from "./fitness-oauth";
import {
  emptyResponse,
  errorResponse,
  handleOptions,
  HttpError,
  jsonResponse,
  readJson,
  requireBearerAuth,
  withCors
} from "./http";
import { PROVIDER_MODULES } from "./providers";
import { asRecord, ReauthRequired, Unauthorized } from "./providers/http";
import { CLOUD_PROVIDERS, MAX_SYNC_DAYS } from "../../../shared/wearable-providers";
import type { SyncRange } from "./providers/types";
import { parseLastDay, type WearableSyncResponse } from "../../../shared/wearables";
import { isWebSocketUpgrade } from "./request-security";

type AppEnv = Env & FitnessOAuthEnv & {
  CLERK_SECRET_KEY: string;
  HEALTH_AGENT_API_TOKEN: string;
  HEALTH_AGENT_CLERK_API_TOKEN?: string;
  TOKEN_ENCRYPTION_KEY: string;
};

type EncryptedFitnessConnection = Omit<StoredFitnessConnection, "credential"> & {
  credential: EncryptedJson;
};

type HealthAgentState = {
  fitness?: Partial<Record<FitnessProvider, EncryptedFitnessConnection>>;
  google?: {
    connectedAt: string;
    refreshToken?: EncryptedJson;
    clerkUserId?: string;
    scope?: string;
  };
};

type CoachMessageRow = {
  content: string;
  created_at: string;
  id: string;
  role: "assistant" | "user";
};

type OAuthTransactionRow = {
  code_verifier: string | null;
  expires_at: number;
  provider: FitnessProvider;
  redirect_uri: string;
  state: string;
};

type PendingOAuthCompletionRow = {
  authorization_ciphertext: string;
  authorization_iv: string;
  code_verifier: string | null;
  completion_id: string;
  expires_at: number;
  link_challenge: string;
  provider: FitnessProvider;
  redirect_uri: string;
};

const COACH_MESSAGE_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const FITNESS_OAUTH_PENDING_TTL_MS = 10 * 60 * 1000;
/** Leaves room for a retry storm on one account without letting it spend a provider's shared quota. */
const MIN_SYNC_INTERVAL_MS = 15 * 1000;
const DAILY_LIMITS: Record<string, number> = { "schedule-import": 20 };
const COACH_RETIRED = "The coach has been retired. You can still read and delete earlier messages.";

export class FittyHealthAgent extends Agent<AppEnv, HealthAgentState> {
  initialState: HealthAgentState = {};
  private stateMutationTail: Promise<void> = Promise.resolve();
  private lastSyncAt = new Map<FitnessProvider, number>();

  async onStart(): Promise<void> {
    this.sql`
      CREATE TABLE IF NOT EXISTS coach_messages (
        id TEXT PRIMARY KEY,
        role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
        content TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `;
    this.sql`
      CREATE INDEX IF NOT EXISTS idx_coach_messages_created_at
      ON coach_messages (created_at)
    `;
    // The first version of these tables only accepted Strava and Garmin. Their rows live for ten minutes, so nothing is worth moving.
    this.sql`DROP TABLE IF EXISTS fitness_oauth_transactions`;
    this.sql`DROP TABLE IF EXISTS fitness_oauth_pending_completions`;
    this.sql`
      CREATE TABLE IF NOT EXISTS oauth_transactions (
        state TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        redirect_uri TEXT NOT NULL,
        code_verifier TEXT,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      )
    `;
    this.sql`
      CREATE TABLE IF NOT EXISTS oauth_pending_completions (
        completion_id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        redirect_uri TEXT NOT NULL,
        code_verifier TEXT,
        link_challenge TEXT NOT NULL,
        authorization_ciphertext TEXT NOT NULL,
        authorization_iv TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      )
    `;
    this.sql`
      CREATE TABLE IF NOT EXISTS daily_usage (
        day TEXT NOT NULL,
        name TEXT NOT NULL,
        count INTEGER NOT NULL,
        PRIMARY KEY (day, name)
      )
    `;
    this.purgeExpiredOAuthTransactions();
    this.purgeExpiredOAuthPendingCompletions();
    await this.purgeCoachMessages();
    if (this.state.google) {
      const { google: _retired, ...state } = this.state;
      this.setState(state);
    }
  }

  async onRequest(request: Request): Promise<Response> {
    if (request.method === "OPTIONS") {
      return handleOptions(request, this.env);
    }

    try {
      const requestUrl = new URL(request.url);
      const path = agentSubpath(requestUrl.pathname);

      await requireBearerAuth(request, this.env);

      if (request.method === "GET" && path === "/status") {
        return jsonResponse(await this.status(), request, this.env);
      }

      if (request.method === "GET" && path === "/fitness/connections") {
        return jsonResponse({ connections: this.listFitnessConnections() }, request, this.env);
      }

      const oauthStart = path.match(/^\/fitness\/oauth\/([^/]+)\/start$/);
      if (request.method === "POST" && oauthStart) {
        const provider = parseFitnessProvider(oauthStart[1]);
        const body = parseFitnessOAuthStartInput(await readJson(request));
        return jsonResponse(await this.startFitnessOAuth(provider, body), request, this.env);
      }

      const oauthComplete = path.match(/^\/fitness\/oauth\/([^/]+)\/complete$/);
      if (request.method === "POST" && oauthComplete) {
        const provider = parseFitnessProvider(oauthComplete[1]);
        const body = parseFitnessOAuthCompleteInput(await readJson(request));
        return jsonResponse(await this.completeFitnessOAuth(provider, body), request, this.env);
      }

      const oauthFinalize = path.match(/^\/fitness\/oauth\/([^/]+)\/finalize$/);
      if (request.method === "POST" && oauthFinalize) {
        const provider = parseFitnessProvider(oauthFinalize[1]);
        const body = parseFitnessOAuthFinalizeInput(await readJson(request));
        return jsonResponse(await this.finalizeFitnessOAuth(provider, body), request, this.env);
      }

      const disconnect = path.match(/^\/fitness\/connections\/([^/]+)$/);
      if (request.method === "DELETE" && disconnect) {
        const provider = parseFitnessProvider(disconnect[1]);
        const forceLocal = requestUrl.searchParams.get("forceLocal") === "true";
        return jsonResponse(
          await this.disconnectFitnessProvider(provider, forceLocal),
          request,
          this.env
        );
      }

      if (["/connect", "/connect-clerk", "/internal/connect-google", "/snapshot", "/data-points/list", "/data-points/rollup"].includes(path)) {
        throw new HttpError(410, "Google Health cloud access has been retired. Update OpenFit to use device health.");
      }

      if (request.method === "POST" && path === "/ask") {
        throw new HttpError(410, COACH_RETIRED);
      }

      const sync = path.match(/^\/fitness\/sync\/([^/]+)$/);
      if (request.method === "POST" && sync) {
        const provider = parseFitnessProvider(sync[1]);
        return jsonResponse(await this.syncFitnessProvider(provider, parseSyncRange(await readJson(request))), request, this.env);
      }

      const connectKey = path.match(/^\/fitness\/key\/([^/]+)$/);
      if (request.method === "POST" && connectKey) {
        const provider = parseFitnessProvider(connectKey[1]);
        return jsonResponse(await this.connectWithKey(provider, parseProviderKey(await readJson(request))), request, this.env);
      }

      const usage = path.match(/^\/usage\/([a-z-]+)$/);
      if (request.method === "POST" && usage) {
        this.countDailyUse(usage[1]);
        return emptyResponse(request, this.env);
      }

      if (request.method === "DELETE" && path === "/account") {
        return jsonResponse(await this.deleteAccountData(), request, this.env);
      }

      if (request.method === "GET" && path === "/messages") {
        return jsonResponse({ messages: await this.listMessages() }, request, this.env);
      }

      if (request.method === "DELETE" && path === "/messages") {
        this.sql`DELETE FROM coach_messages`;
        return emptyResponse(request, this.env);
      }

      throw new HttpError(404, "Not found");
    } catch (error) {
      return errorResponse(error, request, this.env);
    }
  }

  private status(): Record<string, unknown> {
    return { connected: true, healthSource: "device" };
  }

  private listFitnessConnections(): FitnessConnectionSummary[] {
    return FITNESS_PROVIDERS.map((provider) => this.fitnessConnectionSummary(provider));
  }

  private fitnessConnectionSummary(provider: FitnessProvider): FitnessConnectionSummary {
    const connection = this.state.fitness?.[provider];
    return connectionSummary(
      provider,
      this.env,
      connection
        ? {
            connectedAt: connection.connectedAt,
            externalAccountLabel: connection.externalAccountLabel,
            grantedScopes: connection.grantedScopes,
            reauthRequired: connection.reauthRequired
          }
        : undefined
    );
  }

  private async startFitnessOAuth(
    provider: FitnessProvider,
    input: FitnessOAuthStartInput
  ): Promise<{ authorizationUrl: string }> {
    if (!this.env.TOKEN_ENCRYPTION_KEY) {
      throw new HttpError(503, "Secure fitness credential storage is not configured", {
        provider,
        unavailableReason: "not-configured"
      });
    }
    const transaction = await createOAuthTransaction(provider, input);
    const authorizationUrl = await buildAuthorizationUrl(transaction, this.env);
    const now = Date.now();
    this.purgeExpiredOAuthTransactions(now);
    this.purgeExpiredOAuthPendingCompletions(now);

    const existing = this.sql<{ state: string }>`
      SELECT state
      FROM oauth_transactions
      WHERE state = ${transaction.state}
      LIMIT 1
    `;
    if (existing.length) {
      throw new HttpError(409, "An OAuth transaction already exists for this state");
    }

    this.sql`
      INSERT INTO oauth_transactions (
        state,
        provider,
        redirect_uri,
        code_verifier,
        expires_at,
        created_at
      ) VALUES (
        ${transaction.state},
        ${transaction.provider},
        ${transaction.redirectUri},
        ${transaction.codeVerifier ?? null},
        ${transaction.expiresAt},
        ${now}
      )
    `;

    return { authorizationUrl };
  }

  private async completeFitnessOAuth(
    provider: FitnessProvider,
    input: FitnessOAuthCompleteInput
  ): Promise<FitnessOAuthPendingCompletion> {
    return this.withStateMutation(async () => {
      if (!this.env.TOKEN_ENCRYPTION_KEY) {
        throw new HttpError(503, "Secure fitness credential storage is not configured", {
          provider,
          unavailableReason: "not-configured"
        });
      }
      const transaction = this.consumeOAuthTransaction(provider, input.state);
      if (input.error) {
        throw new HttpError(400, `${CLOUD_PROVIDERS[provider].name} authorization was not completed`);
      }
      if (!input.code) {
        throw new HttpError(400, "OAuth authorization code is missing");
      }

      const encryptedAuthorization = await encryptJson(
        {
          code: input.code,
          scope: input.scope,
          version: 1
        },
        this.env.TOKEN_ENCRYPTION_KEY
      );
      const completionId = generateFitnessOAuthCompletionId();
      const now = Date.now();
      const expiresAt = now + FITNESS_OAUTH_PENDING_TTL_MS;
      this.purgeExpiredOAuthPendingCompletions(now);
      this.sql`
        INSERT INTO oauth_pending_completions (
          completion_id,
          provider,
          redirect_uri,
          code_verifier,
          link_challenge,
          authorization_ciphertext,
          authorization_iv,
          expires_at,
          created_at
        ) VALUES (
          ${completionId},
          ${provider},
          ${transaction.redirectUri},
          ${transaction.codeVerifier ?? null},
          ${input.linkChallenge},
          ${encryptedAuthorization.ciphertext},
          ${encryptedAuthorization.iv},
          ${expiresAt},
          ${now}
        )
      `;

      return { completionId, provider, state: "pending" };
    });
  }

  private async finalizeFitnessOAuth(
    provider: FitnessProvider,
    input: FitnessOAuthFinalizeInput
  ): Promise<FitnessConnectionSummary> {
    return this.withStateMutation(async () => {
      if (!this.env.TOKEN_ENCRYPTION_KEY) {
        throw new HttpError(503, "Secure fitness credential storage is not configured", {
          provider,
          unavailableReason: "not-configured"
        });
      }

      const now = Date.now();
      this.purgeExpiredOAuthPendingCompletions(now);
      const pendingRows = this.sql<PendingOAuthCompletionRow>`
        SELECT
          completion_id,
          provider,
          redirect_uri,
          code_verifier,
          link_challenge,
          authorization_ciphertext,
          authorization_iv,
          expires_at
        FROM oauth_pending_completions
        WHERE completion_id = ${input.completionId}
          AND provider = ${provider}
          AND expires_at > ${now}
        LIMIT 1
      `;
      const pending = pendingRows[0];
      if (
        !pending ||
        !(await verifyFitnessLinkChallenge(input.linkVerifier, pending.link_challenge))
      ) {
        throw new HttpError(409, "Pending OAuth completion is missing, expired, already used, or invalid");
      }

      const consumeNow = Date.now();
      const consumedRows = this.sql<PendingOAuthCompletionRow>`
        DELETE FROM oauth_pending_completions
        WHERE completion_id = ${input.completionId}
          AND provider = ${provider}
          AND expires_at > ${consumeNow}
        RETURNING
          completion_id,
          provider,
          redirect_uri,
          code_verifier,
          link_challenge,
          authorization_ciphertext,
          authorization_iv,
          expires_at
      `;
      const consumed = consumedRows[0];
      if (!consumed) {
        throw new HttpError(409, "Pending OAuth completion is missing, expired, or already used");
      }

      const authorization = parsePendingFitnessAuthorization(
        await decryptJson(
          {
            ciphertext: consumed.authorization_ciphertext,
            iv: consumed.authorization_iv,
            version: 1
          },
          this.env.TOKEN_ENCRYPTION_KEY
        )
      );
      const transaction: OAuthTransaction = {
        codeVerifier: consumed.code_verifier ?? undefined,
        expiresAt: consumed.expires_at,
        provider: consumed.provider,
        redirectUri: consumed.redirect_uri,
        state: consumed.completion_id
      };
      const credential = await exchangeAuthorizationCode(
        transaction,
        authorization.code,
        authorization.scope,
        this.env
      );
      await this.storeFitnessConnectionUnlocked(credential);
      return this.fitnessConnectionSummary(provider);
    });
  }

  private consumeOAuthTransaction(provider: FitnessProvider, state: string): OAuthTransaction {
    const now = Date.now();
    const rows = this.sql<OAuthTransactionRow>`
      DELETE FROM oauth_transactions
      WHERE state = ${state}
        AND provider = ${provider}
        AND expires_at > ${now}
      RETURNING state, provider, redirect_uri, code_verifier, expires_at
    `;
    this.purgeExpiredOAuthTransactions(now);

    const row = rows[0];
    if (!row) {
      throw new HttpError(409, "OAuth transaction is missing, expired, or already used");
    }
    return {
      codeVerifier: row.code_verifier ?? undefined,
      expiresAt: row.expires_at,
      provider: row.provider,
      redirectUri: row.redirect_uri,
      state: row.state
    };
  }

  private purgeExpiredOAuthTransactions(now = Date.now()): void {
    this.sql`DELETE FROM oauth_transactions WHERE expires_at <= ${now}`;
  }

  private purgeExpiredOAuthPendingCompletions(now = Date.now()): void {
    this.sql`DELETE FROM oauth_pending_completions WHERE expires_at <= ${now}`;
  }

  private async storeFitnessConnectionUnlocked(
    credential: ProviderCredential,
    connectedAt = new Date().toISOString()
  ): Promise<void> {
    if (!this.env.TOKEN_ENCRYPTION_KEY) {
      throw new HttpError(500, "TOKEN_ENCRYPTION_KEY is not configured");
    }

    const connection: EncryptedFitnessConnection = {
      connectedAt,
      credential: await encryptJson(credential, this.env.TOKEN_ENCRYPTION_KEY),
      externalAccountLabel: credential.externalAccountLabel,
      grantedScopes: [...credential.grantedScopes]
    };
    this.setState({
      ...this.state,
      fitness: {
        ...this.state.fitness,
        [credential.provider]: connection
      }
    });
  }

  private async disconnectFitnessProvider(
    provider: FitnessProvider,
    forceLocal = false
  ): Promise<FitnessConnectionSummary> {
    return this.withStateMutation(async () => {
      const connection = this.state.fitness?.[provider];
      if (!connection) {
        return this.fitnessConnectionSummary(provider);
      }
      if (forceLocal) {
        return this.removeFitnessConnectionUnlocked(provider);
      }
      if (!this.env.TOKEN_ENCRYPTION_KEY) {
        throw new HttpError(500, "TOKEN_ENCRYPTION_KEY is not configured");
      }

      try {
        const credential = await this.usableCredentialUnlocked(provider, connection);
        await revokeProviderCredential(credential, this.env);
      } catch (error) {
        // A token the provider already refuses has nothing left to revoke.
        if (!(error instanceof ReauthRequired) && !(error instanceof Unauthorized)) throw error;
      }

      return this.removeFitnessConnectionUnlocked(provider);
    });
  }

  private removeFitnessConnectionUnlocked(provider: FitnessProvider): FitnessConnectionSummary {
    const fitness = { ...this.state.fitness };
    delete fitness[provider];
    this.setState({ ...this.state, fitness });
    return this.fitnessConnectionSummary(provider);
  }

  /** The stored credential, renewed first when it is about to expire. */
  private async usableCredentialUnlocked(
    provider: FitnessProvider,
    connection: EncryptedFitnessConnection,
    forceRefresh = false
  ): Promise<ProviderCredential> {
    const credential = parseProviderCredential(await decryptJson(connection.credential, this.env.TOKEN_ENCRYPTION_KEY), provider);
    if (!forceRefresh && !credentialNeedsRefresh(credential)) return credential;
    try {
      const renewed = await refreshProviderCredential(credential, this.env);
      // Most providers accept a refresh token once, so the new one is stored before it is used.
      await this.storeFitnessConnectionUnlocked(renewed, connection.connectedAt);
      return renewed;
    } catch (error) {
      if (error instanceof ReauthRequired) {
        this.setState({ ...this.state, fitness: { ...this.state.fitness, [provider]: { ...connection, reauthRequired: true } } });
      }
      throw error;
    }
  }

  private credentialFor(provider: FitnessProvider, refused?: string): Promise<ProviderCredential> {
    return this.withStateMutation(async () => {
      const connection = this.state.fitness?.[provider];
      if (!connection) throw new HttpError(409, `${CLOUD_PROVIDERS[provider].name} is not connected`, { code: "not_connected" });
      if (connection.reauthRequired) throw new ReauthRequired(CLOUD_PROVIDERS[provider].name);
      const credential = await this.usableCredentialUnlocked(provider, connection);
      // Another request may have renewed the refused token already.
      return refused && credential.accessToken === refused ? this.usableCredentialUnlocked(provider, connection, true) : credential;
    });
  }

  /** Reads one provider for a date range and passes the result straight through. Nothing is stored here. */
  private async syncFitnessProvider(provider: FitnessProvider, range: SyncRange): Promise<WearableSyncResponse> {
    const module = PROVIDER_MODULES[provider];
    if (!module) throw new HttpError(409, `${CLOUD_PROVIDERS[provider].name} does not import data yet`);
    const now = Date.now();
    if (now - (this.lastSyncAt.get(provider) ?? 0) < MIN_SYNC_INTERVAL_MS) throw new HttpError(429, "This was synced a moment ago. Try again shortly.");
    this.lastSyncAt.set(provider, now);

    const run = (credential: ProviderCredential) =>
      module.sync({ ...range, accessToken: credential.accessToken, fetchImpl: (url, init) => fetch(url, init) });
    const credential = await this.credentialFor(provider);
    try {
      return { provider, ...(await run(credential)) };
    } catch (error) {
      if (!(error instanceof Unauthorized)) throw error;
    }
    try {
      return { provider, ...(await run(await this.credentialFor(provider, credential.accessToken))) };
    } catch (error) {
      if (!(error instanceof Unauthorized)) throw error;
      throw new ReauthRequired(CLOUD_PROVIDERS[provider].name);
    }
  }

  private async connectWithKey(provider: FitnessProvider, key: string): Promise<FitnessConnectionSummary> {
    const module = PROVIDER_MODULES[provider];
    if (!module?.connectWithKey) throw new HttpError(404, "This provider does not use a key");
    const unavailableReason = this.fitnessConnectionSummary(provider).unavailableReason;
    if (unavailableReason) throw new HttpError(503, `${CLOUD_PROVIDERS[provider].name} is not configured`, { provider, unavailableReason });
    const credential = await module.connectWithKey({ fetchImpl: (url, init) => fetch(url, init), key });
    return this.withStateMutation(async () => {
      await this.storeFitnessConnectionUnlocked(credential);
      return this.fitnessConnectionSummary(provider);
    });
  }

  private countDailyUse(name: string): void {
    const limit = DAILY_LIMITS[name];
    if (!limit) throw new HttpError(404, "Not found");
    const day = new Date().toISOString().slice(0, 10);
    this.sql`DELETE FROM daily_usage WHERE day < ${day}`;
    const [row] = this.sql<{ count: number }>`
      INSERT INTO daily_usage (day, name, count) VALUES (${day}, ${name}, 1)
      ON CONFLICT(day, name) DO UPDATE SET count = count + 1
      RETURNING count
    `;
    if (row.count > limit) throw new HttpError(429, "You have reached today's limit. Try again tomorrow.");
  }

  /** Disconnects every provider and removes everything stored for this account. */
  private async deleteAccountData(): Promise<{ notRevoked: string[] }> {
    const notRevoked: string[] = [];
    for (const provider of FITNESS_PROVIDERS) {
      if (!this.state.fitness?.[provider]) continue;
      try {
        await this.disconnectFitnessProvider(provider);
      } catch {
        // Deleting our copy matters more than the provider answering. The user is told which ones to revoke by hand.
        notRevoked.push(CLOUD_PROVIDERS[provider].name);
      }
    }
    return this.withStateMutation(async () => {
      this.sql`DELETE FROM coach_messages`;
      this.sql`DELETE FROM oauth_transactions`;
      this.sql`DELETE FROM oauth_pending_completions`;
      this.sql`DELETE FROM daily_usage`;
      this.setState({});
      return { notRevoked };
    });
  }

  private async listMessages(limit = 100): Promise<CoachMessageRow[]> {
    this.purgeExpiredMessages();
    const safeLimit = Math.max(1, Math.min(Math.round(limit), 200));
    const messages = this.sql<CoachMessageRow>`
      SELECT id, role, content, created_at
      FROM (
        SELECT id, role, content, created_at
        FROM coach_messages
        ORDER BY created_at DESC
        LIMIT ${safeLimit}
      )
      ORDER BY created_at ASC
    `;
    return Promise.all(
      messages.map(async (message) => ({
        ...message,
        content: await this.decryptMessageContent(message.content)
      }))
    );
  }

  private purgeExpiredMessages(): void {
    const cutoff = new Date(Date.now() - COACH_MESSAGE_RETENTION_MS).toISOString();
    this.sql`DELETE FROM coach_messages WHERE created_at < ${cutoff}`;
  }

  /** Deletes expired coach messages and books the next deletion while any remain. Called on start and by the scheduler. */
  async purgeCoachMessages(): Promise<void> {
    this.purgeExpiredMessages();
    const [oldest] = this.sql<{ created_at: string | null }>`SELECT MIN(created_at) AS created_at FROM coach_messages`;
    const createdAt = Date.parse(oldest?.created_at ?? "");
    if (!Number.isFinite(createdAt)) return;
    if (this.getSchedules().some((item) => item.callback === "purgeCoachMessages" && item.time * 1000 > Date.now())) return;
    await this.schedule(new Date(Math.max(createdAt + COACH_MESSAGE_RETENTION_MS, Date.now()) + 60_000), "purgeCoachMessages");
  }

  private messageEncryptionKey(): string {
    if (!this.env.TOKEN_ENCRYPTION_KEY) {
      throw new HttpError(500, "TOKEN_ENCRYPTION_KEY is not configured");
    }
    return this.env.TOKEN_ENCRYPTION_KEY;
  }

  private async decryptMessageContent(stored: string): Promise<string> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(stored);
    } catch {
      return stored;
    }

    if (
      !isRecord(parsed) ||
      parsed.version !== 1 ||
      typeof parsed.ciphertext !== "string" ||
      typeof parsed.iv !== "string"
    ) {
      return stored;
    }

    const decrypted = await decryptJson(parsed as EncryptedJson, this.messageEncryptionKey());
    if (!isRecord(decrypted) || typeof decrypted.content !== "string") {
      throw new HttpError(500, "Stored coach message is invalid");
    }
    return decrypted.content;
  }

  private async withStateMutation<T>(operation: () => Promise<T>): Promise<T> {
    const previous = this.stateMutationTail;
    let release: () => void = () => {};
    this.stateMutationTail = new Promise<void>((resolve) => {
      release = resolve;
    });

    await previous;
    try {
      return await operation();
    } finally {
      release();
    }
  }


}

export default {
  async fetch(request: Request, env: AppEnv): Promise<Response> {
    if (request.method === "OPTIONS") {
      return handleOptions(request, env);
    }

    try {
      const url = new URL(request.url);

      if (isWebSocketUpgrade(request)) {
        throw new HttpError(404, "Not found");
      }

      if (request.method === "GET" && url.pathname === "/health") {
        return jsonResponse({ ok: true }, request, env);
      }

      const routed = await routeAgentRequest(request, env);
      if (routed) {
        return withCors(routed, request, env);
      }

      throw new HttpError(404, "Not found");
    } catch (error) {
      return errorResponse(error, request, env);
    }
  }
};

function agentSubpath(pathname: string): string {
  const match = pathname.match(/^\/agents\/fitty-health-agent\/[^/]+(\/.*)?$/);
  return match?.[1] ?? pathname;
}



function parseSyncRange(value: unknown): SyncRange {
  const input = asRecord(value);
  const [start, end] = [input.start, input.end].map((item) => new Date(typeof item === "string" ? item : Number.NaN));
  const days = (end.getTime() - start.getTime()) / 86_400_000;
  if (!(days > 0 && days <= MAX_SYNC_DAYS + 1)) throw new HttpError(400, `Ask for at most ${MAX_SYNC_DAYS} days`);
  return { start, end, lastDay: parseLastDay(input.lastDay, end) };
}

function parseProviderKey(value: unknown): string {
  const { key } = asRecord(value);
  if (typeof key !== "string" || !/^[\x21-\x7e]{16,4096}$/.test(key.trim())) throw new HttpError(400, "That does not look like a key", { code: "invalid_key" });
  return key.trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
