import { fitnessProviderRoute, handleFitnessApiOptions, handleFitnessDisconnect } from '@/lib/fitness-connections-server';

export const DELETE = fitnessProviderRoute(handleFitnessDisconnect);
export const OPTIONS = handleFitnessApiOptions;
