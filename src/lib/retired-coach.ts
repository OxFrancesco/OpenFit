/** The coach left the app, so its paid AI endpoints answer 410 instead of staying open to anyone with an account. */
export const retiredCoach = async () =>
  Response.json({ error: 'The coach has been retired. Update OpenFit to continue.' }, { status: 410, headers: { 'Cache-Control': 'no-store' } });
