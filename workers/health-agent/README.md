# OpenFit health agent

This Cloudflare worker connects wearable accounts. Each OpenFit account has its own Durable Object, which holds encrypted provider credentials and turns provider answers into the shared records in `shared/wearables.ts`. Health records pass through and are not stored. Expo server routes verify the Clerk session and call the worker with a server-only bearer token.

## Set up

Secrets, with `bunx wrangler secret put <NAME>`:

- `TOKEN_ENCRYPTION_KEY` encrypts stored credentials. Changing it makes every connection unreadable.
- `HEALTH_AGENT_CLERK_API_TOKEN` must equal the value on the app server.
- `OURA_CLIENT_SECRET`, `WHOOP_CLIENT_SECRET`, `WITHINGS_CLIENT_SECRET`, `POLAR_CLIENT_SECRET`, `WAHOO_CLIENT_SECRET` for the providers you use.

Client ids and flags are `vars` in `wrangler.jsonc`. A provider without both id and secret is reported as not configured. The Cloudflare account is pinned there; change it for your own deployment.

```sh
bun install
bun run check        # types
bun run test         # provider modules, with sample answers
bun run test:agent   # the whole worker in the local Cloudflare runtime
bun run deploy
```

Deploy the worker before the app server.

## Endpoints

All are under `/agents/fitty-health-agent/{accountStorageId}` and need the bearer token.

- `GET /status` reports that the account storage works.
- `POST /fitness/sync/{provider}` with `{ start, end, lastDay }` returns `{ provider, records, warnings, retry }` for at most 32 days. `lastDay` is the user's own date at `end`. `warnings` names data that is missing, and `retry` says whether that looks temporary.
- `POST /fitness/key/{provider}` with `{ key }` stores a personal key after checking it.
- `POST /usage/{name}` counts a daily allowance.
- `DELETE /account` ends provider access, erases everything stored for the account and returns `{ notRevoked }`.
- `POST /ask` and the former Google endpoints return 410. Old coach messages are deleted after 90 days, when the account's storage next wakes.

Strava stays off unless both Strava flags are true. Garmin Connect needs partner approval and confirmed endpoints.

Fitness OAuth request and response shapes:

```text
GET /fitness/connections
  -> { "connections": [{ "provider", "state", "connectedAt"?, "externalAccountLabel"?, "grantedScopes", "unavailableReason"? }] }

POST /fitness/oauth/{provider}/start
  <- { "state": "...", "redirectUri": "https://..." }
  -> { "authorizationUrl": "https://..." }

POST /fitness/oauth/{provider}/complete
  <- { "state": "...", "code"?: "...", "error"?: "...", "scope"?: "...", "linkChallenge": "<base64url SHA-256>" }
  -> { "provider", "state": "pending", "completionId": "..." }

POST /fitness/oauth/{provider}/finalize
  <- { "completionId": "...", "linkVerifier": "<client-held verifier>" }
  -> { "provider", "state": "connected", "connectedAt", "externalAccountLabel"?, "grantedScopes" }

DELETE /fitness/connections/{provider}
  -> the resulting sanitized connection summary

DELETE /fitness/connections/{provider}?forceLocal=true
  -> erases only the encrypted local credential after the user has revoked OpenFit at the provider
```

The caller may forward Strava's callback `scope` parameter to `/complete`, but `/complete` only creates an encrypted pending record. The authenticated app must prove the client-held verifier at `/finalize` before the worker exchanges the provider code and stores credentials. The token response remains authoritative and Strava requires only the minimal `read` scope. Oura, WHOOP, Withings, Polar and Wahoo use the same flow through `src/providers`. Garmin uses server-generated S256 PKCE and partner-confirmed endpoints, then resolves the immutable Garmin user ID and granted permissions before saving the connection. Normal disconnect revokes the provider registration before local deletion. Forced local deletion is an authenticated fallback for a user who already revoked OpenFit directly at the provider.
