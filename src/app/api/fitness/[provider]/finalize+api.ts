import { fitnessProviderRoute, handleFitnessApiOptions, handleFitnessOAuthFinalize } from '@/lib/fitness-connections-server';

export const POST = fitnessProviderRoute(handleFitnessOAuthFinalize);
export const OPTIONS = handleFitnessApiOptions;
