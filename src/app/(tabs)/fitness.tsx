import { Redirect, router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { useCallback } from 'react';

import { TrainScreen } from '@/components/fitness/train-screen';
import { toFitnessOAuthRouteParams, type FitnessOAuthRouteParams } from '@/lib/fitness-oauth-return';
import { workoutSectionPath } from '@/lib/workout-links';

export default function TrainRoute() {
  const params = useLocalSearchParams<FitnessOAuthRouteParams & { section?: string; date?: string }>();
  const moved = workoutSectionPath(params.section, params.date);

  // Links from before Train, History, Plans and Exercises were separate screens.
  useFocusEffect(
    useCallback(() => {
      if (!moved) return;
      router.setParams({ section: undefined, date: undefined });
      router.navigate(moved as Href);
    }, [moved])
  );

  // Older OAuth returns and links pointed at /fitness?provider=…
  if (params.provider) {
    return <Redirect href={{ pathname: '/connections', params: toFitnessOAuthRouteParams(params) } as unknown as Href} />;
  }
  return <TrainScreen />;
}
