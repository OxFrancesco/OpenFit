import type { CloudProviderId } from "../../../../shared/wearable-providers";
import type { WearableRecord } from "../../../../shared/wearables";

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

type ClientName = "OURA" | "WHOOP" | "WITHINGS" | "POLAR" | "WAHOO";
export type ProviderEnv = { [Key in `${ClientName}_CLIENT_ID` | `${ClientName}_CLIENT_SECRET`]?: string } & {
  GARMIN_PERSONAL_API_ENABLED?: string;
};

export type ProviderCredential = {
  accessToken: string;
  expiresAt?: number;
  externalAccountId: string;
  externalAccountLabel?: string;
  grantedScopes: string[];
  provider: CloudProviderId;
  /** Empty for providers that issue no refresh token. A personal API key is stored here, because it renews access the same way. */
  refreshToken: string;
  tokenType?: string;
  version: 1;
};

export type TokenUpdate = Pick<ProviderCredential, "accessToken" | "expiresAt" | "refreshToken"> & { grantedScopes?: string[]; tokenType?: string };

/** `lastDay` is the user's own calendar date at `end`, which can differ from the UTC date. */
export type SyncRange = { start: Date; end: Date; lastDay: string };

export type SyncContext = SyncRange & {
  accessToken: string;
  fetchImpl: Fetch;
};

export type SyncResult = { records: WearableRecord[]; warnings: string[]; retry?: boolean };

/**
 * Everything OpenFit needs from a brand. `oauth2.ts` supplies the connection
 * half for ordinary OAuth providers; `sync` turns the brand's responses into
 * the shared records.
 */
export type ProviderModule = {
  id: CloudProviderId;
  /** Server settings that must be present before users can connect. */
  requiredEnv: readonly (keyof ProviderEnv)[];
  oauth?: {
    authorizationUrl(input: { env: ProviderEnv; redirectUri: string; state: string }): string;
    exchange(input: { code: string; env: ProviderEnv; fetchImpl: Fetch; redirectUri: string }): Promise<ProviderCredential>;
  };
  /** For providers where the user supplies a key instead of signing in. */
  connectWithKey?(input: { fetchImpl: Fetch; key: string }): Promise<ProviderCredential>;
  /** Absent when access cannot be renewed and the user has to reconnect. */
  refresh?(credential: ProviderCredential, env: ProviderEnv, fetchImpl: Fetch): Promise<TokenUpdate>;
  revoke(credential: ProviderCredential, env: ProviderEnv, fetchImpl: Fetch): Promise<void>;
  sync(context: SyncContext): Promise<SyncResult>;
};
