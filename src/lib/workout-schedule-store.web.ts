import { parseScheduleLibrary, serializeScheduleLibrary, upsertScheduleTemplate, type ScheduleLibraryFile } from './schedule-library';
import type { WorkoutSchedule } from './workout-schedule';

const KEY = 'openfit.workout-schedules.v2';
const LEGACY_KEY = 'openfit.workout-schedule.v1';
const ACTIVE_KEY = 'openfit.training-active-schedule.v1';
function loadLibrary(): ScheduleLibraryFile {
  if (typeof localStorage === 'undefined') return { templates: [], unreadable: [] };
  return parseScheduleLibrary(localStorage.getItem(KEY), localStorage.getItem(LEGACY_KEY));
}
export async function loadScheduleLibrary() {
  return loadLibrary().templates;
}
export async function saveScheduleTemplate(id: string, schedule: WorkoutSchedule) {
  const library = loadLibrary();
  localStorage.setItem(KEY, serializeScheduleLibrary({ ...library, templates: upsertScheduleTemplate(library.templates, id, schedule) }));
}
export async function deleteScheduleTemplate(id: string) {
  const library = loadLibrary();
  localStorage.setItem(KEY, serializeScheduleLibrary({ ...library, templates: library.templates.filter(item => item.id !== id) }));
}
export async function loadActiveScheduleId() {
  if (typeof localStorage === 'undefined') return null;
  return localStorage.getItem(ACTIVE_KEY);
}
export async function saveActiveScheduleId(id: string | null) {
  if (typeof localStorage === 'undefined') return;
  if (id) localStorage.setItem(ACTIVE_KEY, id);
  else localStorage.removeItem(ACTIVE_KEY);
}
