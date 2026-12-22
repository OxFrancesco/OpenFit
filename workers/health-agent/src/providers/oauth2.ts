import type { CloudProviderId } from "../../../../shared/wearable-providers";
import { CLOUD_PROVIDERS } from "../../../../shared/wearable-providers";
import { HttpError } from "../http";
import { asId, asRecord, basic, providerFetch, ReauthRequired, type Json } from "./http";
import type { Fetch, ProviderCredential, ProviderEnv, ProviderModule, TokenUpdate } from "./types";

type Options = {
  id: CloudProviderId;
  clientId: keyof ProviderEnv;
  clientSecret: keyof ProviderEnv;
  tokenUrl: string;
  scopes: readonly string[];
  scopeSeparator?: " " | ",";
  /** Where the token request carries the client credentials. */
  clientAuth?: "body" | "basic";
  extraTokenParams?: Record<string, string>;
  extraRefreshParams?: Record<string, string>;
  /** Finds the token fields when the provider wraps them. */
  unwrap?: (payload: Json) => Json;
  /** False when the provider issues no refresh token. */
  refreshable?: boolean;
  /** Statuses that mean the refresh token itself is dead. Defaults to 400 and 401. */
  refusedRefresh?: readonly number[];
  /** The same, for a provider that reports errors in the body of an HTTP 200 response. */
  refusedRefreshBody?: readonly number[];
  /** Reads who connected, and does any first-time registration the provider asks for. */
  identify(token: Json, accessToken: string, fetchImpl: Fetch): Promise<{ id: string; label?: string }>;
};

export function setting(env: ProviderEnv, name: keyof ProviderEnv): string {
  const value = env[name]?.trim();
  if (!value) throw new HttpError(503, `${name} is not configured`);
  return value;
}

/** The connect and refresh half of a provider that follows ordinary OAuth 2.0. */
export function oauth2(options: Options): Pick<ProviderModule, "id" | "requiredEnv" | "oauth" | "refresh"> {
  const { name, authorizationUrl } = CLOUD_PROVIDERS[options.id];
  const refreshable = options.refreshable !== false;
  const refusals = options.refusedRefresh ?? [400, 401];

  async function requestToken(params: Record<string, string>, env: ProviderEnv, fetchImpl: Fetch, action: "connect" | "refresh"): Promise<Json> {
    const clientId = setting(env, options.clientId);
    const clientSecret = setting(env, options.clientSecret);
    const useBasic = options.clientAuth === "basic";
    try {
      const response = await providerFetch(fetchImpl, name, options.tokenUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", ...(useBasic ? basic(clientId, clientSecret) : null) },
        body: new URLSearchParams({
          ...options.extraTokenParams,
          ...params,
          ...(useBasic ? null : { client_id: clientId, client_secret: clientSecret })
        }).toString()
      });
      return (options.unwrap ?? asRecord)(asRecord(await response.json().catch(() => null)));
    } catch (error) {
      const { upstreamStatus, bodyStatus } = error instanceof HttpError ? asRecord(error.details) : { upstreamStatus: 401 };
      const refused = refusals.includes(Number(upstreamStatus)) || options.refusedRefreshBody?.includes(Number(bodyStatus));
      // A refused refresh means the grant is gone. Anything else may be temporary, so the stored token is kept.
      if (action === "refresh" && refused) throw new ReauthRequired(name);
      throw error instanceof HttpError ? error : new HttpError(502, `${name} did not accept the connection`);
    }
  }

  function parseToken(token: Json, previousRefreshToken = ""): TokenUpdate {
    const accessToken = asId(token.access_token);
    const refreshToken = asId(token.refresh_token) ?? previousRefreshToken;
    if (!accessToken || (refreshable && !refreshToken)) throw new HttpError(502, `${name} returned an invalid token response`);
    const lifetime = Number(token.expires_in);
    const scope = typeof token.scope === "string" ? token.scope.split(/[\s,]+/).filter(Boolean) : [];
    return {
      accessToken,
      refreshToken: refreshable ? refreshToken : "",
      expiresAt: Number.isFinite(lifetime) && lifetime > 0 ? Date.now() + lifetime * 1000 : undefined,
      grantedScopes: scope.length ? [...new Set(scope)].sort() : undefined
    };
  }

  return {
    id: options.id,
    requiredEnv: [options.clientId, options.clientSecret],
    oauth: {
      authorizationUrl({ env, redirectUri, state }) {
        if (!authorizationUrl) throw new HttpError(503, `${name} is not configured`);
        const url = new URL(authorizationUrl);
        url.search = new URLSearchParams({
          response_type: "code",
          client_id: setting(env, options.clientId),
          redirect_uri: redirectUri,
          scope: options.scopes.join(options.scopeSeparator ?? " "),
          state
        }).toString();
        return url.toString();
      },
      async exchange({ code, env, fetchImpl, redirectUri }): Promise<ProviderCredential> {
        const raw = await requestToken({ grant_type: "authorization_code", code, redirect_uri: redirectUri }, env, fetchImpl, "connect");
        const token = parseToken(raw);
        const account = await options.identify(raw, token.accessToken, fetchImpl);
        return {
          ...token,
          externalAccountId: account.id,
          externalAccountLabel: account.label?.slice(0, 120),
          grantedScopes: token.grantedScopes ?? [...options.scopes],
          provider: options.id,
          version: 1
        };
      }
    },
    ...(refreshable
      ? {
          async refresh(credential: ProviderCredential, env: ProviderEnv, fetchImpl: Fetch) {
            const raw = await requestToken(
              { grant_type: "refresh_token", refresh_token: credential.refreshToken, ...options.extraRefreshParams },
              env,
              fetchImpl,
              "refresh"
            );
            return parseToken(raw, credential.refreshToken);
          }
        }
      : null)
  };
}
