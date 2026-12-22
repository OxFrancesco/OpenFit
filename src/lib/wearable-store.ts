import { getDatabase } from '@/lib/fitness-store';
import { isLocalSource, isWearableRecord, mergeDays, recordRange, recordSortKey, type RecordWindow, type WearableRecord } from '../../shared/wearables';

type Row = { payload: string };

function parseRow(row: Row): WearableRecord[] {
  try {
    const value: unknown = JSON.parse(row.payload);
    return isWearableRecord(value) ? [value] : [];
  } catch {
    return [];
  }
}

/**
 * Adds or updates records of one source. With `replace`, that source's records
 * inside the window that are missing from `records` are removed first, so an
 * activity deleted at the provider also disappears here. A day that is already
 * stored keeps the values the new row does not mention.
 */
export async function saveWearableRecords(source: string, records: readonly WearableRecord[], replace?: RecordWindow) {
  const database = await getDatabase();
  const importedAt = new Date().toISOString();
  await database.withExclusiveTransactionAsync(async (transaction) => {
    await transaction.execAsync('PRAGMA busy_timeout = 5000;');
    if (replace) {
      const range = recordRange(replace);
      await transaction.runAsync(
        `DELETE FROM wearable_records WHERE source = ? AND (
           (kind = 'day' AND start_time >= ? AND start_time <= ?) OR
           (kind != 'day' AND start_time >= ? AND start_time <= ?))`,
        [source, range.firstDay, range.lastDay, range.start, range.end]
      );
    }
    for (const input of records) {
      if (input.source !== source || !isWearableRecord(input)) continue;
      let record = input;
      if (input.kind === 'day') {
        // An answer that lacks one data type must not erase what an earlier one said about the same day.
        const row = await transaction.getFirstAsync<Row>("SELECT payload FROM wearable_records WHERE source = ? AND kind = 'day' AND id = ?", [source, input.id]);
        const stored = row ? parseRow(row)[0] : undefined;
        if (stored?.kind === 'day') [record] = mergeDays([stored, input]);
      }
      await transaction.runAsync(
        `INSERT INTO wearable_records (source, kind, id, start_time, payload, imported_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(source, kind, id) DO UPDATE SET
           start_time = excluded.start_time, payload = excluded.payload, imported_at = excluded.imported_at`,
        [source, record.kind, record.id, recordSortKey(record), JSON.stringify(record), importedAt]
      );
    }
  });
}

/** Records that overlap the window, newest first. */
export async function listWearableRecords(window: RecordWindow) {
  const range = recordRange(window);
  const rows = await (await getDatabase()).getAllAsync<Row>(
    `SELECT payload FROM wearable_records WHERE
       (kind = 'day' AND start_time >= ? AND start_time <= ?) OR
       (kind != 'day' AND start_time >= ? AND start_time <= ?)
     ORDER BY start_time DESC`,
    [range.firstDay, range.lastDay, range.earliestStart, range.end]
  );
  return rows.flatMap(parseRow).filter((record) => record.kind === 'day' || Date.parse(record.endTime) > window.start.getTime());
}

/** Every stored workout, however old, newest first. */
export async function listWearableActivities() {
  const rows = await (await getDatabase()).getAllAsync<Row>("SELECT payload FROM wearable_records WHERE kind = 'activity' ORDER BY start_time DESC");
  return rows.flatMap(parseRow).flatMap((record) => (record.kind === 'activity' ? [record] : []));
}

export async function hasWearableRecords() {
  return Boolean(await (await getDatabase()).getFirstAsync('SELECT id FROM wearable_records LIMIT 1'));
}

export async function deleteWearableRecord(source: string, kind: WearableRecord['kind'], id: string) {
  await (await getDatabase()).runAsync('DELETE FROM wearable_records WHERE source = ? AND kind = ? AND id = ?', [source, kind, id]);
}

export async function deleteWearableSource(source: string) {
  const database = await getDatabase();
  await database.runAsync('DELETE FROM wearable_records WHERE source = ?', [source]);
  await database.runAsync('DELETE FROM wearable_sync WHERE source = ?', [source]);
}

/** Removes everything that came from a connected account. Files and Bluetooth sessions stay, like gym logs. */
export async function clearCloudWearables() {
  const rows = await (await getDatabase()).getAllAsync<{ source: string }>(
    'SELECT source FROM wearable_records UNION SELECT source FROM wearable_sync'
  );
  for (const { source } of rows) if (!isLocalSource(source)) await deleteWearableSource(source);
}

export async function loadSyncTimes(): Promise<Record<string, string>> {
  const rows = await (await getDatabase()).getAllAsync<{ source: string; synced_at: string }>('SELECT source, synced_at FROM wearable_sync');
  return Object.fromEntries(rows.map((row) => [row.source, row.synced_at]));
}

export async function saveSyncTime(source: string, syncedAt: string) {
  await (await getDatabase()).runAsync('INSERT OR REPLACE INTO wearable_sync (source, synced_at) VALUES (?, ?)', [source, syncedAt]);
}

/** Records only this device has, for the backup file. */
export async function readLocalWearables() {
  const rows = await (await getDatabase()).getAllAsync<Row>('SELECT payload FROM wearable_records ORDER BY start_time DESC');
  return rows.flatMap(parseRow).filter((record) => isLocalSource(record.source));
}
