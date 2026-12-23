import type { ReactNode } from 'react';
import { Appbar } from 'react-native-paper';

import { useTheme } from '@/hooks/use-theme';

export function AppHeader({ title, onBack, right }: { title: string; onBack?: () => void; right?: ReactNode }) {
  const theme = useTheme();
  return (
    <Appbar.Header mode="small" style={{ backgroundColor: theme.background }}>
      {onBack ? <Appbar.BackAction accessibilityLabel="Go back" onPress={onBack} /> : null}
      <Appbar.Content title={title} titleStyle={{ fontFamily: 'Roboto_500Medium' }} />
      {right}
    </Appbar.Header>
  );
}
