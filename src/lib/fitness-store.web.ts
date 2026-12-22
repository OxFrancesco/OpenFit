import { allExercises, getCatalogExercise, registerCustomExercises } from '@/lib/exercise-catalog';
import {
  buildCustomExercise,
  isCustomExercise,
  isScheduleCheckin,
  isWorkoutLog,
  searchExercises,
  type CustomExerciseInput,
  type Exercise,
  type ExerciseFilters,
  type ScheduleCheckin,
  type ScheduleCheckinInput,
  type WorkoutLog,
  type WorkoutLogInput,
} from '@/lib/fitness-domain';
import { readLocalList, writeLocalList } from '@/lib/local-json-list';

const WORKOUT_LOGS_KEY = 'openfit.fitness.workout-logs.v1';
const CHECKINS_KEY = 'openfit.fitness.schedule-checkins.v1';
const CUSTOM_EXERCISES_KEY = 'openfit.fitness.custom-exercises.v1';

function readCustomExercises() {
  const list = readLocalList(CUSTOM_EXERCISES_KEY, isCustomExercise);
  registerCustomExercises(list.items);
  return list;
}

function readLogs() {
  // History looks exercise names up synchronously, so register the user's own ones first.
  readCustomExercises();
  return readLocalList(WORKOUT_LOGS_KEY, isWorkoutLog).items.map((log) => ({ ...log, schedule: log.schedule ?? null }));
}

function updateLogs(change: (logs: WorkoutLog[]) => WorkoutLog[]) {
  const { items, unreadable } = readLocalList(WORKOUT_LOGS_KEY, isWorkoutLog);
  writeLocalList(WORKOUT_LOGS_KEY, change(items), unreadable);
}

function readCheckins() {
  return readLocalList(CHECKINS_KEY, isScheduleCheckin).items;
}

function updateCheckins(change: (checkins: ScheduleCheckin[]) => ScheduleCheckin[]) {
  const { items, unreadable } = readLocalList(CHECKINS_KEY, isScheduleCheckin);
  writeLocalList(CHECKINS_KEY, change(items), unreadable);
}

const newestFirst = (left: { performedAt: string }, right: { performedAt: string }) =>
  right.performedAt.localeCompare(left.performedAt);

export async function searchExerciseCatalog(query: string, filters: ExerciseFilters = {}) {
  readCustomExercises();
  return searchExercises(allExercises(), query, filters).slice(0, 100);
}

export async function getExerciseById(exerciseId: string) {
  readCustomExercises();
  return getCatalogExercise(exerciseId);
}

export async function listWorkoutLogs(limit: number | null = 100) {
  const logs = readLogs().sort(newestFirst);
  return limit === null ? logs : logs.slice(0, limit);
}

export async function listWorkoutLogsBetween(start: string, end: string) {
  return readLogs()
    .filter((log) => log.performedAt >= start && log.performedAt < end)
    .sort(newestFirst);
}

export async function listWorkoutLogsForExercise(exerciseId: string) {
  return readLogs()
    .filter((log) => log.exerciseId === exerciseId)
    .sort(newestFirst);
}

export async function getWorkoutLog(logId: string) {
  return readLogs().find((log) => log.id === logId) ?? null;
}

/** Heaviest weight per exercise logged before `endIso`. */
export async function bestWeightsBefore(endIso: string) {
  const best = new Map<string, number>();
  for (const log of readLogs()) {
    if (log.performedAt < endIso) best.set(log.exerciseId, Math.max(best.get(log.exerciseId) ?? 0, log.weightKg));
  }
  return best;
}

export async function summarizeExercises(exerciseIds: readonly string[]) {
  const ids = new Set(exerciseIds);
  const latest = new Map<string, WorkoutLog>();
  const bestKg = new Map<string, number>();
  for (const log of readLogs().sort(newestFirst)) {
    if (!ids.has(log.exerciseId)) continue;
    if (!latest.has(log.exerciseId)) latest.set(log.exerciseId, log);
    bestKg.set(log.exerciseId, Math.max(bestKg.get(log.exerciseId) ?? 0, log.weightKg));
  }
  return { latest, bestKg };
}

export async function saveWorkoutLog(input: WorkoutLogInput) {
  return (await saveWorkoutLogs([input]))[0];
}

export async function saveWorkoutLogs(inputs: readonly WorkoutLogInput[]) {
  const saved = inputs.map(
    (input): WorkoutLog => ({ ...input, schedule: input.schedule ?? null, id: input.id ?? crypto.randomUUID() })
  );
  const ids = new Set(saved.map((log) => log.id));
  updateLogs((logs) => [...saved, ...logs.filter((item) => !ids.has(item.id))]);
  return saved;
}

export async function deleteWorkoutLog(logId: string) {
  updateLogs((logs) => logs.filter((log) => log.id !== logId));
}

export async function listCheckinsBetween(start: string, end: string) {
  return readCheckins()
    .filter((checkin) => checkin.performedAt >= start && checkin.performedAt < end)
    .sort(newestFirst);
}

export async function saveCheckin(input: ScheduleCheckinInput) {
  const checkin: ScheduleCheckin = { ...input, id: input.id ?? crypto.randomUUID() };
  updateCheckins((checkins) => [checkin, ...checkins.filter((item) => item.id !== checkin.id)]);
  return checkin;
}

export async function deleteCheckin(checkinId: string) {
  updateCheckins((checkins) => checkins.filter((checkin) => checkin.id !== checkinId));
}

export async function listActivityTimes(start: string) {
  return [...readLogs(), ...readCheckins()]
    .map((item) => item.performedAt)
    .filter((performedAt) => performedAt >= start);
}

export async function latestScheduleActivity(scheduleId: string) {
  const latest = [
    ...readLogs().flatMap((log) =>
      log.schedule?.scheduleId === scheduleId
        ? [{ scheduleDay: log.schedule.scheduleDay, performedAt: log.performedAt }]
        : []
    ),
    ...readCheckins().flatMap((checkin) =>
      checkin.schedule.scheduleId === scheduleId
        ? [{ scheduleDay: checkin.schedule.scheduleDay, performedAt: checkin.performedAt }]
        : []
    ),
  ].sort(newestFirst)[0];
  return latest ?? null;
}

export async function loadCustomExercises() {
  return readCustomExercises().items;
}

/** Creates an exercise, or edits it when `id` is set. */
export async function saveCustomExercise(input: CustomExerciseInput): Promise<Exercise> {
  readCustomExercises();
  const built = buildCustomExercise(input, allExercises(), () => crypto.randomUUID());
  if ('problem' in built) throw new Error(built.problem);
  await restoreCustomExercises([built.exercise]);
  return built.exercise;
}

export async function restoreCustomExercises(exercises: readonly Exercise[]) {
  const { items, unreadable } = readCustomExercises();
  const ids = new Set(exercises.map((exercise) => exercise.id));
  writeLocalList(CUSTOM_EXERCISES_KEY, [...items.filter((item) => !ids.has(item.id)), ...exercises], unreadable);
  readCustomExercises();
}

/** Removes an unused exercise. Exercises with logged sets stay, because history needs their names. */
export async function deleteCustomExercise(exerciseId: string) {
  if (readLogs().some((log) => log.exerciseId === exerciseId)) throw new Error('This exercise has logged sets. Delete those entries first.');
  const { items, unreadable } = readCustomExercises();
  writeLocalList(CUSTOM_EXERCISES_KEY, items.filter((item) => item.id !== exerciseId), unreadable);
  readCustomExercises();
}

/** Everything the backup file holds from this store. */
export async function readAllForBackup() {
  return { workouts: readLogs().sort(newestFirst), checkins: readCheckins().sort(newestFirst), exercises: readCustomExercises().items };
}
