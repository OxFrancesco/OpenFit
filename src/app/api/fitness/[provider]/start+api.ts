import { fitnessProviderRoute, handleFitnessApiOptions, handleFitnessOAuthStart } from '@/lib/fitness-connections-server';

export const POST = fitnessProviderRoute(handleFitnessOAuthStart);
export const OPTIONS = handleFitnessApiOptions;
