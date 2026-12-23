import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { BottomNavigation, TouchableRipple } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MaterialIcon, type MaterialIconName } from './material-icon';
import { ThemedText } from './themed-text';
import { useTheme } from '@/hooks/use-theme';

export const RAIL_MIN_WIDTH = 840;
const ICONS: Record<string, MaterialIconName> = {
  index: 'favorite-border',
  fitness: 'fitness-center',
  history: 'calendar-month',
  settings: 'settings',
};

type Props = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

/** Bottom bar on phones, side rail on wide screens. */
export function MaterialNavigation({ state, descriptors, navigation }: Props) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const routes = state.routes.map((route) => {
    const title = descriptors[route.key].options.title ?? route.name;
    return { key: route.key, name: route.name, title, icon: ICONS[route.name], accessibilityLabel: title };
  });
  const open = (route: { key: string; name: string }) => {
    const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (!event.defaultPrevented) navigation.navigate(route.name);
  };

  if (width >= RAIL_MIN_WIDTH) {
    return (
      <View accessibilityRole="tablist" style={[styles.rail, { backgroundColor: theme.surfaceContainer, paddingTop: insets.top + 24 }]}>
        {routes.map((route, index) => {
          const selected = index === state.index;
          return (
            <TouchableRipple
              key={route.key}
              onPress={() => open(route)}
              accessibilityRole="tab"
              accessibilityLabel={route.title}
              accessibilityState={{ selected }}
              style={styles.railItem}
            >
              <View style={styles.railContent}>
                <View style={[styles.indicator, { backgroundColor: selected ? theme.secondaryContainer : 'transparent' }]}>
                  <MaterialIcon name={route.icon} color={selected ? theme.onSecondaryContainer : theme.textSecondary} />
                </View>
                <ThemedText type="smallBold" style={{ color: selected ? theme.text : theme.textSecondary }}>
                  {route.title}
                </ThemedText>
              </View>
            </TouchableRipple>
          );
        })}
      </View>
    );
  }
  return (
    <BottomNavigation.Bar
      navigationState={{ index: state.index, routes }}
      onTabPress={({ route }) => open(route)}
      renderIcon={({ route, color }) => <MaterialIcon name={route.icon} color={color} />}
      activeColor={theme.onSecondaryContainer}
      inactiveColor={theme.textSecondary}
      activeIndicatorStyle={{ backgroundColor: theme.secondaryContainer }}
      style={{ backgroundColor: theme.surfaceContainer }}
      safeAreaInsets={{ bottom: insets.bottom }}
      keyboardHidesNavigationBar
    />
  );
}

const styles = StyleSheet.create({
  rail: { width: 104, alignItems: 'center', gap: 16, paddingHorizontal: 8 },
  railItem: { borderRadius: 24, width: '100%' },
  railContent: { alignItems: 'center', gap: 4, paddingVertical: 8 },
  indicator: { width: 64, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
