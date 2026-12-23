import { getClerkInstance } from '@clerk/expo';
import { tokenCache } from '@clerk/expo/token-cache';

const instance = () =>
  getClerkInstance({
    publishableKey: process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY,
    tokenCache,
  });

/** The signed-in user without waiting for the network. Undefined while the sign-in service is still starting. */
export function knownUserId() {
  const clerk = instance();
  return clerk?.loaded ? clerk.session?.user.id ?? null : undefined;
}

export async function clerkSession() {
  const clerk = instance();
  if (!clerk) return null;
  if (!clerk.loaded) await clerk.load();
  return clerk.session;
}

export async function clerkAuthHeaders(json = true) {
  const session = await clerkSession();
  const token = await session?.getToken();
  if (!token) throw new Error('Sign in to OpenFit first.');
  return {
    Authorization: `Bearer ${token}`,
    ...(json ? { 'Content-Type': 'application/json' } : {}),
  };
}
