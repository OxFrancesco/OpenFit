import { fitnessProviderRoute, handleFitnessApiOptions, handleFitnessKeyConnect } from '@/lib/fitness-connections-server';

export const POST = fitnessProviderRoute(handleFitnessKeyConnect);
export const OPTIONS = handleFitnessApiOptions;
