import { fitnessProviderRoute, handleFitnessOAuthCallback } from '@/lib/fitness-connections-server';

export const GET = fitnessProviderRoute(handleFitnessOAuthCallback);
