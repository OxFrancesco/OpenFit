import { useUser, useAuth } from '@clerk/expo';
import { Button, List } from 'react-native-paper';
import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { BackupSettings } from '@/components/backup-settings';
import { HealthExportSettings } from '@/components/health-export-settings';
import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { loadDashboardPrefs } from '@/lib/dashboard-prefs';
import { clearSnapshotCache, setCachedSnapshot } from '@/lib/health-cache';
import { connectDeviceHealth, fetchHealthSnapshot, healthSourceName, openHealthSettings } from '@/lib/health-source';
import { disconnectPhoneHealth } from '@/lib/clear-health-session';
import { buildWidgetData, getWidgetMetricIds } from '@/lib/widget-data';
import { syncWidgets } from '@/lib/widget-sync';

export default function SettingsScreen() {
  const theme = useTheme();
  const { user } = useUser();
  const router = useRouter();
  const { userId } = useAuth();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  async function refresh() {
    setBusy(true); setMessage(null);
    try {
      await connectDeviceHealth();
      clearSnapshotCache();
      const prefs = await loadDashboardPrefs();
      const snapshot = await fetchHealthSnapshot({ days: 1, metricIds: getWidgetMetricIds(prefs, { includeConfigurable: Platform.OS === 'ios' }) });
      setCachedSnapshot(1, snapshot);
      await syncWidgets(buildWidgetData(prefs, snapshot.metrics));
      setMessage('Health data and widgets refreshed. If data is missing, check permissions and the records in your health app.');
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  }
  async function disconnect() {
    setBusy(true);
    try { await disconnectPhoneHealth(); setMessage('Device health disconnected from OpenFit. You can also revoke permissions in your health app.'); }
    catch (cause) { setMessage(String(cause)); }
    finally { setBusy(false); }
  }

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: 'Settings',
          headerBackTitle: 'Home',
          headerStyle: { backgroundColor: theme.background },
          headerTintColor: theme.text,
          headerShadowVisible: false,
        }}
      />

      <ScrollView
        style={{ flex: 1, backgroundColor: theme.background }}
        contentContainerStyle={styles.scrollContent}
        contentInsetAdjustmentBehavior="automatic"
      >
        <View style={styles.container}>
          <List.Item
            accessibilityRole="button"
            title={user ? user.fullName || 'Your account' : 'Sign in to OpenFit'}
            description={user?.primaryEmailAddress?.emailAddress}
            left={(props) => <List.Icon {...props} icon="account-circle-outline" />}
            right={(props) => <List.Icon {...props} icon="chevron-right" />}
            onPress={() => router.push('/account')}
            style={{
              backgroundColor: theme.primaryContainer,
              borderRadius: 28,
            }}
          />

          {Platform.OS !== 'web' && <View style={{ gap: 16 }}>
            <ThemedText type="subtitle">{healthSourceName}</ThemedText>
            <Button mode="contained" loading={busy} disabled={busy || !userId} onPress={refresh}>Choose permissions and refresh</Button>
            <Button mode="outlined" disabled={busy} onPress={() => void openHealthSettings()}>Manage health permissions</Button>
            <Button disabled={busy} onPress={disconnect}>Disconnect device health</Button>
            {message && <ThemedText type="small" accessibilityRole="alert">{message}</ThemedText>}
          </View>}

          <BackupSettings />
          <HealthExportSettings />
          {Platform.OS !== 'web' && <Button mode="outlined" onPress={() => router.push('/permissions')}>Notifications and widget permissions</Button>}

          <View style={{ borderRadius: 28, overflow: 'hidden', backgroundColor: theme.surfaceContainer }}>
            <List.Item
              accessibilityRole="button"
              title="Wearables and apps"
              description="Connect accounts, import workout files"
              left={(props) => <List.Icon {...props} icon="watch" />}
              right={(props) => <List.Icon {...props} icon="chevron-right" />}
              onPress={() => router.push('/connections')}
            />
            {Platform.OS !== 'web' ? (
              <List.Item
                accessibilityRole="button"
                title="Live heart rate"
                description="Chest straps, armbands and watches that broadcast"
                left={(props) => <List.Icon {...props} icon="heart-pulse" />}
                right={(props) => <List.Icon {...props} icon="chevron-right" />}
                onPress={() => router.push('/heart-rate')}
              />
            ) : null}
          </View>

          <View
            style={{
              borderRadius: 28,
              overflow: 'hidden',
              backgroundColor: theme.surfaceContainer,
            }}
          >
            {(
              [
                {
                  title: 'Privacy',
                  href: '/privacy',
                  icon: 'shield-lock-outline',
                },
                {
                  title: 'Terms',
                  href: '/terms',
                  icon: 'file-document-outline',
                },
                {
                  title: 'Support',
                  href: '/support',
                  icon: 'help-circle-outline',
                },
              ] as const
            ).map((item) => (
              <List.Item
                accessibilityRole="button"
                key={item.href}
                title={item.title}
                left={(props) => <List.Icon {...props} icon={item.icon} />}
                right={(props) => <List.Icon {...props} icon="chevron-right" />}
                onPress={() => router.push(item.href)}
              />
            ))}
          </View>
        </View>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.six,
    paddingTop: Spacing.four,
  },
  container: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: Spacing.four,
  },
});
