import { useAuth } from '@clerk/expo';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { registerWidgetRefresh } from '@/lib/background-refresh';
import { loadDashboardPrefs, saveDashboardPrefs } from '@/lib/dashboard-prefs';
import { defaultPrefs, type DashboardPrefs } from '@/lib/dashboard-prefs-core';
import { bindSnapshotAccount, clearSnapshotCache, getCachedSnapshot, loadCachedSnapshot } from '@/lib/health-cache';
import type { HealthSnapshot } from '@/lib/health-data';
import { connectDeviceHealth, fetchHealthSnapshot, isHealthEnabled } from '@/lib/health-source';
import { SLEEP_CARD_ID } from '@/lib/metric-catalog';
import { hasWearableRecords } from '@/lib/wearable-store';
import { autoSync, bindWearableAccount } from '@/lib/wearable-sync';
import { buildWidgetData, emptyWidgetData, getWidgetMetricIds } from '@/lib/widget-data';
import { syncWidgets } from '@/lib/widget-sync';

const errorText = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));
const widgetIds = (prefs: DashboardPrefs) => getWidgetMetricIds(prefs, { includeConfigurable: Platform.OS === 'ios' });

/** One read per period, shared by everything that asks for it within two minutes. */
function readHealth(days: number, prefs: DashboardPrefs, force: boolean) {
  const ids = [...new Set([...prefs.rings, ...prefs.cards, ...widgetIds(prefs)])].filter((id) => id !== SLEEP_CARD_ID);
  return loadCachedSnapshot(days, ids, () => fetchHealthSnapshot({ days, metricIds: ids, workouts: 'none' }), force);
}

type Sources = { userId: string | null; phone: boolean; wearables: boolean };

/** What the Health tab shows: the user's layout, whether anything is connected, and the numbers for a period. */
export function useDashboardHealth(days: number) {
  const { isLoaded, userId: signedInUser } = useAuth();
  const userId = signedInUser ?? null;
  const [prefs, setPrefs] = useState<DashboardPrefs>(defaultPrefs);
  /** Null until this account's connections are known. */
  const [found, setFound] = useState<Sources | null>(null);
  const [shown, setShown] = useState<{ key: string; snapshot: HealthSnapshot } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const request = useRef(0);

  const sources = found && found.userId === userId ? found : null;
  const ready = Boolean(userId && sources && (sources.phone || sources.wearables));

  const read = useCallback(
    async (layout: DashboardPrefs, force = false) => {
      const id = ++request.current;
      const key = `${userId}:${days}`;
      const cached = getCachedSnapshot(days);
      if (cached) setShown({ key, snapshot: cached.snapshot });
      try {
        const snapshot = await readHealth(days, layout, force);
        if (id !== request.current) return;
        setShown({ key, snapshot });
        setError(null);
        // Widgets always show today, whatever period is on screen.
        const today = days === 1 ? snapshot : await readHealth(1, layout, force);
        if (id === request.current) await syncWidgets(buildWidgetData(layout, today.metrics));
      } catch (cause) {
        if (id === request.current) setError(errorText(cause));
      }
    },
    [days, userId]
  );

  const check = useCallback(
    async (force = false) => {
      if (!isLoaded) return;
      bindSnapshotAccount(userId);
      try {
        if (userId) await bindWearableAccount(userId);
        const look = async () => {
          const [layout, phone, wearables] = await Promise.all([loadDashboardPrefs(), isHealthEnabled(), hasWearableRecords()]);
          return { layout, sources: { userId, phone, wearables } };
        };
        const { layout, sources: next } = await look();
        setPrefs(layout);
        setFound(next);
        if (next.phone) void registerWidgetRefresh().catch(() => undefined);
        else if (!next.wearables) void syncWidgets(emptyWidgetData(layout)).catch(() => undefined);
        if (!userId) return;
        if (next.phone || next.wearables) await read(layout, force);
        // Connected accounts answer over the network, so the phone's own data never waits for them.
        if (!(await autoSync())) return;
        const after = await look();
        setFound(after.sources);
        await read(after.layout);
      } catch (cause) {
        setFound((current) => current ?? { userId, phone: false, wearables: false });
        setError(errorText(cause));
      }
    },
    [isLoaded, read, userId]
  );

  useFocusEffect(
    useCallback(() => {
      void Promise.resolve().then(() => check());
      const subscription = AppState.addEventListener('change', (state) => {
        if (state === 'active') void check();
      });
      return () => {
        subscription.remove();
        request.current += 1;
      };
    }, [check])
  );

  // Another account must not be greeted with the previous one's numbers.
  useEffect(() => () => { request.current += 1; }, [userId]);

  const connectPhone = useCallback(async () => {
    setConnecting(true);
    setError(null);
    try {
      await connectDeviceHealth();
      clearSnapshotCache();
      await check(true);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setConnecting(false);
    }
  }, [check]);

  const savePrefs = useCallback(
    (next: DashboardPrefs) => {
      setPrefs(next);
      void saveDashboardPrefs(next).catch(() => undefined);
      if (ready) void read(next);
    },
    [read, ready]
  );

  return {
    userId,
    /** False while the stored sign-in or its connections are still loading. */
    settled: isLoaded && sources !== null,
    signInLoaded: isLoaded,
    ready,
    phoneConnected: Boolean(sources?.phone),
    prefs,
    savePrefs,
    snapshot: shown?.key === `${userId}:${days}` ? shown.snapshot : null,
    error,
    connecting,
    connectPhone,
    refresh: () => check(true),
  };
}
