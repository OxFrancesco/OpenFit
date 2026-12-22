import { fitnessProviderRoute, handleFitnessApiOptions, handleFitnessSync } from '@/lib/fitness-connections-server';

export const POST = fitnessProviderRoute(handleFitnessSync);
export const OPTIONS = handleFitnessApiOptions;
