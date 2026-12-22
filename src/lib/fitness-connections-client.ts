import { fetchApiJson } from '@/lib/api-base';
import type {
  ConnectableFitnessProviderId,
  FitnessConnectionSummary,
  FitnessConnectionsResponse,
  FitnessOAuthStartResponse,
} from '@/lib/fitness-connections-contract';
import { clerkAuthHeaders } from '@/lib/clerk-session';
import { calendarDate, type WearableSyncResponse } from '../../shared/wearables';

export async function fetchFitnessConnections() {
  return fetchApiJson<FitnessConnectionsResponse>('/api/fitness/connections', {
    headers: await fitnessConnectionAuthHeaders(false),
  });
}

export async function startFitnessConnection(
  provider: ConnectableFitnessProviderId,
  returnUri: string,
  linkChallenge: string
) {
  return fetchApiJson<FitnessOAuthStartResponse>(`/api/fitness/${provider}/start`, {
    method: 'POST',
    headers: await fitnessConnectionAuthHeaders(),
    body: JSON.stringify({ linkChallenge, returnUri }),
  });
}

export async function finalizeFitnessConnection(
  provider: ConnectableFitnessProviderId,
  completionId: string,
  linkVerifier: string
) {
  return fetchApiJson<FitnessConnectionSummary>(`/api/fitness/${provider}/finalize`, {
    method: 'POST',
    headers: await fitnessConnectionAuthHeaders(),
    body: JSON.stringify({ completionId, linkVerifier }),
  });
}

export async function disconnectFitnessConnection(
  provider: ConnectableFitnessProviderId,
  forceLocal = false
) {
  const query = forceLocal ? '?forceLocal=true' : '';
  return fetchApiJson<FitnessConnectionSummary>(`/api/fitness/${provider}${query}`, {
    method: 'DELETE',
    headers: await fitnessConnectionAuthHeaders(false),
  });
}

async function fitnessConnectionAuthHeaders(json = true) {
  return clerkAuthHeaders(json);
}

export async function syncFitnessProvider(provider: ConnectableFitnessProviderId, start: Date, end: Date) {
  return fetchApiJson<WearableSyncResponse>(`/api/fitness/${provider}/sync`, {
    method: 'POST',
    headers: await fitnessConnectionAuthHeaders(),
    body: JSON.stringify({ start: start.toISOString(), end: end.toISOString(), lastDay: calendarDate(end) }),
  });
}

export async function connectFitnessProviderWithKey(provider: ConnectableFitnessProviderId, key: string) {
  return fetchApiJson<FitnessConnectionSummary>(`/api/fitness/${provider}/key`, {
    method: 'POST',
    headers: await fitnessConnectionAuthHeaders(),
    body: JSON.stringify({ key }),
  });
}
