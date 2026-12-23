import { StyleSheet, View } from 'react-native';
import { Button } from 'react-native-paper';

import { ThemedText } from '@/components/themed-text';
import { Shape, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function ErrorNotice({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const theme = useTheme();
  return (
    <View accessibilityRole="alert" style={[styles.box, { backgroundColor: theme.errorContainer }]}>
      <ThemedText selectable type="small" style={[styles.text, { color: theme.onErrorContainer }]}>
        {message}
      </ThemedText>
      {onRetry ? (
        <Button compact textColor={theme.onErrorContainer} onPress={onRetry}>
          Try again
        </Button>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, borderRadius: Shape.small, borderCurve: 'continuous', padding: Spacing.three },
  text: { flex: 1 },
});
