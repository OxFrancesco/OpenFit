import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { CardPager, type CardPage } from '@/components/card-pager';
import { MetricIcon } from '@/components/metric-icon';
import { ThemedText } from '@/components/themed-text';
import { MetricCardMinHeight, Shape, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** The frame of every dashboard card: label, value with optional pages, and where the data came from. */
export function MetricTile({
  label,
  icon,
  glyph,
  pages,
  pagerLabel,
  sources = [],
  error,
}: {
  label: string;
  icon: string;
  glyph: string;
  pages: CardPage[];
  pagerLabel: string;
  sources?: string[];
  error?: string;
}): ReactNode {
  const theme = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: theme.card }]}>
      <View style={styles.header}>
        <ThemedText type="caption" themeColor="textSecondary">
          {label}
        </ThemedText>
        <MetricIcon icon={icon} glyph={glyph} size={16} color={theme.textSecondary} />
      </View>
      <View style={styles.body}>
        <CardPager key={pages.map((page) => page.id).join()} pages={pages} label={pagerLabel} />
        {sources.length ? (
          <ThemedText type="caption" themeColor="textSecondary" numberOfLines={1} accessibilityLabel={`From ${sources.join(' and ')}`}>
            {sources.join(', ')}
          </ThemedText>
        ) : null}
        {error ? (
          <ThemedText type="caption" themeColor="error" numberOfLines={1}>
            {error}
          </ThemedText>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    minWidth: 140,
    minHeight: MetricCardMinHeight,
    flexGrow: 1,
    flexBasis: '40%',
    justifyContent: 'space-between',
    gap: Spacing.one,
    borderRadius: Shape.large,
    borderCurve: 'continuous',
    padding: Spacing.three,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two },
  body: { gap: Spacing.half },
});
