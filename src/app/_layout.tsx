import { clearStoredToken } from '@/lib/token-store';
import { ClerkProvider } from '@clerk/expo';
import { tokenCache } from '@clerk/expo/token-cache';
import { Stack, router } from 'expo-router';
import { View } from 'react-native';
import { Appbar, ActivityIndicator } from 'react-native-paper';
import {
  useFonts,
  Roboto_400Regular,
  Roboto_500Medium,
  Roboto_700Bold,
} from '@expo-google-fonts/roboto';
import { StatusBar } from 'expo-status-bar';
import { AppHeader } from '@/components/app-header';
import { MaterialProvider } from '@/components/material-provider';
import { PermissionOnboarding } from '@/components/permission-onboarding';
import { useTheme } from '@/hooks/use-theme';
import { useColorScheme } from '@/hooks/use-color-scheme';

void clearStoredToken().catch(() => undefined);

export const unstable_settings = { initialRouteName: '(tabs)' };

export default function RootLayout() {
  const publishableKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;
  if (!publishableKey)
    throw new Error('Set EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY before starting OpenFit.');
  return (
    <ClerkProvider publishableKey={publishableKey} tokenCache={tokenCache}>
      <AppLayout />
    </ClerkProvider>
  );
}

function AppLayout() {
  const [loaded, error] = useFonts({
    Roboto_400Regular,
    Roboto_500Medium,
    Roboto_700Bold,
  });
  const theme = useTheme();
  const scheme = useColorScheme();
  return (
    <MaterialProvider>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <PermissionOnboarding>
        {!loaded && !error ? (
          <View style={{ flex: 1, backgroundColor: theme.background, justifyContent: 'center' }}>
            <ActivityIndicator />
          </View>
        ) : (
          <Stack
            screenOptions={{
              contentStyle: { backgroundColor: theme.background },
              header: ({ options, route, back, navigation }) => (
                <AppHeader
                  title={options.title ?? route.name}
                  onBack={back && route.name !== 'log-workout' ? () => navigation.goBack() : undefined}
                  right={options.headerRight?.({ canGoBack: Boolean(back), tintColor: theme.primary })}
                />
              ),
            }}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="exercises" options={{ title: 'Exercises' }} />
            <Stack.Screen name="plans" options={{ title: 'Plans' }} />
            <Stack.Screen name="workout-schedule" options={{ title: 'Plan' }} />
            <Stack.Screen name="heart-rate" options={{ title: 'Live heart rate' }} />
            <Stack.Screen name="connections" options={{ title: 'Wearables and apps' }} />
            <Stack.Screen name="data" options={{ title: 'Backup and export' }} />
            <Stack.Screen
              name="log-workout"
              options={{
                title: 'Log exercise',
                presentation: 'modal',
                headerRight: () => (
                  <Appbar.Action
                    icon="close"
                    accessibilityLabel="Close workout form"
                    onPress={() => (router.canGoBack() ? router.back() : router.replace('/fitness'))}
                  />
                ),
              }}
            />
            <Stack.Screen name="account" options={{ title: 'Account' }} />
            <Stack.Screen name="privacy" options={{ title: 'Privacy' }} />
            <Stack.Screen name="terms" options={{ title: 'Terms' }} />
            <Stack.Screen name="support" options={{ title: 'Support' }} />
          </Stack>
        )}
      </PermissionOnboarding>
    </MaterialProvider>
  );
}
