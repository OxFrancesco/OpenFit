import { StyleSheet, View } from 'react-native';
import { CardPager } from './card-pager';
import { ThemedText } from './themed-text';
import { MetricCardMinHeight, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { SleepSummary } from '@/lib/health-data';

export function SleepCard({ sessions }: { sessions: SleepSummary[] }) {
  const theme = useTheme();
  const pages = sessions.length
    ? sessions.map((session) => ({
        id: session.id,
        value: <ThemedText type="metric">{formatSleepDuration(session)}</ThemedText>,
        detail: [
          session.kind === 'nap' ? 'Nap' : 'Night',
          session.endTime ? formatDate(session.endTime) : null,
          session.deepMinutes ? `${formatMinutes(session.deepMinutes)} deep` : null,
          session.remMinutes ? `${formatMinutes(session.remMinutes)} REM` : null,
        ].filter(Boolean).join(' · '),
      }))
    : [{ id: 'empty', value: <ThemedText type="metric">--</ThemedText> }];
  const sources = [...new Set(sessions.flatMap((session) => session.sources ?? []))];
  return (
    <View style={[styles.card, { backgroundColor: theme.card }]}>
      <ThemedText type="caption" style={{ color: theme.textSecondary }}>
        Sleep
      </ThemedText>
      <CardPager key={pages.map((page) => page.id).join(',')} pages={pages} label="sleep session" />
      {sources.length ? (
        <ThemedText type="caption" style={{ color: theme.textSecondary }} numberOfLines={1} accessibilityLabel={`From ${sources.join(' and ')}`}>
          {sources.join(', ')}
        </ThemedText>
      ) : null}
    </View>
  );
}

function formatSleepDuration(session: SleepSummary) {
  const raw = session.minutesAsleep ?? session.minutesInSleepPeriod;

  if (raw === null) {
    return '--';
  }

  return formatMinutes(raw);
}

function formatMinutes(value: number) {
  const minutes = Math.round(value);
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function formatDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    minWidth: 140,
    minHeight: MetricCardMinHeight,
    borderRadius: 24,
    borderCurve: 'continuous',
    padding: Spacing.three,
    justifyContent: 'space-between',
    gap: Spacing.one,
  },
});
