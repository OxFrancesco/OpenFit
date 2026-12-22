import { StyleSheet, View } from 'react-native';
import { IconButton } from 'react-native-paper';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { ExerciseSummary } from '@/lib/health-data';

const number = (value: number, digits = 0) => value.toLocaleString(undefined, { maximumFractionDigits: digits });

/** One workout recorded by a watch, another app, a file or a Bluetooth sensor. */
export function ActivityRow({ workout, onDelete }: { workout: ExerciseSummary; onDelete?: () => void }) {
  const theme = useTheme();
  const stats = [
    workout.activeMinutes !== null ? formatDuration(workout.activeMinutes) : null,
    workout.distanceKm ? `${number(workout.distanceKm, 2)} km` : null,
    workout.caloriesKcal ? `${number(workout.caloriesKcal)} kcal` : null,
    workout.avgHeartRate ? `${number(workout.avgHeartRate)} bpm` : null,
    workout.elevationGainM ? `${number(workout.elevationGainM)} m climb` : null,
  ].filter((stat): stat is string => stat !== null);
  const origin = [workout.startTime ? formatTime(workout.startTime) : null, ...(workout.sources ?? [])].filter(Boolean).join(' · ');

  return (
    <View style={[styles.row, { backgroundColor: theme.surfaceContainerHigh }]}>
      <View accessible accessibilityLabel={[workout.name, ...stats, origin].join(', ')} style={styles.copy}>
        <ThemedText type="smallBold" numberOfLines={1}>
          {workout.name}
        </ThemedText>
        <ThemedText type="small" style={[styles.stats, { color: theme.textSecondary }]}>
          {stats.join(' · ')}
        </ThemedText>
        <ThemedText type="caption" style={{ color: theme.textSecondary }} numberOfLines={2}>
          {origin}
        </ThemedText>
      </View>
      {onDelete ? (
        <IconButton
          icon="delete-outline"
          iconColor={theme.textSecondary}
          onPress={onDelete}
          accessibilityLabel={`Delete ${workout.name}`}
          style={styles.delete}
        />
      ) : null}
    </View>
  );
}

function formatDuration(minutes: number) {
  const whole = Math.round(minutes);
  return whole >= 60 ? `${Math.floor(whole / 60)}h ${whole % 60}m` : `${whole} min`;
}

function formatTime(iso: string) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, borderCurve: 'continuous', minHeight: 56 },
  copy: { flex: 1, minWidth: 0, gap: Spacing.half, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two },
  stats: { fontVariant: ['tabular-nums'] },
  delete: { width: 48, height: 48, margin: 0 },
});
