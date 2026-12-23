import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Chip, IconButton } from 'react-native-paper';
import Animated, { Easing, FadeOut, LinearTransition, useReducedMotion } from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { Shape, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { ExerciseSummary } from '@/lib/health-data';

const exit = FadeOut.duration(150).easing(Easing.bezier(0.23, 1, 0.32, 1));
const reflow = LinearTransition.duration(200).easing(Easing.bezier(0.77, 0, 0.175, 1));

type Props = {
  title: string;
  detail?: string;
  /** Third line: where it came from, or the user's note. */
  note?: string;
  badge?: string;
  accessibilityLabel?: string;
  onPress?: () => void;
  onDelete?: () => void;
};

/** Anything on a day in History: a logged exercise, a finished plan entry or a recorded workout. */
export function EntryRow({ title, detail, note, badge, accessibilityLabel, onPress, onDelete }: Props) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const secondary = { color: theme.textSecondary };
  const label = accessibilityLabel ?? [title, badge, detail, note].filter(Boolean).join(', ');
  const copy: ReactNode = (
    <>
      <View style={styles.titleLine}>
        <ThemedText type="smallBold" numberOfLines={1} style={styles.shrink}>
          {title}
        </ThemedText>
        {badge ? (
          <Chip compact style={[styles.badge, { backgroundColor: theme.tertiaryContainer }]} textStyle={[styles.badgeText, { color: theme.onTertiaryContainer }]}>
            {badge}
          </Chip>
        ) : null}
      </View>
      {detail ? (
        <ThemedText type="small" style={[styles.numbers, secondary]}>
          {detail}
        </ThemedText>
      ) : null}
      {note ? (
        <ThemedText type="caption" style={secondary} numberOfLines={2}>
          {note}
        </ThemedText>
      ) : null}
    </>
  );
  return (
    <Animated.View
      exiting={reduced ? undefined : exit}
      layout={reduced ? undefined : reflow}
      style={[styles.row, { backgroundColor: theme.surfaceContainerHigh }]}
    >
      {onPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint="Opens the entry to edit"
          android_ripple={{ color: theme.separator }}
          onPress={onPress}
          style={({ pressed }) => [styles.copy, pressed && process.env.EXPO_OS !== 'android' && styles.pressed]}
        >
          {copy}
        </Pressable>
      ) : (
        <View accessible accessibilityLabel={label} style={styles.copy}>
          {copy}
        </View>
      )}
      {onDelete ? (
        <IconButton
          icon="delete-outline"
          iconColor={theme.textSecondary}
          onPress={onDelete}
          accessibilityLabel={`Delete ${title}`}
          style={styles.delete}
        />
      ) : null}
    </Animated.View>
  );
}

const number = (value: number, digits = 0) => value.toLocaleString(undefined, { maximumFractionDigits: digits });

function duration(minutes: number) {
  const whole = Math.round(minutes);
  return whole >= 60 ? `${Math.floor(whole / 60)}h ${whole % 60}m` : `${whole} min`;
}

function clock(iso: string | undefined) {
  const date = new Date(iso ?? '');
  return Number.isNaN(date.getTime()) ? null : date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

/** What a workout recorded by a watch, app, file or sensor says about itself. */
export function workoutText(workout: ExerciseSummary) {
  return {
    title: workout.name,
    detail: [
      workout.activeMinutes !== null ? duration(workout.activeMinutes) : null,
      workout.distanceKm ? `${number(workout.distanceKm, 2)} km` : null,
      workout.caloriesKcal ? `${number(workout.caloriesKcal)} kcal` : null,
      workout.avgHeartRate ? `${number(workout.avgHeartRate)} bpm` : null,
      workout.elevationGainM ? `${number(workout.elevationGainM)} m climb` : null,
    ].filter(Boolean).join(' · '),
    note: [clock(workout.startTime), ...(workout.sources ?? [])].filter(Boolean).join(' · '),
  };
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderRadius: Shape.small, borderCurve: 'continuous', overflow: 'hidden' },
  copy: { flex: 1, minWidth: 0, minHeight: 56, justifyContent: 'center', gap: Spacing.half, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  shrink: { flexShrink: 1 },
  badge: { borderRadius: 8 },
  badgeText: { fontSize: 11, lineHeight: 14, marginVertical: 2, marginHorizontal: Spacing.two },
  numbers: { fontVariant: ['tabular-nums'] },
  delete: { width: 48, height: 48, margin: 0 },
  pressed: { opacity: 0.7 },
});
