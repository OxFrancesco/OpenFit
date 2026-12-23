import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import { getCachedWorkouts, loadCachedWorkouts } from '@/lib/health-cache';
import type { ExerciseSummary } from '@/lib/health-data';
import { fetchHealthSnapshot, fetchWorkoutDetails, hasHealthData } from '@/lib/health-source';
import { autoSync } from '@/lib/wearable-sync';

const NONE: ExerciseSummary[] = [];
/** The days people open first. Details of finished workouts are kept, so this costs requests only once. */
const READ_AHEAD_WORKOUTS = 8;

/**
 * Workouts from the phone's health store, connected accounts, imported files and
 * Bluetooth sessions for the last `days`, without duplicates. Names, times and
 * sources only: `useWorkoutDetails` adds the rest for the ones on screen.
 */
export function useDeviceWorkouts(days: number) {
  const [workouts, setWorkouts] = useState(() => getCachedWorkouts(days) ?? NONE);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (force = false) => {
      try {
        const next = await loadCachedWorkouts(
          days,
          async () => ((await hasHealthData()) ? (await fetchHealthSnapshot({ days, metricIds: [], workouts: 'list', sleep: false })).exercises : NONE),
          force
        );
        setWorkouts(next);
        setError(null);
        void fetchWorkoutDetails(next.slice(0, READ_AHEAD_WORKOUTS)).catch(() => undefined);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    },
    [days]
  );

  useFocusEffect(
    useCallback(() => {
      void load();
      void autoSync().then((changed) => {
        if (changed) void load();
      });
    }, [load])
  );
  return { workouts, error, refresh: load };
}

/** The same workouts with calories, distance, heart rate and climb as soon as they are known. */
export function useWorkoutDetails(workouts: ExerciseSummary[]) {
  const key = workouts.map((item) => item.id).join('\n');
  const [detailed, setDetailed] = useState<{ key: string; workouts: ExerciseSummary[] }>({ key: '', workouts: NONE });
  useEffect(() => {
    if (!workouts.length) return;
    let active = true;
    fetchWorkoutDetails(workouts)
      .then((next) => {
        if (active) setDetailed({ key, workouts: next });
      })
      // The workout itself is already on screen; missing numbers are not worth an error.
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [key, workouts]);
  return detailed.key === key ? detailed.workouts : workouts;
}
