import { readLocalList, writeLocalList } from '@/lib/local-json-list';
import { isLocalSource, isWearableRecord, mergeDays, recordRange, recordSortKey, type RecordWindow, type WearableRecord } from '../../shared/wearables';

const RECORDS_KEY = 'openfit.wearables.records.v1';
const SYNC_KEY = 'openfit.wearables.sync.v1';

const read = () => readLocalList(RECORDS_KEY, isWearableRecord);
const newestFirst = (left: WearableRecord, right: WearableRecord) => recordSortKey(right).localeCompare(recordSortKey(left));
const keyOf = (record: WearableRecord) => `${record.source}\n${record.kind}\n${record.id}`;

function within(record: WearableRecord, range: ReturnType<typeof recordRange>, start: string) {
  const key = recordSortKey(record);
  return record.kind === 'day' ? key >= range.firstDay && key <= range.lastDay : key >= start && key <= range.end;
}

function update(change: (items: WearableRecord[]) => WearableRecord[]) {
  const { items, unreadable } = read();
  writeLocalList(RECORDS_KEY, change(items), unreadable);
}

export async function saveWearableRecords(source: string, records: readonly WearableRecord[], replace?: RecordWindow) {
  const added = new Map(records.filter((record) => record.source === source && isWearableRecord(record)).map((record) => [keyOf(record), record]));
  const range = replace && recordRange(replace);
  update((items) => {
    const kept = items.filter((item) => !(range && item.source === source && within(item, range, range.start)));
    // An answer that lacks one data type must not erase what an earlier one said about the same day.
    for (const item of kept) {
      const next = added.get(keyOf(item));
      if (item.kind === 'day' && next?.kind === 'day') added.set(keyOf(item), mergeDays([item, next])[0]);
    }
    return [...kept.filter((item) => !added.has(keyOf(item))), ...added.values()];
  });
}

export async function listWearableRecords(window: RecordWindow) {
  const range = recordRange(window);
  return read().items
    .filter((record) => within(record, range, range.earliestStart))
    .filter((record) => record.kind === 'day' || Date.parse(record.endTime) > window.start.getTime())
    .sort(newestFirst);
}

export async function listWearableActivities() {
  return read().items.flatMap((record) => (record.kind === 'activity' ? [record] : [])).sort(newestFirst);
}

export async function hasWearableRecords() {
  return read().items.length > 0;
}

export async function deleteWearableRecord(source: string, kind: WearableRecord['kind'], id: string) {
  update((items) => items.filter((item) => item.source !== source || item.kind !== kind || item.id !== id));
}

export async function deleteWearableSource(source: string) {
  update((items) => items.filter((item) => item.source !== source));
  const { [source]: _removed, ...times } = await loadSyncTimes();
  writeSyncTimes(times);
}

export async function clearCloudWearables() {
  update((items) => items.filter((item) => isLocalSource(item.source)));
  writeSyncTimes({});
}

export async function loadSyncTimes(): Promise<Record<string, string>> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const value: unknown = JSON.parse(localStorage.getItem(SYNC_KEY) ?? '{}');
    return value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
      : {};
  } catch {
    return {};
  }
}

function writeSyncTimes(times: Record<string, string>) {
  if (typeof localStorage !== 'undefined') localStorage.setItem(SYNC_KEY, JSON.stringify(times));
}

export async function saveSyncTime(source: string, syncedAt: string) {
  writeSyncTimes({ ...(await loadSyncTimes()), [source]: syncedAt });
}

export async function readLocalWearables() {
  return read().items.filter((record) => isLocalSource(record.source)).sort(newestFirst);
}
