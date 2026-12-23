import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Chip, IconButton, List, Searchbar } from 'react-native-paper';

import { ExerciseEditor } from '@/components/fitness/exercise-editor';
import { ThemedText } from '@/components/themed-text';
import { ErrorNotice } from '@/components/ui/error-notice';
import { MaxContentWidth, Shape, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { EXERCISE_MUSCLES } from '@/lib/exercise-catalog';
import { formatWeight, type Exercise, type WorkoutLog } from '@/lib/fitness-domain';
import { searchExerciseCatalog, summarizeExercises } from '@/lib/fitness-store';
import { dateFromKey } from '@/lib/training-stats';

const errorText = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));
const NO_LOGS = new Map<string, WorkoutLog>();

/** Pick an exercise to log. With `date`, the entry goes to that day instead of today. */
export function ExercisesScreen() {
  const theme = useTheme();
  const { date } = useLocalSearchParams<{ date?: string }>();
  const [query, setQuery] = useState('');
  const [muscle, setMuscle] = useState<string | null>(null);
  const [exercises, setExercises] = useState<Exercise[] | null>(null);
  const [latest, setLatest] = useState(NO_LOGS);
  const [error, setError] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ exercise?: Exercise } | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    searchExerciseCatalog(query, { muscle })
      .then((results) => {
        if (!active) return;
        setExercises(results);
        setError(null);
      })
      .catch((cause) => active && setError(errorText(cause)));
    return () => {
      active = false;
    };
  }, [muscle, query, version]);

  // Read again on return, because an exercise may just have been logged.
  const ids = useMemo(() => (exercises ?? []).map((item) => item.id), [exercises]);
  useFocusEffect(
    useCallback(() => {
      if (!ids.length) return;
      let active = true;
      summarizeExercises(ids)
        .then((summary) => active && setLatest(summary.latest))
        .catch((cause) => active && setError(errorText(cause)));
      return () => {
        active = false;
      };
    }, [ids])
  );

  const search = query.trim();
  const closeEditor = (saved: boolean) => {
    setEditor(null);
    if (saved) setVersion((value) => value + 1);
  };

  return (
    <>
      <FlatList
        style={{ flex: 1, backgroundColor: theme.background }}
        contentContainerStyle={styles.list}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        data={exercises ?? []}
        keyExtractor={(item) => item.id}
        initialNumToRender={12}
        ListHeaderComponent={
          <View style={styles.header}>
            {error ? <ErrorNotice message={error} /> : null}
            {date ? (
              <Chip icon="calendar" onClose={() => router.setParams({ date: undefined })} closeIconAccessibilityLabel="Log for today instead">
                Adding to {dateFromKey(date).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
              </Chip>
            ) : null}
            <Searchbar
              accessibilityLabel="Search exercises"
              placeholder="Search exercises"
              value={query}
              onChangeText={setQuery}
              style={{ backgroundColor: theme.surfaceContainerHigh }}
            />
            <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {[null, ...EXERCISE_MUSCLES].map((item) => (
                <Chip
                  key={item ?? 'all'}
                  mode={muscle === item ? 'flat' : 'outlined'}
                  selected={muscle === item}
                  showSelectedCheck={false}
                  onPress={() => setMuscle(muscle === item ? null : item)}
                  hitSlop={{ top: 8, bottom: 8 }}
                >
                  {item ?? 'All'}
                </Chip>
              ))}
            </ScrollView>
          </View>
        }
        ListEmptyComponent={
          exercises ? (
            <ThemedText type="small" themeColor="textSecondary" style={styles.empty}>
              No exercise found. Clear the filter, or add it as your own.
            </ThemedText>
          ) : null
        }
        ListFooterComponent={
          exercises ? (
            <Button mode="outlined" icon="plus" onPress={() => setEditor({})} style={styles.add}>
              {search && !exercises.length ? `Add “${search}”` : 'Add your own exercise'}
            </Button>
          ) : null
        }
        renderItem={({ item, index }) => {
          const last = latest.get(item.id);
          const edges = { borderTopLeftRadius: index ? 0 : Shape.large, borderTopRightRadius: index ? 0 : Shape.large };
          const end = index === ids.length - 1 ? Shape.large : 0;
          return (
            <List.Item
              accessibilityRole="button"
              accessibilityHint="Opens a form for sets, reps and weight"
              title={item.name}
              titleNumberOfLines={2}
              description={[
                `${item.primaryMuscle} · ${item.equipment}`,
                last ? `Last ${last.sets} × ${last.reps}${last.weightKg ? ` · ${formatWeight(last.weightKg, last.enteredUnit)}` : ''}` : null,
              ].filter(Boolean).join('\n')}
              descriptionNumberOfLines={3}
              right={(props) =>
                item.custom ? (
                  <IconButton icon="pencil-outline" accessibilityLabel={`Edit ${item.name}`} onPress={() => setEditor({ exercise: item })} style={styles.edit} />
                ) : (
                  <List.Icon {...props} icon="plus" />
                )
              }
              onPress={() => router.push({ pathname: '/log-workout', params: { exerciseId: item.id, ...(date ? { date } : null) } } as Href)}
              style={[{ backgroundColor: theme.card }, edges, { borderBottomLeftRadius: end, borderBottomRightRadius: end }]}
            />
          );
        }}
      />
      {editor ? (
        <ExerciseEditor
          exercise={editor.exercise}
          initialName={search}
          onClose={() => closeEditor(false)}
          onSaved={() => {
            setMuscle(null);
            closeEditor(true);
          }}
          onDeleted={() => closeEditor(true)}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  list: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: Spacing.three, paddingTop: Spacing.two, paddingBottom: Spacing.five },
  header: { gap: Spacing.three, paddingBottom: Spacing.three },
  chips: { gap: Spacing.two, paddingVertical: Spacing.one },
  empty: { textAlign: 'center', padding: Spacing.four },
  add: { marginTop: Spacing.three },
  edit: { margin: 0, alignSelf: 'center' },
});
