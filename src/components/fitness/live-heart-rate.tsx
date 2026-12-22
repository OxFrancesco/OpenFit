import { useKeepAwake } from 'expo-keep-awake';
import { router, useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Chip, List } from 'react-native-paper';

import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useHeartRateSensor } from '@/hooks/use-heart-rate-sensor';
import { useTheme } from '@/hooks/use-theme';
import { clearSnapshotCache } from '@/lib/health-cache';
import {
  addReading,
  isPlausibleBpm,
  recordingActivity,
  recordingAverage,
  startRecording,
  type HeartRateMeasurement,
  type HeartRateRecording,
} from '@/lib/heart-rate-sensor';
import { deleteWearableRecord, saveWearableRecords } from '@/lib/wearable-store';
import type { Sport } from '../../../shared/wearables';

/** A phone call or a crash during a session should cost seconds, not the workout. */
const AUTOSAVE_MS = 30_000;
const STALE_MS = 6_000;
const SPORTS: { value: Sport; label: string }[] = [
  { value: 'strength', label: 'Strength' },
  { value: 'running', label: 'Running' },
  { value: 'cycling', label: 'Cycling' },
  { value: 'hiit', label: 'HIIT' },
  { value: 'rowing', label: 'Rowing' },
  { value: 'other', label: 'Other' },
];

function clock(milliseconds: number) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const pad = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  return `${hours ? `${hours}:` : ''}${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
}

export function LiveHeartRate() {
  useKeepAwake();
  const theme = useTheme();
  const navigation = useNavigation();
  const [reading, setReading] = useState<(HeartRateMeasurement & { at: number }) | null>(null);
  const [recording, setRecording] = useState<HeartRateRecording | null>(null);
  const [sport, setSport] = useState<Sport>('strength');
  const [now, setNow] = useState(() => Date.now());
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const onReading = useCallback((next: HeartRateMeasurement) => {
    const at = Date.now();
    setReading({ ...next, at });
    setRecording((current) => (current ? addReading(current, next.bpm, at) : current));
  }, []);
  const { status, sensors, sensor, error, scan, stopScan, connect, disconnect } = useHeartRateSensor(onReading);

  const latest = useRef({ recording, sport, sensor });
  useEffect(() => {
    latest.current = { recording, sport, sensor };
  }, [recording, sport, sensor]);

  const active = recording !== null;
  const persist = useCallback(async () => {
    const { recording: current, sport: kind, sensor: device } = latest.current;
    if (current?.count) await saveWearableRecords('bluetooth', [recordingActivity(current, kind, device?.name ?? null, Date.now())]);
  }, []);

  useEffect(() => {
    if (!sensor) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [sensor]);
  useEffect(() => {
    if (!active) return;
    const save = setInterval(() => void persist().catch(() => undefined), AUTOSAVE_MS);
    return () => clearInterval(save);
  }, [active, persist]);

  // Leaving keeps what was recorded so far.
  useEffect(
    () =>
      navigation.addListener('beforeRemove', () => {
        void persist().then(clearSnapshotCache).catch(() => undefined);
      }),
    [navigation, persist]
  );

  const finish = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await persist();
      latest.current = { ...latest.current, recording: null };
      clearSnapshotCache();
      router.replace({ pathname: '/fitness', params: { section: 'history' } });
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : String(cause));
      setSaving(false);
    }
  };

  const discard = () => {
    Alert.alert('Discard this recording?', undefined, [
      { text: 'Keep recording', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          if (recording) void deleteWearableRecord('bluetooth', 'activity', new Date(recording.startedAt).toISOString()).then(clearSnapshotCache);
          setRecording(null);
        },
      },
    ]);
  };

  const fresh = reading !== null && now - reading.at < STALE_MS && isPlausibleBpm(reading.bpm);
  const message =
    status === 'connecting'
      ? 'Connecting…'
      : status === 'reconnecting'
        ? 'Signal lost. Reconnecting…'
        : reading?.skinContact === false
          ? 'No skin contact. Wet the strap or tighten it.'
          : fresh
            ? 'beats per minute'
            : 'Waiting for a pulse…';

  return (
    <ScrollView style={{ flex: 1, backgroundColor: theme.background }} contentContainerStyle={styles.scroll}>
      <View style={styles.container}>
        {sensor ? (
          <>
            <View style={[styles.hero, { backgroundColor: theme.primaryContainer }]}>
              <ThemedText type="smallBold" style={{ color: theme.onPrimaryContainer }}>
                {sensor.name}
              </ThemedText>
              <ThemedText
                accessibilityLabel={fresh ? `${reading.bpm} beats per minute` : 'No heart rate'}
                style={[styles.bpm, { color: theme.onPrimaryContainer }]}
              >
                {fresh ? reading.bpm : '--'}
              </ThemedText>
              <ThemedText accessibilityLiveRegion="polite" style={{ color: theme.onPrimaryContainer }}>
                {message}
              </ThemedText>
            </View>

            {recording ? (
              <View style={[styles.stats, { backgroundColor: theme.card }]}>
                <Stat label="Time" value={clock(now - recording.startedAt)} />
                <Stat label="Average" value={String(recordingAverage(recording) ?? '--')} />
                <Stat label="Max" value={String(recording.max || '--')} />
              </View>
            ) : null}

            <View style={styles.chips}>
              {SPORTS.map((item) => (
                <Chip key={item.value} selected={sport === item.value} showSelectedCheck onPress={() => setSport(item.value)}>
                  {item.label}
                </Chip>
              ))}
            </View>

            {recording ? (
              <>
                <Button
                  mode="contained"
                  icon="stop"
                  loading={saving}
                  disabled={saving || !recording.count}
                  onPress={() => void finish()}
                  contentStyle={styles.button}
                >
                  Finish and save
                </Button>
                <Button textColor={theme.error} disabled={saving} onPress={discard}>
                  Discard
                </Button>
              </>
            ) : (
              <>
                <Button
                  mode="contained"
                  icon="record-circle-outline"
                  disabled={status !== 'connected'}
                  onPress={() => {
                    const at = Date.now();
                    setNow(at);
                    setRecording(startRecording(at));
                  }}
                  contentStyle={styles.button}
                >
                  Record workout
                </Button>
                <Button onPress={disconnect}>Use another sensor</Button>
              </>
            )}
            <ThemedText type="small" themeColor="textSecondary">
              The screen stays on while this page is open. Recording pauses if you leave OpenFit.
            </ThemedText>
          </>
        ) : (
          <>
            <ThemedText themeColor="textSecondary">
              Works with chest straps, armbands and watches that broadcast standard Bluetooth heart rate. Put the sensor on first. On a
              watch, turn on heart-rate broadcast.
            </ThemedText>
            <Button
              mode="contained"
              icon={status === 'scanning' ? 'stop' : 'bluetooth'}
              onPress={() => (status === 'scanning' ? stopScan() : void scan())}
              contentStyle={styles.button}
            >
              {status === 'scanning' ? 'Stop searching' : 'Find sensors'}
            </Button>
            {status === 'scanning' ? <ActivityIndicator accessibilityLabel="Searching for sensors" /> : null}
            {sensors.length ? (
              <View style={[styles.list, { backgroundColor: theme.card }]}>
                {sensors.map((item) => (
                  <List.Item
                    key={item.id}
                    accessibilityRole="button"
                    title={item.name}
                    left={(props) => <List.Icon {...props} icon="heart-pulse" />}
                    right={(props) => <List.Icon {...props} icon="chevron-right" />}
                    onPress={() => void connect(item)}
                  />
                ))}
              </View>
            ) : null}
          </>
        )}
        {error || saveError ? (
          <ThemedText selectable accessibilityRole="alert" style={{ color: theme.error }}>
            {error ?? saveError}
          </ThemedText>
        ) : null}
      </View>
    </ScrollView>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View accessible accessibilityLabel={`${label} ${value}`} style={styles.stat}>
      <ThemedText type="metric" style={styles.tabular}>
        {value}
      </ThemedText>
      <ThemedText type="caption" themeColor="textSecondary">
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: Spacing.four, alignItems: 'center' },
  container: { width: '100%', maxWidth: MaxContentWidth, gap: Spacing.three },
  hero: { borderRadius: 28, borderCurve: 'continuous', padding: Spacing.four, alignItems: 'center', gap: Spacing.one },
  bpm: { fontSize: 96, lineHeight: 108, fontWeight: '700', fontVariant: ['tabular-nums'] },
  stats: { flexDirection: 'row', borderRadius: 24, borderCurve: 'continuous', padding: Spacing.three },
  stat: { flex: 1, alignItems: 'center', gap: Spacing.half },
  tabular: { fontVariant: ['tabular-nums'] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  list: { borderRadius: 24, borderCurve: 'continuous', overflow: 'hidden' },
  button: { minHeight: 56 },
});
