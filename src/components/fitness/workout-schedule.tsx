import * as DocumentPicker from 'expo-document-picker';
import * as Crypto from 'expo-crypto';
import { File } from 'expo-file-system';
import { router, useLocalSearchParams, useNavigation, type Href } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Chip, Dialog, HelperText, List, Portal, Searchbar, TextInput } from 'react-native-paper';
import { ExerciseEditor } from '@/components/fitness/exercise-editor';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { fetchApiJson } from '@/lib/api-base';
import { clerkAuthHeaders } from '@/lib/clerk-session';
import { allExercises, getCatalogExercise } from '@/lib/exercise-catalog';
import { searchExercises, type Exercise } from '@/lib/fitness-domain';
import { latestScheduleActivity, loadCustomExercises } from '@/lib/fitness-store';
import { pickPlanDay, scheduleEntryKeys } from '@/lib/training-plan';
import { syncTrainingWidgets } from '@/lib/training-widget-sync';
import { MAX_SCHEDULE_BYTES, scheduleDays, scheduleEntryKind, scheduleEntryLogParams, scheduleInputSchema, workoutScheduleSchema, type MatchedScheduleEntry, type ScheduleInput, type WorkoutSchedule } from '@/lib/workout-schedule';
import { deleteScheduleTemplate, loadActiveScheduleId, loadScheduleLibrary, saveActiveScheduleId, saveScheduleTemplate } from '@/lib/workout-schedule-store';

type Choice = { kind: 'replace'; index: number } | { kind: 'add' };
const syncWidgets = () => { void syncTrainingWidgets().catch(() => undefined); };
const openingDay = async (id: string, schedule: WorkoutSchedule, wanted?: string) => {
  const days = scheduleDays(schedule);
  if (wanted && days.includes(wanted)) return wanted;
  const latest = await latestScheduleActivity(id).catch(() => null);
  return pickPlanDay(schedule, latest, new Date())?.day ?? days[0];
};
const alternativesOf = (entry: MatchedScheduleEntry) =>
  entry.alternatives.flatMap(item => { const exercise = getCatalogExercise(item.exerciseId); return exercise ? [exercise] : []; }).slice(0, 3);
function closeScreen() {
  if (router.canGoBack()) router.back();
  else router.replace('/fitness?section=plans' as Href);
}
export function WorkoutScheduleScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ id?: string; create?: string; day?: string }>();
  const [id, setId] = useState(() => params.id || Crypto.randomUUID());
  const [isNew, setIsNew] = useState(true);
  const [schedule, setSchedule] = useState<WorkoutSchedule | null>(null);
  const [day, setDay] = useState('');
  const [text, setText] = useState('');
  const [language, setLanguage] = useState('English');
  const [attachment, setAttachment] = useState<ScheduleInput['attachment']>();
  const [operation, setOperation] = useState<'idle' | 'reading' | 'saving'>('idle');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [unsaved, setUnsaved] = useState(false);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(false);
  const [newDay, setNewDay] = useState('');
  const [removing, setRemoving] = useState(false);
  const [creating, setCreating] = useState(false);
  const navigation = useNavigation();
  useEffect(() => {
    let active = true;
    const load = async () => {
      await loadCustomExercises();
      if (params.create) return;
      const [items, activeId] = await Promise.all([loadScheduleLibrary(), loadActiveScheduleId()]);
      const existing = params.id ? items.find(item => item.id === params.id) : items.find(item => item.id === activeId) ?? items[0];
      if (!existing) return;
      const firstDay = await openingDay(existing.id, existing.schedule, params.day);
      if (!active) return;
      setId(existing.id); setIsNew(false); setSchedule(existing.schedule); setDay(firstDay);
    };
    load().catch(() => { if (active) setError('Could not load your saved schedules.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [params.id, params.create, params.day]);
  // Typed changes are saved when the screen closes or the app goes to the background, not only by Done editing.
  const draft = useRef({ id, isNew, schedule, unsaved });
  useEffect(() => { draft.current = { id, isNew, schedule, unsaved }; }, [id, isNew, schedule, unsaved]);
  useEffect(() => {
    const keep = async () => {
      const { schedule: next, unsaved: changed, id: key, isNew: created } = draft.current;
      if (!changed || !next?.entries.length || !next.title.trim()) return;
      draft.current = { ...draft.current, unsaved: false };
      await saveScheduleTemplate(key, { ...next, title: next.title.trim() });
      if (created) await saveActiveScheduleId(key);
      syncWidgets();
    };
    const save = () => { void keep().catch(() => { draft.current = { ...draft.current, unsaved: true }; }); };
    const leave = navigation.addListener('beforeRemove', save);
    const background = AppState.addEventListener('change', state => { if (state !== 'active') save(); });
    return () => { leave(); background.remove(); };
  }, [navigation]);
  const busy = operation !== 'idle' || loading;
  const days = schedule ? scheduleDays(schedule) : [];
  const selectedDay = day || days[0] || 'Workout A';
  const dayNotes = schedule?.dayNotes.find(item => item.day === selectedDay)?.notes ?? '';
  const persist = async (next: WorkoutSchedule) => {
    setSchedule(next); setUnsaved(true); setError('');
    if (!next.entries.length) return;
    setOperation('saving');
    try {
      await saveScheduleTemplate(id, next); setUnsaved(false);
      if (isNew) { await saveActiveScheduleId(id).catch(() => undefined); setIsNew(false); }
      syncWidgets();
    }
    catch { setError('Could not save on this device. Your schedule is still open; try saving again.'); }
    finally { setOperation('idle'); }
  };
  const pick = async () => {
    setError('');
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'], copyToCacheDirectory: true, base64: true });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset || (asset.size ?? 0) > MAX_SCHEDULE_BYTES) throw new Error('File is too large.');
      const encoded = Platform.OS === 'web' ? asset.base64 ?? asset.uri : await new File(asset.uri).base64();
      const data = encoded.includes(',') ? encoded.slice(encoded.indexOf(',') + 1) : encoded;
      const mimeType = asset.mimeType || (asset.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : undefined);
      const parsed = scheduleInputSchema.parse({ attachment: { name: asset.name, mimeType, data } });
      setAttachment(parsed.attachment);
    } catch { setError('Could not open that file. Choose a JPEG, PNG, WebP, or PDF under 8 MB.'); }
  };
  const analyze = async () => {
    setOperation('reading'); setError('');
    try {
      const input = scheduleInputSchema.parse({ text, language, attachment });
      const result = await fetchApiJson<unknown>('/api/workouts/import', { method: 'POST', headers: { ...(await clerkAuthHeaders()), 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
      const next = workoutScheduleSchema.parse(result);
      setDay(pickPlanDay(next, null, new Date())?.day ?? scheduleDays(next)[0]);
      await persist(next);
      setAttachment(undefined); setText('');
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not read the schedule.'); }
    finally { setOperation('idle'); }
  };
  const select = async (exercise: Exercise) => {
    if (!schedule || !choice) return;
    const next = choice.kind === 'replace'
      ? { ...schedule, entries: schedule.entries.map((entry, index) => index === choice.index ? { ...entry, exerciseId: exercise.id } : entry) }
      : { ...schedule, entries: [...schedule.entries, { day: selectedDay, originalName: exercise.name, displayName: exercise.name, translatedName: exercise.name, kind: exercise.category, muscleGroup: exercise.primaryMuscle, prescription: '3 × 8', notes: '', exerciseId: exercise.id, confidence: 1, alternatives: [] }] };
    setChoice(null); setQuery('');
    await persist(next);
  };
  const match = (index: number, exerciseId: string) => {
    if (!schedule) return;
    void persist({ ...schedule, entries: schedule.entries.map((entry, i) => i === index ? { ...entry, exerciseId } : entry) });
  };
  const remove = async () => {
    // Closing the screen saves unfinished typing, which would bring the deleted schedule back.
    const kept = draft.current;
    draft.current = { ...kept, unsaved: false };
    try {
      await deleteScheduleTemplate(id);
      if ((await loadActiveScheduleId()) === id) await saveActiveScheduleId(null);
      syncWidgets();
      setRemoving(false); closeScreen();
    }
    catch { draft.current = kept; setRemoving(false); setError('Could not delete the schedule.'); }
  };
  const entryKeys = schedule ? scheduleEntryKeys(schedule) : [];
  const finishEditing = async () => {
    if (!schedule) return;
    if (!schedule.title.trim() || !schedule.entries.length) { setError('Add a name and at least one exercise.'); return; }
    await persist({ ...schedule, title: schedule.title.trim() });
    setEditing(false);
  };
  return <>
    <ScrollView style={{ backgroundColor: theme.background }} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      {error ? <HelperText type="error" accessibilityRole="alert">{error}</HelperText> : null}
      {!schedule ? <>
        <TextInput mode="outlined" label="Paste your gym schedule" multiline value={text} onChangeText={setText} disabled={busy} style={{ minHeight: 120 }} />
        <View style={styles.row}>
          <Button mode="outlined" icon="file-upload-outline" onPress={pick} disabled={busy}>Photo or PDF</Button>
          {attachment ? <Button onPress={() => setAttachment(undefined)} disabled={busy}>Remove file</Button> : null}
        </View>
        {attachment ? <ThemedText type="small">{attachment.name}</ThemedText> : null}
        <TextInput mode="outlined" label="Translate schedule into" value={language} onChangeText={setLanguage} disabled={busy} />
        <ThemedText type="small" style={{ color: theme.textSecondary }}>Your submitted text or file is sent to OpenRouter to read and match exercises.</ThemedText>
        <Button mode="contained" onPress={analyze} disabled={busy || (!text.trim() && !attachment) || !language.trim()} loading={operation === 'reading'}>{operation === 'reading' ? 'Reading schedule…' : 'Import schedule'}</Button>
        <Button mode="outlined" disabled={busy} onPress={() => { setSchedule({ title: 'My schedule', sourceLanguage: language, entries: [], dayNotes: [], warnings: [] }); setDay('Workout A'); setEditing(true); }}>Build manually</Button>
      </> : <>
        {editing ? <TextInput label="Schedule name" mode="outlined" value={schedule.title} onChangeText={title => { setSchedule({ ...schedule, title }); setUnsaved(true); }} maxLength={160} /> : <ThemedText type="subtitle">{schedule.title}</ThemedText>}
        <View style={styles.row}>
          <Button disabled={busy} onPress={() => editing ? void finishEditing() : setEditing(true)}>{editing ? 'Done editing' : 'Edit schedule'}</Button>
          {unsaved && !editing && schedule.entries.length ? <Button onPress={() => persist(schedule)} disabled={busy}>Retry save</Button> : null}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.days}>
          {[...new Set([...days, selectedDay])].map(name => {
            const selected = selectedDay === name;
            return <Chip key={name} mode={selected ? 'flat' : 'outlined'} selected={selected} showSelectedCheck={false}
              onPress={() => setDay(name)} accessibilityLabel={name} accessibilityState={{ selected }}
              hitSlop={{ top: 8, bottom: 8 }}>{name}</Chip>;
          })}
        </ScrollView>
        {dayNotes ? <ThemedText type="small" style={{ color: theme.textSecondary }}>{dayNotes}</ThemedText> : null}
        {schedule.warnings.map((warning, index) => <ThemedText key={index} type="small">{warning}</ThemedText>)}
        {schedule.entries.map((entry, index) => {
          if ((entry.day || 'Workout') !== selectedDay) return null;
          const exercise = entry.exerciseId ? getCatalogExercise(entry.exerciseId) : null;
          const strength = scheduleEntryKind(entry) === 'strength';
          const alternatives = strength && !exercise ? alternativesOf(entry) : [];
          return <View key={index} style={[styles.entry, { borderBottomColor: theme.textSecondary }]}>
            <ThemedText type="smallBold">{entry.displayName}</ThemedText>
            {entry.originalName !== entry.displayName ? <ThemedText type="small" style={{ color: theme.textSecondary }}>{entry.originalName}</ThemedText> : null}
            {editing ? <TextInput mode="outlined" label={`Prescription for ${entry.displayName}`} value={entry.prescription} maxLength={600} onChangeText={prescription => { setSchedule({ ...schedule, entries: schedule.entries.map((item, i) => i === index ? { ...item, prescription } : item) }); setUnsaved(true); }} /> : entry.prescription ? <ThemedText>{entry.prescription}</ThemedText> : null}
            {entry.notes ? <ThemedText type="small">{entry.notes}</ThemedText> : null}
            {strength && exercise && ![entry.displayName, entry.originalName].some(name => name.toLocaleLowerCase() === exercise.name.toLocaleLowerCase()) ? <ThemedText type="small" style={{ color: theme.textSecondary }}>Logging as {exercise.name}</ThemedText> : null}
            {strength ? <View style={styles.row}>
              {exercise ? <Button mode="contained" disabled={busy} onPress={() => router.push({ pathname: '/log-workout', params: scheduleEntryLogParams(entry, { scheduleId: id, entryKey: entryKeys[index] }) })}>Log</Button> : null}
              {alternatives.map(option => <Chip key={option.id} mode="outlined" disabled={busy} onPress={() => match(index, option.id)}
                accessibilityLabel={`Log ${entry.displayName} as ${option.name}`} hitSlop={{ top: 8, bottom: 8 }}>{option.name}</Chip>)}
              <Button disabled={busy} onPress={() => { setChoice({ kind: 'replace', index }); setQuery(''); }}>{exercise ? 'Change exercise' : 'Choose exercise'}</Button>
            </View> : null}
            {editing && schedule.entries.length > 1 ? <Button disabled={busy} onPress={() => persist({ ...schedule, entries: schedule.entries.filter((_, i) => i !== index) })}>Remove</Button> : null}
          </View>;
        })}
        {editing ? <>
          <Button mode="outlined" disabled={busy || schedule.entries.length >= 60} onPress={() => { setChoice({ kind: 'add' }); setQuery(''); }}>Add exercise</Button>
          <View style={styles.row}>
            <TextInput mode="outlined" label="New workout day" value={newDay} onChangeText={setNewDay} maxLength={100} style={{ flex: 1 }} />
            <Button disabled={!newDay.trim() || busy} onPress={() => { setDay(newDay.trim()); setNewDay(''); }}>Add day</Button>
          </View>
          <Button textColor={theme.error} disabled={busy} onPress={() => setRemoving(true)}>Delete schedule</Button>
        </> : null}
      </>}
    </ScrollView>
    {creating ? <ExerciseEditor initialName={query.trim()} onClose={() => setCreating(false)} onSaved={exercise => { setCreating(false); void select(exercise); }} /> : null}
    <Portal>
      <Dialog visible={choice !== null && !creating} onDismiss={() => setChoice(null)}>
        <Dialog.Title>{choice?.kind === 'add' ? 'Add exercise' : 'Choose exercise'}</Dialog.Title>
        <Dialog.Content><Searchbar placeholder="Find an exercise" value={query} onChangeText={setQuery} /></Dialog.Content>
        <Dialog.ScrollArea style={{ maxHeight: 360 }}><ScrollView keyboardShouldPersistTaps="handled">
          {searchExercises(allExercises(), query).slice(0, 30).map(exercise => <List.Item key={exercise.id} title={exercise.name} description={exercise.equipment} onPress={() => void select(exercise)} />)}
          <List.Item title={query.trim() ? `Add “${query.trim()}” as your own` : 'Add your own exercise'} left={props => <List.Icon {...props} icon="plus" />} onPress={() => setCreating(true)} />
        </ScrollView></Dialog.ScrollArea>
        <Dialog.Actions><Button onPress={() => setChoice(null)}>Cancel</Button></Dialog.Actions>
      </Dialog>
      <Dialog visible={removing} onDismiss={() => setRemoving(false)}>
        <Dialog.Title>Delete this schedule?</Dialog.Title>
        <Dialog.Content><ThemedText>Your logged workouts will stay in History.</ThemedText></Dialog.Content>
        <Dialog.Actions><Button onPress={() => setRemoving(false)}>Cancel</Button><Button onPress={() => void remove()}>Delete</Button></Dialog.Actions>
      </Dialog>
    </Portal>
  </>;
}
const styles = StyleSheet.create({
  container: { padding: 20, gap: 16, maxWidth: 720, width: '100%', alignSelf: 'center', paddingBottom: 48 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  days: { flexDirection: 'row', gap: 8, alignItems: 'center', paddingVertical: 8 },
  entry: { gap: 8, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
});
