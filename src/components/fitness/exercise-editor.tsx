import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Chip, Dialog, HelperText, Portal, SegmentedButtons, TextInput } from 'react-native-paper';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { EXERCISE_EQUIPMENT, EXERCISE_MUSCLES } from '@/lib/exercise-catalog';
import type { Exercise, ExerciseCategory } from '@/lib/fitness-domain';
import { deleteCustomExercise, saveCustomExercise } from '@/lib/fitness-store';

const CATEGORIES: { value: ExerciseCategory; label: string }[] = [
  { value: 'strength', label: 'Strength' },
  { value: 'cardio', label: 'Cardio' },
  { value: 'mobility', label: 'Mobility' },
];

/** Creates the user's own exercise, or edits one when `exercise` is set. */
export function ExerciseEditor({
  exercise,
  initialName = '',
  onClose,
  onSaved,
  onDeleted,
}: {
  exercise?: Exercise;
  initialName?: string;
  onClose: () => void;
  onSaved: (exercise: Exercise) => void;
  onDeleted?: () => void;
}) {
  const theme = useTheme();
  const [name, setName] = useState(exercise?.name ?? initialName);
  const [muscle, setMuscle] = useState(exercise?.primaryMuscle ?? 'Full body');
  const [equipment, setEquipment] = useState(exercise?.equipment ?? 'Machine');
  const [category, setCategory] = useState<ExerciseCategory>(exercise?.category ?? 'strength');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setBusy(false);
    }
  }

  return (
    <Portal>
      <Dialog visible onDismiss={busy ? undefined : onClose}>
        <Dialog.Title>{exercise ? 'Edit exercise' : 'New exercise'}</Dialog.Title>
        <Dialog.ScrollArea style={styles.scrollArea}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            <TextInput mode="outlined" label="Name" accessibilityLabel="Exercise name" value={name} onChangeText={setName} maxLength={80} autoFocus={!exercise && !initialName} />
            <SegmentedButtons
              value={category}
              onValueChange={(value) => {
                const next = CATEGORIES.find((item) => item.value === value);
                if (next) setCategory(next.value);
              }}
              buttons={CATEGORIES}
            />
            <Options label="Main muscle" values={EXERCISE_MUSCLES} selected={muscle} onSelect={setMuscle} />
            <Options label="Equipment" values={EXERCISE_EQUIPMENT} selected={equipment} onSelect={setEquipment} />
            {error ? (
              <HelperText type="error" accessibilityRole="alert">
                {error}
              </HelperText>
            ) : null}
          </ScrollView>
        </Dialog.ScrollArea>
        <Dialog.Actions>
          {exercise && onDeleted ? (
            <Button
              textColor={theme.error}
              disabled={busy}
              onPress={() =>
                void run(async () => {
                  await deleteCustomExercise(exercise.id);
                  onDeleted();
                })
              }
            >
              Delete
            </Button>
          ) : null}
          <Button disabled={busy} onPress={onClose}>
            Cancel
          </Button>
          <Button
            disabled={busy || !name.trim()}
            onPress={() => void run(async () => onSaved(await saveCustomExercise({ id: exercise?.id, name, primaryMuscle: muscle, equipment, category })))}
          >
            Save
          </Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

function Options({ label, values, selected, onSelect }: { label: string; values: readonly string[]; selected: string; onSelect: (value: string) => void }) {
  return (
    <View style={styles.options}>
      <ThemedText type="smallBold">{label}</ThemedText>
      <View accessibilityRole="radiogroup" style={styles.chips}>
        {values.map((value) => (
          <Chip key={value} compact selected={value === selected} showSelectedCheck onPress={() => onSelect(value)}>
            {value}
          </Chip>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrollArea: { maxHeight: 420, paddingHorizontal: 0 },
  content: { paddingHorizontal: 24, paddingVertical: 12, gap: 16 },
  options: { gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
