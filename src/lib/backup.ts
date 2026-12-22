import {
  isCustomExercise,
  isScheduleCheckin,
  isWorkoutLog,
  type Exercise,
  type ScheduleCheckin,
  type WorkoutLog,
} from '@/lib/fitness-domain';
import {
  getExerciseById,
  readAllForBackup,
  restoreCustomExercises,
  saveCheckin,
  saveWorkoutLogs,
} from '@/lib/fitness-store';
import { MAX_SAVED_SCHEDULES, scheduleTemplateSchema, type ScheduleTemplate } from '@/lib/schedule-library';
import { readLocalWearables, saveWearableRecords } from '@/lib/wearable-store';
import { loadScheduleLibrary, saveScheduleTemplate } from '@/lib/workout-schedule-store';
import { isLocalSource, isWearableRecord, type WearableRecord } from '../../shared/wearables';

const FORMAT = 'openfit-backup';
const VERSION = 1;

export type Backup = {
  workouts: WorkoutLog[];
  checkins: ScheduleCheckin[];
  exercises: Exercise[];
  schedules: ScheduleTemplate[];
  /** Imported files and Bluetooth sessions. Connected accounts are read again after connecting. */
  activities: WearableRecord[];
  /** Entries in the file this version cannot read. */
  unreadable: number;
};
export type RestoreResult = { workouts: number; schedules: number; exercises: number; activities: number; skipped: number };

export async function createBackup(now = new Date()) {
  const [training, schedules, activities] = await Promise.all([readAllForBackup(), loadScheduleLibrary(), readLocalWearables()]);
  return JSON.stringify({ format: FORMAT, version: VERSION, createdAt: now.toISOString(), ...training, schedules, activities });
}

export function parseBackup(text: string): Backup {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('This is not an OpenFit backup file.');
  }
  const file = value as Record<string, unknown> | null;
  if (!file || typeof file !== 'object' || file.format !== FORMAT) throw new Error('This is not an OpenFit backup file.');
  if (typeof file.version !== 'number' || file.version > VERSION)
    throw new Error('This backup comes from a newer version of OpenFit. Update the app first.');
  let unreadable = 0;
  const list = <T>(key: string, valid: (item: unknown) => item is T): T[] => {
    const items = Array.isArray(file[key]) ? (file[key] as unknown[]) : [];
    const kept = items.filter(valid);
    unreadable += items.length - kept.length;
    return kept;
  };
  return {
    exercises: list('exercises', isCustomExercise),
    workouts: list('workouts', isWorkoutLog),
    checkins: list('checkins', isScheduleCheckin),
    schedules: list('schedules', (item): item is ScheduleTemplate => scheduleTemplateSchema.safeParse(item).success),
    activities: list('activities', (item): item is WearableRecord => isWearableRecord(item) && isLocalSource(item.source)),
    unreadable,
  };
}

/** Adds what is missing. Anything already on this device stays as it is, so restoring twice or into a used app is safe. */
export async function restoreBackup(backup: Backup): Promise<RestoreResult> {
  const [current, library, stored] = await Promise.all([readAllForBackup(), loadScheduleLibrary(), readLocalWearables()]);
  const missing = <T>(items: readonly T[], existing: readonly T[], key: (item: T) => string) => {
    const known = new Set(existing.map(key));
    return items.filter((item) => !known.has(key(item)));
  };
  const byId = (item: { id: string }) => item.id;

  const exercises = missing(backup.exercises, current.exercises, byId);
  if (exercises.length) await restoreCustomExercises(exercises);

  const candidates = missing(backup.workouts, current.workouts, byId);
  const known = new Map(
    await Promise.all([...new Set(candidates.map((log) => log.exerciseId))].map(async (id) => [id, (await getExerciseById(id)) !== null] as const))
  );
  const workouts = candidates.filter((log) => known.get(log.exerciseId));
  if (workouts.length) await saveWorkoutLogs(workouts);

  const checkins = missing(backup.checkins, current.checkins, byId);
  for (const checkin of checkins) await saveCheckin(checkin);

  const wanted = missing(backup.schedules, library, byId);
  const schedules = wanted.slice(0, Math.max(0, MAX_SAVED_SCHEDULES - library.length));
  for (const template of schedules) await saveScheduleTemplate(template.id, template.schedule);

  const activities = missing(backup.activities, stored, (record) => `${record.source}:${record.kind}:${record.id}`);
  for (const source of new Set(activities.map((record) => record.source)))
    await saveWearableRecords(source, activities.filter((record) => record.source === source));

  return {
    workouts: workouts.length + checkins.length,
    schedules: schedules.length,
    exercises: exercises.length,
    activities: activities.length,
    skipped: backup.unreadable + candidates.length - workouts.length + wanted.length - schedules.length,
  };
}
