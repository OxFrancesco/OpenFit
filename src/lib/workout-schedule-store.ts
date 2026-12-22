import { File, Paths } from 'expo-file-system';
import { parseScheduleLibrary, serializeScheduleLibrary, upsertScheduleTemplate, type ScheduleLibraryFile } from './schedule-library';
import type { WorkoutSchedule } from './workout-schedule';

const inDocuments = (name: string) => new File(Paths.document, name);
const libraryFile = () => inDocuments('workout-schedules-v2.json');
/** The last library that was written completely, used when the main file is missing or damaged. */
const backupFile = () => inDocuments('workout-schedules-v2.backup.json');
const stateFile = () => inDocuments('training-state-v1.json');

async function loadLibrary(): Promise<ScheduleLibraryFile> {
  let damaged: unknown = null;
  for (const file of [libraryFile(), backupFile()]) {
    if (!file.exists) continue;
    try { return parseScheduleLibrary(await file.text(), null); }
    catch (cause) { damaged = cause; }
  }
  // Never fall through to an empty library here: the next save would replace a file we failed to read.
  if (damaged) throw damaged;
  const legacy = inDocuments('workout-schedule.json');
  return parseScheduleLibrary(null, legacy.exists ? await legacy.text() : null);
}

function writeLibrary(library: ScheduleLibraryFile) {
  const text = serializeScheduleLibrary(library);
  // The backup is complete before the main file is touched, so an interrupted write always leaves one good copy.
  backupFile().write(text);
  libraryFile().write(text);
}

let writes: Promise<unknown> = Promise.resolve();
/** Saves run one at a time; each starts from the result of the one before it. */
function updateLibrary(change: (library: ScheduleLibraryFile) => ScheduleLibraryFile) {
  const run = writes.then(async () => writeLibrary(change(await loadLibrary())));
  writes = run.catch(() => undefined);
  return run;
}

export async function loadScheduleLibrary() {
  return (await loadLibrary()).templates;
}
export async function saveScheduleTemplate(id: string, schedule: WorkoutSchedule) {
  await updateLibrary(library => ({ ...library, templates: upsertScheduleTemplate(library.templates, id, schedule) }));
}
export async function deleteScheduleTemplate(id: string) {
  await updateLibrary(library => ({ ...library, templates: library.templates.filter(item => item.id !== id) }));
}
/** The plan Today follows. `null` means "the most recently saved plan". */
export async function loadActiveScheduleId() {
  const file = stateFile();
  if (!file.exists) return null;
  try {
    const state = JSON.parse(await file.text()) as { activeScheduleId?: unknown };
    return typeof state.activeScheduleId === 'string' ? state.activeScheduleId : null;
  } catch { return null; }
}
export async function saveActiveScheduleId(id: string | null) {
  stateFile().write(JSON.stringify({ activeScheduleId: id }));
}
