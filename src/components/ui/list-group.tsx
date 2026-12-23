import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { List } from 'react-native-paper';

import { Shape } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** Related rows on one card. */
export function ListGroup({ children }: { children: ReactNode }) {
  const theme = useTheme();
  return <View style={[styles.group, { backgroundColor: theme.card }]}>{children}</View>;
}

/** Opens another screen, or holds one action given as `trailing`. */
export function ListRow({
  title,
  description,
  icon,
  onPress,
  trailing,
}: {
  title: string;
  description?: string;
  icon?: string;
  onPress?: () => void;
  trailing?: ReactNode;
}) {
  return (
    <List.Item
      accessibilityRole={onPress ? 'button' : undefined}
      title={title}
      titleNumberOfLines={2}
      description={description}
      descriptionNumberOfLines={4}
      left={icon ? (props) => <List.Icon {...props} icon={icon} /> : undefined}
      right={trailing ? () => <View style={styles.trailing}>{trailing}</View> : onPress ? (props) => <List.Icon {...props} icon="chevron-right" /> : undefined}
      onPress={onPress}
      style={styles.row}
    />
  );
}

const styles = StyleSheet.create({
  group: { borderRadius: Shape.large, borderCurve: 'continuous', overflow: 'hidden' },
  row: { minHeight: 64, justifyContent: 'center' },
  trailing: { justifyContent: 'center' },
});
