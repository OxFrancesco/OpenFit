import { fetchFitnessConnections, syncFitnessProvider } from '@/lib/fitness-connections-client';
import type { FitnessConnectionSummary } from '@/lib/fitness-connections-contract';
import { clearSnapshotCache } from '@/lib/health-cache';
import { clearCloudWearables, deleteWearableSource, loadSyncTimes, saveSyncTime, saveWearableRecords } from '@/lib/wearable-store';
import { CLOUD_PROVIDERS, type CloudProviderId } from '../../shared/wearable-providers';
import { calendarDate } from '../../shared/wearables';

const DAY_MS = 86_400_000;
const FIRST_SYNC_DAYS = 30;
/** Scores and naps are often corrected later, so each sync reads the last days again. */
const OVERLAP_DAYS = 3;
/** Some services answer for at most 28 days. Beyond this age a missing record does not mean it was deleted. */
const FULL_ANSWER_DAYS = 26;
const AUTO_SYNC_INTERVAL_MS = 60 * 60 * 1000;

export type SyncOutcome = { provider: CloudProviderId; count: number; warnings: string[] };

const localMidnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

export function syncWindow(provider: CloudProviderId, lastSync: string | undefined, now = new Date()) {
  const last = Date.parse(lastSync ?? '');
  // Providers that forbid keeping copies are read in full every time, because older records have been dropped.
  const full = CLOUD_PROVIDERS[provider].keepDays !== undefined || !Number.isFinite(last);
  const earliest = now.getTime() - FIRST_SYNC_DAYS * DAY_MS;
  const start = localMidnight(new Date(full ? earliest : Math.max(earliest, last - OVERLAP_DAYS * DAY_MS)));
  return {
    // Providers count days in UTC or in their own time zone, so one more day is requested than is trusted to be complete.
    request: { start: new Date(start.getTime() - DAY_MS), end: now },
    replace: { start: new Date(Math.max(start.getTime(), localMidnight(new Date(now.getTime() - FULL_ANSWER_DAYS * DAY_MS)).getTime())), end: now },
    firstDay: calendarDate(start),
  };
}

export const syncIsDue = (lastSync: string | undefined, now = Date.now()) => !(now - Date.parse(lastSync ?? '') < AUTO_SYNC_INTERVAL_MS);

/** Last attempt that a temporary problem cut short. Its time is not saved, so the next one covers the same period again. */
const incomplete = new Map<string, number>();
const running = new Map<CloudProviderId, Promise<SyncOutcome>>();
/** Bumped by disconnect and sign-out, so a sync already under way cannot bring the data back. */
let epoch = 0;

export function syncProvider(provider: CloudProviderId): Promise<SyncOutcome> {
  const existing = running.get(provider);
  if (existing) return existing;
  const task = (async () => {
    const started = epoch;
    const window = syncWindow(provider, (await loadSyncTimes())[provider]);
    const { records: received, warnings, retry } = await syncFitnessProvider(provider, window.request.start, window.request.end);
    // The extra day may be cut off part-way, and half a day must not replace a whole one.
    const records = received.filter((record) => record.kind !== 'day' || record.date >= window.firstDay);
    if (started !== epoch) throw new Error('Your connections changed. Please try again.');
    // With a warning something is missing, and missing must not be mistaken for deleted.
    await saveWearableRecords(provider, records, warnings.length ? undefined : window.replace);
    // Providers with a storage limit are read in full anyway, and their time also decides when the data expires.
    if (retry && CLOUD_PROVIDERS[provider].keepDays === undefined) incomplete.set(provider, Date.now());
    else {
      incomplete.delete(provider);
      await saveSyncTime(provider, window.request.end.toISOString());
    }
    clearSnapshotCache();
    return { provider, count: records.length, warnings };
  })().finally(() => running.delete(provider));
  running.set(provider, task);
  return task;
}

/** Drops records a provider does not let apps keep once they are older than its limit. */
export async function dropExpiredRecords(now = Date.now()) {
  const times = await loadSyncTimes();
  for (const [source, syncedAt] of Object.entries(times)) {
    const keepDays = CLOUD_PROVIDERS[source as CloudProviderId]?.keepDays;
    if (keepDays !== undefined && now - Date.parse(syncedAt) > keepDays * DAY_MS) await deleteWearableSource(source);
  }
}

/** Reads every connected provider that has not been read for an hour. One failing provider does not stop the others. */
export async function syncDueProviders(connections?: FitnessConnectionSummary[]): Promise<{ changed: boolean; errors: string[] }> {
  await dropExpiredRecords();
  const [list, times] = await Promise.all([connections ?? fetchFitnessConnections().then((response) => response.connections), loadSyncTimes()]);
  const due = list.filter((item) => item.state === 'connected' && CLOUD_PROVIDERS[item.provider].imports && syncIsDue(times[item.provider]) && !(Date.now() - (incomplete.get(item.provider) ?? 0) < AUTO_SYNC_INTERVAL_MS));
  const results = await Promise.allSettled(due.map((item) => syncProvider(item.provider)));
  return {
    changed: results.some((result) => result.status === 'fulfilled'),
    errors: results.flatMap((result) => (result.status === 'rejected' ? [result.reason instanceof Error ? result.reason.message : String(result.reason)] : [])),
  };
}

const OWNER_KEY = 'owner';
const AUTO_CHECK_MS = 10 * 60 * 1000;
let lastCheck = 0;

/** Clears another account's data if the previous one never signed out properly. */
export async function bindWearableAccount(userId: string) {
  const owner = (await loadSyncTimes())[OWNER_KEY];
  if (owner === userId) return;
  if (owner) await forgetCloudProviders();
  await saveSyncTime(OWNER_KEY, userId);
}

/** Keeps connected providers up to date while the app is used. Quiet: the Connections screen shows problems. */
export async function autoSync() {
  if (Date.now() - lastCheck < AUTO_CHECK_MS) return false;
  lastCheck = Date.now();
  try {
    return (await syncDueProviders()).changed;
  } catch {
    lastCheck = 0;
    return false;
  }
}

export async function forgetProvider(provider: CloudProviderId) {
  epoch += 1;
  incomplete.delete(provider);
  await deleteWearableSource(provider);
  clearSnapshotCache();
}

export async function forgetCloudProviders() {
  epoch += 1;
  lastCheck = 0;
  incomplete.clear();
  await clearCloudWearables();
  clearSnapshotCache();
}
