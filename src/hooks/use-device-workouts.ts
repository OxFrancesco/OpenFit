import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import type { ExerciseSummary } from '@/lib/health-data';
import { getCachedSnapshot, isSnapshotFresh } from '@/lib/health-cache';
import { autoSync } from '@/lib/wearable-sync';
import { fetchHealthSnapshot, hasHealthData } from '@/lib/health-source';

export type DeviceWorkoutsState =
  | { kind: 'unavailable' }
  | { kind: 'loading'; workouts: ExerciseSummary[] }
  | { kind: 'loaded'; workouts: ExerciseSummary[] }
  | { kind: 'error'; message: string; workouts: ExerciseSummary[] };

/**
 * Workouts from the phone's health store, connected accounts, imported files
 * and Bluetooth sessions for the last `days`, without duplicates. A fresh dashboard snapshot for the same range
 * answers instantly; otherwise this reads sessions only, without touching
 * the dashboard's cache.
 */
export function useDeviceWorkouts(days = 7) {
  const [state, setState] = useState<DeviceWorkoutsState>({ kind: 'unavailable' });

  const [version, setVersion] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        if (!(await hasHealthData())) {
          if (active) setState({ kind: 'unavailable' });
          return;
        }
        if (active) setState((current) => ({ kind: 'loading', workouts: 'workouts' in current ? current.workouts : [] }));
        try {
          const cached = getCachedSnapshot(days);
          const snapshot =
            cached && isSnapshotFresh(cached) ? cached.snapshot : await fetchHealthSnapshot({ days, metricIds: [] });
          if (active) setState({ kind: 'loaded', workouts: snapshot.exercises });
        } catch (cause) {
          if (active)
            setState((current) => ({
              kind: 'error',
              message: cause instanceof Error ? cause.message : String(cause),
              workouts: 'workouts' in current ? current.workouts : [],
            }));
        }
      })();
      return () => {
        active = false;
      };
      // `version` is only here to read again on request.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [days, version])
  );

  const refresh = useCallback(() => setVersion((value) => value + 1), []);
  useEffect(() => {
    void autoSync().then((changed) => {
      if (changed) refresh();
    });
  }, [refresh]);
  return { state, refresh };
}
