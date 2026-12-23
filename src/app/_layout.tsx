import { clearStoredToken } from '@/lib/token-store';
import { ClerkProvider } from '@clerk/expo';
import { tokenCache } from '@clerk/expo/token-cache';
import { Stack, router } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { Appbar } from 'react-native-paper';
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
import { restoreHealthCache } from '@/lib/health-cache';
import { healthDisk } from '@/lib/health-disk';

// The start image stays until the first screen can be drawn, with the last known numbers on it.
void SplashScreen.preventAutoHideAsync().catch(() => undefined);
SplashScreen.setOptions({ fade: true, duration: 150 });
if (healthDisk) restoreHealthCache(healthDisk);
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
  const ready = loaded || Boolean(error);
  useEffect(() => {
    if (ready) SplashScreen.hide();
  }, [ready]);
  const theme = useTheme();
  const scheme = useColorScheme();
  return (
    <MaterialProvider>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <PermissionOnboarding>
        {!ready ? null : (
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
