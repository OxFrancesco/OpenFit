import { useAuth } from '@clerk/expo';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { Linking, Platform, StyleSheet, View } from 'react-native';
import { Button, Dialog, List, Portal, TextInput } from 'react-native-paper';

import { MaterialIcon, type MaterialIconName } from '@/components/material-icon';
import { ThemedText } from '@/components/themed-text';
import { Screen } from '@/components/ui/screen';
import { Shape, Spacing } from '@/constants/theme';
import { useFitnessConnections } from '@/hooks/use-fitness-connections';
import { useTheme } from '@/hooks/use-theme';
import { disconnectPhoneHealth } from '@/lib/clear-health-session';
import { confirm } from '@/lib/confirm';
import type { FitnessConnectionSummary } from '@/lib/fitness-connections-contract';
import { clearSnapshotCache } from '@/lib/health-cache';
import { connectDeviceHealth, healthSourceName, isHealthEnabled, openHealthSettings } from '@/lib/health-source';
import { pickActivityFiles } from '@/lib/pick-activity-files';
import { importActivityFiles } from '@/lib/wearable-import';
import { CLOUD_PROVIDER_IDS, CLOUD_PROVIDERS, type CloudProviderId } from '../../../shared/wearable-providers';

/** From each brand's own help pages. README.md lists what each one shares. */
const BRANDS =
  Platform.OS === 'ios'
    ? 'Apple Watch, Garmin, Fitbit and Pixel Watch, Oura, WHOOP, Polar, COROS and Strava'
    : 'Samsung, Fitbit and Pixel Watch, Garmin, Oura, WHOOP, Polar, RingConn and Strava';

const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

function lastRead(iso: string | undefined) {
  if (!iso) return null;
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return 'Updated just now';
  if (minutes < 60) return `Updated ${minutes} min ago`;
  return `Updated ${new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`;
}

export function ConnectionsScreen() {
  const theme = useTheme();
  const { isLoaded, isSignedIn } = useAuth();
  const connections = useFitnessConnections(Boolean(isSignedIn), isLoaded);
  const [keyProvider, setKeyProvider] = useState<CloudProviderId | null>(null);

  const byId = new Map(connections.connections.map((item) => [item.provider, item]));
  const usable = CLOUD_PROVIDER_IDS.filter((id) => byId.has(id) && byId.get(id)?.state !== 'unavailable');
  const waiting = connections.connections.length ? CLOUD_PROVIDER_IDS.filter((id) => !usable.includes(id)) : [];

  return (
    <Screen>
      <View style={styles.list}>
        {Platform.OS !== 'web' ? <PhoneHealth /> : null}
        <Heading title="Accounts" />
        {connections.error ? (
          <ThemedText selectable accessibilityRole="alert" style={{ color: theme.error }}>
            {connections.error}
          </ThemedText>
        ) : null}
        {connections.notice ? <ThemedText accessibilityLiveRegion="polite">{connections.notice}</ThemedText> : null}
        {!isLoaded ? <ThemedText themeColor="textSecondary">Checking your account…</ThemedText> : null}
        {isLoaded && !isSignedIn ? (
          <Card icon="account-circle" title="Sign in first" detail="Your OpenFit account keeps these connections encrypted on the server.">
            <Button mode="contained" onPress={() => router.push('/account')}>
              Sign in
            </Button>
          </Card>
        ) : null}
        {isSignedIn && !connections.connections.length ? (
          connections.loading || !connections.error ? (
            <ThemedText themeColor="textSecondary">Checking what this server supports…</ThemedText>
          ) : (
            <Button mode="outlined" style={styles.start} onPress={() => void connections.refresh()}>
              Try again
            </Button>
          )
        ) : null}
        {isSignedIn && connections.connections.length > 0 && !usable.length ? (
          <ThemedText themeColor="textSecondary">
            This OpenFit server has no direct connections set up yet.{' '}
            {Platform.OS === 'web' ? 'You can still import files.' : `${healthSourceName} and file import work without them.`}
          </ThemedText>
        ) : null}
        {usable.map((id) => (
          <ProviderCard
            key={id}
            id={id}
            connection={byId.get(id)!}
            lastSync={connections.syncTimes[id]}
            busy={connections.busyProvider === id}
            disabled={connections.operationInProgress}
            removeLocal={connections.failedDisconnectProvider === id}
            onConnect={() => (CLOUD_PROVIDERS[id].access === 'personal-key' ? setKeyProvider(id) : void connections.connect(id))}
            onSync={() => void connections.sync(id)}
            onDisconnect={() =>
              connections.failedDisconnectProvider === id
                ? confirm(
                    `Remove ${CLOUD_PROVIDERS[id].name} from OpenFit?`,
                    `First remove OpenFit in your ${CLOUD_PROVIDERS[id].name} account. This deletes the saved access and the imported data here, but cannot end access at ${CLOUD_PROVIDERS[id].name}.`,
                    'Remove',
                    () => void connections.removeLocal(id)
                  )
                : confirm(
                    `Disconnect ${CLOUD_PROVIDERS[id].name}?`,
                    'OpenFit ends its access and deletes the imported data from this device. Your workouts logged in OpenFit stay.',
                    'Disconnect',
                    () => void connections.disconnect(id)
                  )
            }
          />
        ))}

        <Heading title="Workout files" />
        <FileImport />

        <Waiting ids={waiting} />
      </View>
      {keyProvider ? (
        <KeyDialog
          id={keyProvider}
          busy={connections.busyProvider === keyProvider}
          error={connections.error}
          onClose={() => setKeyProvider(null)}
          onSubmit={async (key) => {
            if (await connections.connectWithKey(keyProvider, key)) setKeyProvider(null);
          }}
        />
      ) : null}
    </Screen>
  );
}

/** The only place that connects, changes or disconnects the phone's health store. */
function PhoneHealth() {
  const { userId } = useAuth();
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      // Permissions may have been changed in the health app in the meantime.
      isHealthEnabled()
        .then((enabled) => active && setOn(enabled))
        .catch(() => active && setOn(false));
      return () => {
        active = false;
      };
    }, [])
  );

  async function run(task: () => Promise<string | null>) {
    setBusy(true);
    setMessage(null);
    try {
      setMessage(await task());
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : String(cause));
    } finally {
      clearSnapshotCache();
      setOn(await isHealthEnabled().catch(() => false));
      setBusy(false);
    }
  }
  const connect = () => run(async () => {
    await connectDeviceHealth();
    return `Connected. If something is missing, check what ${healthSourceName} lets OpenFit read.`;
  });

  return (
    <Card
      icon="monitor-heart"
      title={healthSourceName}
      detail={`The simplest way to add most watches and rings: ${BRANDS}. Turn on ${healthSourceName} in the brand's own app.`}
      status={on ? 'Connected' : undefined}
      footer={message ? <ThemedText type="small" accessibilityRole="alert">{message}</ThemedText> : null}
    >
      {on ? (
        <>
          <Button disabled={busy} onPress={() => void run(async () => { await disconnectPhoneHealth(); return null; })}>
            Disconnect
          </Button>
          <Button disabled={busy} onPress={() => void run(async () => { await openHealthSettings(); return null; })}>
            Permissions
          </Button>
          <Button mode="contained-tonal" loading={busy} disabled={busy} onPress={() => void connect()}>
            Add data
          </Button>
        </>
      ) : (
        <Button mode="contained" loading={busy} disabled={busy || on === null} onPress={() => (userId ? void connect() : router.push('/account'))}>
          {userId ? 'Connect' : 'Sign in to connect'}
        </Button>
      )}
    </Card>
  );
}

function FileImport() {
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState<string[]>([]);

  async function run() {
    setBusy(true);
    setMessage(null);
    setFailed([]);
    try {
      const files = await pickActivityFiles();
      if (!files) return;
      const result = await importActivityFiles(files);
      setFailed(result.failed);
      if (result.imported && result.first && result.last) {
        const [first, last] = [shortDate(result.first), shortDate(result.last)];
        setMessage(
          `Imported ${result.imported} ${result.imported === 1 ? 'workout' : 'workouts'}, ${first === last ? first : `${first} to ${last}`}. Find them in History.`
        );
      } else setMessage('No workouts were imported.');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      icon="upload-file"
      title="Import FIT, TCX or GPX"
      detail="Exported from any brand, also gzipped or in a ZIP. Files are read on this device and not uploaded."
      footer={
        message ? (
          <View accessibilityLiveRegion="polite" style={{ gap: Spacing.one }}>
            <ThemedText type="small">{message}</ThemedText>
            {failed.slice(0, 5).map((item) => (
              <ThemedText key={item} selectable type="small" style={{ color: theme.error }}>
                {item}
              </ThemedText>
            ))}
            {failed.length > 5 ? <ThemedText type="small">and {failed.length - 5} more</ThemedText> : null}
          </View>
        ) : null
      }
    >
      <Button mode="outlined" loading={busy} disabled={busy} onPress={() => void run()}>
        Import
      </Button>
    </Card>
  );
}

function ProviderCard({
  id,
  connection,
  lastSync,
  busy,
  disabled,
  removeLocal,
  onConnect,
  onSync,
  onDisconnect,
}: {
  id: CloudProviderId;
  connection: FitnessConnectionSummary;
  lastSync?: string;
  busy: boolean;
  disabled: boolean;
  removeLocal: boolean;
  onConnect: () => void;
  onSync: () => void;
  onDisconnect: () => void;
}) {
  const info = CLOUD_PROVIDERS[id];
  const connected = connection.state === 'connected';
  const expired = connection.state === 'reauth-required';
  const status = expired
    ? 'Access expired. Reconnect to keep importing.'
    : connected
      ? [connection.externalAccountLabel, info.imports ? lastRead(lastSync) ?? 'No complete import yet' : 'Connected, nothing is imported']
          .filter(Boolean)
          .join(' · ')
      : undefined;
  return (
    <Card icon="watch" title={info.name} detail={[info.imports, info.note].filter(Boolean).join('. ').replace('..', '.')} status={status}>
      {connected && info.imports ? (
        <Button mode="contained-tonal" loading={busy} disabled={disabled} onPress={onSync} accessibilityLabel={`Update ${info.name}`}>
          Update
        </Button>
      ) : null}
      {!connected ? (
        <Button mode="contained" loading={busy} disabled={disabled} onPress={onConnect} accessibilityLabel={`Connect ${info.name}`}>
          {expired ? 'Reconnect' : 'Connect'}
        </Button>
      ) : null}
      {connected || expired ? (
        <Button mode="text" disabled={disabled} onPress={onDisconnect} accessibilityLabel={`Disconnect ${info.name}`}>
          {removeLocal ? 'Remove from OpenFit' : 'Disconnect'}
        </Button>
      ) : null}
    </Card>
  );
}

/** One place for every brand that cannot be connected here yet, with the reason for each. */
function Waiting({ ids }: { ids: CloudProviderId[] }) {
  const theme = useTheme();
  if (!ids.length) return null;
  return (
    <List.Accordion
      title="Not available yet"
      titleStyle={{ color: theme.text }}
      description={ids.map((id) => CLOUD_PROVIDERS[id].name).join(', ')}
      style={[styles.accordion, { backgroundColor: theme.card }]}
    >
      <View style={styles.waiting}>
        {ids.map((id) => (
          <View key={id} style={styles.flex}>
            <ThemedText type="smallBold">{CLOUD_PROVIDERS[id].name}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {CLOUD_PROVIDERS[id].access === 'approval' ? CLOUD_PROVIDERS[id].note : 'This OpenFit server has not been registered with the brand.'}
            </ThemedText>
          </View>
        ))}
      </View>
    </List.Accordion>
  );
}

function KeyDialog({
  id,
  busy,
  error,
  onClose,
  onSubmit,
}: {
  id: CloudProviderId;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (key: string) => Promise<void>;
}) {
  const theme = useTheme();
  const [key, setKey] = useState('');
  const info = CLOUD_PROVIDERS[id];
  return (
    <Portal>
      <Dialog visible onDismiss={busy ? undefined : onClose}>
        <Dialog.Title>{info.name}</Dialog.Title>
        <Dialog.Content style={{ gap: Spacing.three }}>
          <ThemedText type="small">
            Create a key in your own account and paste it here. It is stored encrypted on the OpenFit server. {info.note}
          </ThemedText>
          <Button mode="outlined" icon="open-in-new" onPress={() => void Linking.openURL(info.registerUrl)}>
            Get a key
          </Button>
          <TextInput
            mode="outlined"
            label="Key"
            accessibilityLabel={`${info.name} key`}
            value={key}
            onChangeText={setKey}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
          />
          {error ? (
            <ThemedText type="small" accessibilityRole="alert" style={{ color: theme.error }}>
              {error}
            </ThemedText>
          ) : null}
        </Dialog.Content>
        <Dialog.Actions>
          <Button disabled={busy} onPress={onClose}>
            Cancel
          </Button>
          <Button loading={busy} disabled={busy || !key.trim()} onPress={() => void onSubmit(key.trim())}>
            Connect
          </Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

function Heading({ title }: { title: string }) {
  return (
    <ThemedText type="subtitle" accessibilityRole="header" style={{ marginTop: Spacing.three }}>
      {title}
    </ThemedText>
  );
}

function Card({
  icon,
  title,
  detail,
  status,
  children,
  footer,
}: {
  icon: MaterialIconName;
  title: string;
  detail: string;
  status?: string;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: theme.card }]}>
      <View style={styles.row}>
        <View style={[styles.icon, { backgroundColor: theme.secondaryContainer }]}>
          <MaterialIcon name={icon} size={22} color={theme.onSecondaryContainer} />
        </View>
        <View style={styles.flex}>
          <ThemedText type="smallBold">{title}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {detail}
          </ThemedText>
          {status ? <ThemedText type="small">{status}</ThemedText> : null}
        </View>
      </View>
      <View style={styles.actions}>{children}</View>
      {footer}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: Spacing.two },
  accordion: { borderRadius: Shape.large, marginTop: Spacing.three },
  card: { borderRadius: Shape.large, borderCurve: 'continuous', padding: Spacing.three, gap: Spacing.two },
  row: { flexDirection: 'row', gap: Spacing.three },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1, minWidth: 0, gap: Spacing.half },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: Spacing.two },
  start: { alignSelf: 'flex-start' },
  waiting: { padding: Spacing.three, gap: Spacing.three },
});
