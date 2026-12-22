import { requireClerkUser } from '@/lib/clerk-server';
import { CoachApiError, coachErrorResponse, healthAgentFetch } from '@/lib/coach-server';
import { deleteAccount, storageIdForAccount } from '../../../../shared/account-identity';

/** Disconnects providers, erases the server data, then deletes the sign-in account. */
export async function DELETE(request: Request) {
  try {
    const userId = await requireClerkUser(request);
    const subject = await storageIdForAccount(process.env.CLERK_SECRET_KEY, userId);
    const response = await healthAgentFetch(subject, '/account', { method: 'DELETE' });
    // Stop before removing the sign-in: without it nobody could ask for the remaining data to be erased.
    if (!response.ok) throw new CoachApiError(502, 'Your data could not be deleted. Nothing was changed. Please try again.');
    const result = (await response.json()) as { notRevoked?: unknown };
    await deleteAccount(process.env.CLERK_SECRET_KEY, userId);
    return Response.json(
      { notRevoked: Array.isArray(result.notRevoked) ? result.notRevoked : [] },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    return coachErrorResponse(error);
  }
}
