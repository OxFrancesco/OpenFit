import { StyleSheet, View } from 'react-native';
import { Button } from 'react-native-paper';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';

export function SectionHeader({ title, action }: { title: string; action?: { label: string; accessibilityLabel?: string; onPress: () => void } }) {
  return (
    <View style={styles.row}>
      <ThemedText type="subtitle" accessibilityRole="header" style={styles.title}>
        {title}
      </ThemedText>
      {action ? (
        <Button compact onPress={action.onPress} accessibilityLabel={action.accessibilityLabel ?? action.label} hitSlop={8}>
          {action.label}
        </Button>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.three, minHeight: 40 },
  title: { flexShrink: 1 },
});
