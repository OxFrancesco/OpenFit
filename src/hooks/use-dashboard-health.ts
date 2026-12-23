import { useAuth } from '@clerk/expo';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { registerWidgetRefresh } from '@/lib/background-refresh';
import { loadDashboardPrefs, readDashboardPrefs, saveDashboardPrefs } from '@/lib/dashboard-prefs';
import type { DashboardPrefs } from '@/lib/dashboard-prefs-core';
import { bindSnapshotAccount, cachedAccount, clearSnapshotCache, getCachedSnapshot, loadCachedSnapshot, type OnPartial } from '@/lib/health-cache';
import type { HealthSnapshot } from '@/lib/health-data';
import { connectDeviceHealth, fetchHealthSnapshot, isHealthEnabled, rememberedHealthOwner } from '@/lib/health-source';
import { SLEEP_CARD_ID } from '@/lib/metric-catalog';
import { hasWearableRecords } from '@/lib/wearable-store';
import { autoSync, bindWearableAccount } from '@/lib/wearable-sync';
import { buildWidgetData, emptyWidgetData, getWidgetMetricIds } from '@/lib/widget-data';
import { syncWidgets } from '@/lib/widget-sync';

const errorText = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));
const widgetIds = (prefs: DashboardPrefs) => getWidgetMetricIds(prefs, { includeConfigurable: Platform.OS === 'ios' });

/** One read per period, shared by everything that asks for it within two minutes. */
function readHealth(days: number, prefs: DashboardPrefs, force: boolean, onPartial?: OnPartial) {
  const ids = [...new Set([...prefs.rings, ...prefs.cards, ...widgetIds(prefs)])].filter((id) => id !== SLEEP_CARD_ID);
  return loadCachedSnapshot(days, ids, (emit) => fetchHealthSnapshot({ days, metricIds: ids, workouts: 'none' }, emit), force, onPartial);
}

/** Every shorter period can be shown from this one while it is being read. */
const LONGEST_READ_AHEAD = 30;
const READ_AHEAD_DELAY_MS = 1_500;
const READ_AHEAD_AFTER_MS = 30 * 60 * 1000;
let lastReadAhead = 0;

type Sources = { userId: string | null; phone: boolean; wearables: boolean };

type Shown = { key: string; snapshot: HealthSnapshot; partial: boolean; sleepKnown?: boolean };
const EMPTY: HealthSnapshot = { metrics: [], exercises: [], sleepSessions: [], rangeLabel: '', raw: { rollups: {}, exercises: {}, sleep: {} } };

/** What the Health tab shows: the user's layout, whether anything is connected, and the numbers for a period. */
export function useDashboardHealth(days: number) {
  const { isLoaded, userId: signedInUser } = useAuth();
  // Until sign-in has answered, this phone's data is shown for the account that last used it here.
  const [remembered] = useState(() => cachedAccount() ?? rememberedHealthOwner());
  const userId = isLoaded ? signedInUser ?? null : remembered;
  const [prefs, setPrefs] = useState<DashboardPrefs>(readDashboardPrefs);
  /** Null until this account's connections are known. */
  const [found, setFound] = useState<Sources | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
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
      if (cached) setShown({ key, snapshot: cached.snapshot, partial: false });
      const showPart: OnPartial = (part) => {
        if (id !== request.current) return;
        setShown((current) => {
          const before = current?.key === key ? current : null;
          const done = new Set(part.metrics.map((metric) => metric.id));
          return {
            key,
            partial: before?.partial ?? true,
            snapshot: {
              ...(before?.snapshot ?? EMPTY),
              metrics: [...(before?.snapshot.metrics ?? []).filter((metric) => !done.has(metric.id)), ...part.metrics],
              sleepSessions: part.sleepSessions ?? before?.snapshot.sleepSessions ?? [],
            },
            sleepKnown: Boolean(part.sleepSessions) || (before ? before.sleepKnown !== false : false),
          };
        });
      };
      try {
        const snapshot = await readHealth(days, layout, force, showPart);
        if (id !== request.current) return;
        setShown({ key, snapshot, partial: false });
        setError(null);
        // Widgets always show today, whatever period is on screen.
        const today = days === 1 ? snapshot : await readHealth(1, layout, force);
        if (id !== request.current) return;
        await syncWidgets(buildWidgetData(layout, today.metrics));
        // The other periods then open with numbers instead of placeholders.
        if (days < LONGEST_READ_AHEAD && Date.now() - lastReadAhead > READ_AHEAD_AFTER_MS) {
          setTimeout(() => {
            if (id !== request.current) return;
            lastReadAhead = Date.now();
            void readHealth(LONGEST_READ_AHEAD, layout, false).catch(() => { lastReadAhead = 0; });
          }, READ_AHEAD_DELAY_MS);
        }
      } catch (cause) {
        if (id !== request.current) return;
        // Whatever did not arrive is missing, not still loading.
        setShown((current) => (current?.partial ? { ...current, partial: false } : current));
        setError(errorText(cause));
      }
    },
    [days, userId]
  );

  const check = useCallback(
    async (force = false) => {
      if (!isLoaded && !userId) return;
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
        if (!isLoaded || !(await autoSync())) return;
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

  const key = `${userId}:${days}`;
  const current = shown?.key === key ? shown : null;
  // The first frame of a period, before the read above has had a chance to run.
  const early = !current && userId && cachedAccount() === userId ? getCachedSnapshot(days)?.snapshot : null;
  return {
    userId,
    /** False while the connections are still being looked up, or nobody is known to be signed in yet. */
    settled: sources !== null && (isLoaded || ready),
    signInLoaded: isLoaded,
    ready,
    phoneConnected: Boolean(sources?.phone),
    prefs,
    savePrefs,
    snapshot: current?.snapshot ?? early ?? null,
    /** Metrics missing from the snapshot are still being read. */
    partial: current?.partial ?? false,
    sleepLoading: Boolean(current?.partial && !current.sleepKnown),
    error,
    connecting,
    connectPhone,
    refresh: () => check(true),
  };
}
