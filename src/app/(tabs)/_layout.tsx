import { Tabs } from 'expo-router';
import { useWindowDimensions } from 'react-native';

import { AppHeader } from '@/components/app-header';
import { MaterialNavigation, RAIL_MIN_WIDTH } from '@/components/material-navigation';
import { useTheme } from '@/hooks/use-theme';

export const unstable_settings = { initialRouteName: 'index' };

/** Real tabs: a screen stays in memory while another one is open, so going back to it is instant. */
export default function TabsLayout() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  return (
    <Tabs
      tabBar={(props) => <MaterialNavigation {...props} />}
      screenOptions={{
        tabBarPosition: width >= RAIL_MIN_WIDTH ? 'left' : 'bottom',
        sceneStyle: { backgroundColor: theme.background },
        header: ({ options, route }) => <AppHeader title={options.title ?? route.name} />,
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Health' }} />
      <Tabs.Screen name="fitness" options={{ title: 'Train' }} />
      <Tabs.Screen name="history" options={{ title: 'History' }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
    </Tabs>
  );
}
