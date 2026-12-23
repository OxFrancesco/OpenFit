import { StyleSheet, View } from 'react-native';

import { MetricTile } from '@/components/metric-tile';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { type HealthMetric } from '@/lib/health-data';
import { type MetricDef } from '@/lib/metric-catalog';

/** One dashboard metric: the total or average for the period, then a page per day. */
export function MetricCard({
  def,
  metric,
  days = 1,
}: {
  def: MetricDef;
  metric?: HealthMetric;
  days?: number;
}) {
  const theme = useTheme();
  const valueView = (value: number | null) => (
    <View style={styles.valueRow}>
      <ThemedText type="metric">
        {value === null
          ? '--'
          : value.toLocaleString(undefined, {
              maximumFractionDigits: def.fractionDigits ?? 0,
            })}
      </ThemedText>
      {def.unit.toLowerCase() !== def.label.toLowerCase() ? (
        <ThemedText type="small" style={{ color: theme.textSecondary }}>
          {def.unit}
        </ThemedText>
      ) : null}
    </View>
  );
  const daily = days > 1 ? (metric?.dailyValues ?? []) : [];
  const pages = [
    {
      id: 'range',
      value: valueView(metric?.value ?? null),
      detail:
        daily.length > 1
          ? `${days}-day ${def.aggregate === 'avg' ? 'average' : 'total'}`
          : undefined,
    },
    ...(daily.length > 1
      ? daily.map((day) => ({
          id: day.date,
          value: valueView(day.value),
          detail: new Date(`${day.date}T12:00:00`).toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
          }),
        }))
      : []),
  ];

  return (
    <MetricTile
      label={def.label}
      icon={def.icon}
      glyph={def.glyph}
      pages={pages}
      pagerLabel={`${def.label.toLowerCase()} value`}
      sources={metric?.sources}
      error={metric?.status === 'error' ? metric.error : undefined}
    />
  );
}

const styles = StyleSheet.create({
  valueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: Spacing.one,
  },
});
