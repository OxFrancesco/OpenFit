import { z } from 'zod';
import { workoutScheduleSchema, type WorkoutSchedule } from './workout-schedule';

export const scheduleTemplateSchema = z.object({
  id: z.string().min(1),
  schedule: workoutScheduleSchema,
});
export type ScheduleTemplate = z.infer<typeof scheduleTemplateSchema>;

export const MAX_SAVED_SCHEDULES = 100;

/**
 * Saved plans plus any stored items this version cannot read. Unreadable items
 * are written back untouched, so one damaged plan never hides or erases the rest.
 */
export type ScheduleLibraryFile = { templates: ScheduleTemplate[]; unreadable: unknown[] };

/** Throws only when `raw` is not a JSON array at all. */
export function parseScheduleLibrary(raw: string | null, legacy: string | null): ScheduleLibraryFile {
  if (raw === null) {
    if (!legacy) return { templates: [], unreadable: [] };
    return { templates: [{ id: 'imported-schedule', schedule: workoutScheduleSchema.parse(JSON.parse(legacy)) }], unreadable: [] };
  }
  const items: unknown = JSON.parse(raw);
  if (!Array.isArray(items)) throw new Error('The saved schedules file is damaged.');
  const templates: ScheduleTemplate[] = [];
  const unreadable: unknown[] = [];
  for (const item of items) {
    const parsed = scheduleTemplateSchema.safeParse(item);
    if (parsed.success) templates.push(parsed.data);
    else unreadable.push(item);
  }
  return { templates, unreadable };
}

export function readScheduleLibrary(raw: string | null, legacy: string | null): ScheduleTemplate[] {
  return parseScheduleLibrary(raw, legacy).templates;
}

export function serializeScheduleLibrary(library: ScheduleLibraryFile) {
  return JSON.stringify([...library.templates, ...library.unreadable]);
}

export function upsertScheduleTemplate(library: ScheduleTemplate[], id: string, schedule: WorkoutSchedule) {
  const template = scheduleTemplateSchema.parse({ id, schedule });
  const next = [template, ...library.filter(item => item.id !== id)];
  if (next.length > MAX_SAVED_SCHEDULES) throw new Error(`You can save up to ${MAX_SAVED_SCHEDULES} schedules. Delete one first.`);
  return next;
}
