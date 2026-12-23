import { normalizeFitnessOAuthRedirectPath } from '@/lib/fitness-oauth-return';
import { redirectWorkoutLink } from '@/lib/workout-links';

export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    return normalizeFitnessOAuthRedirectPath(path) ?? redirectWorkoutLink(path) ?? path;
  } catch {
    return '/';
  }
}
