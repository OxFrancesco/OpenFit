import { readActivityFile } from '@/lib/activity-files';
import { clearSnapshotCache } from '@/lib/health-cache';
import { saveWearableRecords } from '@/lib/wearable-store';

/** Reads activity files and saves what they contain. Importing the same file again updates it. */
export async function importActivityFiles(files: { name: string; bytes: Uint8Array }[]) {
  const failed: string[] = [];
  const activities = new Map<string, ReturnType<typeof readActivityFile>['activities'][number]>();
  for (const file of files) {
    try {
      const result = readActivityFile(file.name, file.bytes);
      failed.push(...result.failed.map((item) => `${item.name}: ${item.reason}`));
      for (const activity of result.activities) activities.set(activity.id, activity);
    } catch (cause) {
      failed.push(`${file.name}: ${cause instanceof Error ? cause.message : 'It could not be read.'}`);
    }
  }
  if (activities.size) {
    await saveWearableRecords('file', [...activities.values()]);
    clearSnapshotCache();
  }
  const starts = [...activities.values()].map((activity) => activity.startTime).sort();
  return { imported: activities.size, first: starts[0], last: starts.at(-1), failed };
}
