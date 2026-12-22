export class AccountError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const CLERK_API = 'https://api.clerk.com/v1';
/** Clerk private metadata key that pins an account to its server storage. Users cannot read or change it. */
const STORAGE_ID_KEY = 'openfitStorageId';

type StorageIdentity = { storageId: string; pinned: boolean };

export function resolveStorageIdentity(user: unknown, userId: string): StorageIdentity {
  if (!user || typeof user !== 'object' || !('id' in user) || user.id !== userId) {
    throw new AccountError(502, 'Could not verify your account.');
  }
  const metadata = 'private_metadata' in user && user.private_metadata && typeof user.private_metadata === 'object' ? user.private_metadata as Record<string, unknown> : {};
  const pinned = metadata[STORAGE_ID_KEY];
  if (typeof pinned === 'string' && pinned) return { storageId: pinned, pinned: true };
  // Preserve existing conversations and fitness connections indexed by the linked Google identity.
  // This is an identifier from Clerk, not a Google token or a requirement for Google sign-in.
  const accounts = 'external_accounts' in user && Array.isArray(user.external_accounts) ? user.external_accounts : [];
  const google = accounts.filter(a => a && a.provider === 'oauth_google' && typeof a.provider_user_id === 'string');
  if (google.length > 1) throw new AccountError(409, 'Multiple Google identities are linked. Contact support to select the existing data account.');
  return { storageId: google[0]?.provider_user_id ?? userId, pinned: false };
}

export const accountStorageId = (user: unknown, userId: string) => resolveStorageIdentity(user, userId).storageId;

function clerk(secret: string, path: string, init?: RequestInit) {
  return fetch(`${CLERK_API}${path}`, { ...init, headers: { Authorization: `Bearer ${secret}`, ...(init?.body ? { 'Content-Type': 'application/json' } : null) } });
}

export async function storageIdForAccount(secret: string | undefined, userId: string) {
  if (!secret) throw new AccountError(503, 'Account access is not configured.');
  const path = `/users/${encodeURIComponent(userId)}`;
  const response = await clerk(secret, path);
  if (!response.ok) throw new AccountError(503, 'Could not load your account. Please try again.');
  const { storageId, pinned } = resolveStorageIdentity(await response.json(), userId);
  if (!pinned) {
    // Linking or unlinking Google later would otherwise change the id and strand the account's connections.
    await clerk(secret, `${path}/metadata`, { method: 'PATCH', body: JSON.stringify({ private_metadata: { [STORAGE_ID_KEY]: storageId } }) }).catch(() => undefined);
  }
  return storageId;
}

export async function deleteAccount(secret: string | undefined, userId: string) {
  if (!secret) throw new AccountError(503, 'Account access is not configured.');
  const response = await clerk(secret, `/users/${encodeURIComponent(userId)}`, { method: 'DELETE' });
  if (!response.ok && response.status !== 404) throw new AccountError(503, 'Your data was removed, but the sign-in account could not be deleted. Please try again.');
}
