import { router } from 'expo-router';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Button, SegmentedButtons } from 'react-native-paper';

import { ActivityRings, type RingSlot } from '@/components/activity-rings';
import { CardEditor } from '@/components/card-editor';
import { Skeleton, SkeletonCard } from '@/components/loading';
import { MaterialIcon } from '@/components/material-icon';
import { MetricCard } from '@/components/metric-card';
import { SleepCard } from '@/components/sleep-card';
import { ThemedText } from '@/components/themed-text';
import { ErrorNotice } from '@/components/ui/error-notice';
import { Screen } from '@/components/ui/screen';
import { SectionHeader } from '@/components/ui/section-header';
import { Shape, Spacing } from '@/constants/theme';
import { useDashboardHealth } from '@/hooks/use-dashboard-health';
import { useTheme } from '@/hooks/use-theme';
import type { DashboardPrefs } from '@/lib/dashboard-prefs-core';
import { healthSourceName } from '@/lib/health-source';
import { getDefaultGoal, getMetricDef, SLEEP_CARD_ID } from '@/lib/metric-catalog';

/** Without a network the sign-in service never reports back, and endless loading helps nobody. */
const SIGN_IN_PATIENCE_MS = 8_000;
const RANGES = [
  { label: 'Today', value: '1' },
  { label: '7D', value: '7' },
  { label: '14D', value: '14' },
  { label: '30D', value: '30' },
  // Health Connect lets an app read 30 days.
  ...(Platform.OS === 'android' ? [] : [{ label: '90D', value: '90' }]),
];
const onWeb = Platform.OS === 'web';

export default function HealthScreen() {
  const theme = useTheme();
  const [range, setRange] = useState('1');
  const days = Number(range);
  const health = useDashboardHealth(days);
  const { prefs, savePrefs, snapshot } = health;
  const [editingCards, setEditingCards] = useState(false);
  const [editingRing, setEditingRing] = useState<number | null>(null);
  const [signInSlow, setSignInSlow] = useState(false);
  useEffect(() => {
    if (health.signInLoaded) return;
    const timer = setTimeout(() => setSignInSlow(true), SIGN_IN_PATIENCE_MS);
    return () => clearTimeout(timer);
  }, [health.signInLoaded]);
  const metrics = useMemo(() => new Map((snapshot?.metrics ?? []).map((metric) => [metric.id, metric])), [snapshot]);

  if (!health.signInLoaded && signInSlow && !health.ready && !snapshot) {
    return (
      <Screen>
        <Welcome
          title="Sign-in is not responding"
          detail="Check your connection. This page continues by itself once sign-in works. Workouts on this device work offline."
        >
          <Button mode="contained" onPress={() => router.navigate('/fitness')}>
            Open workouts
          </Button>
        </Welcome>
      </Screen>
    );
  }

  if (health.settled && !health.ready) {
    return (
      <Screen>
        {health.error ? <ErrorNotice message={health.error} /> : null}
        {!health.userId ? (
          <Welcome title="Sign in to see your health data" detail="Your steps, sleep and heart data from this phone and your wearables, in one place.">
            <Button mode="contained" onPress={() => router.push('/account')}>
              Sign in
            </Button>
            <Button textColor={theme.onPrimaryContainer} onPress={() => router.navigate('/fitness')}>
              Log workouts without an account
            </Button>
          </Welcome>
        ) : (
          <Welcome
            title={onWeb ? 'Connect a wearable' : `Connect ${healthSourceName}`}
            detail={
              onWeb
                ? 'Connect an account such as Oura or Withings, or import workout files. Apple Health and Health Connect need the phone app.'
                : 'Shows activity, sleep, heart, body and nutrition data from this phone. You choose what to allow on the next screen.'
            }
          >
            {onWeb ? null : (
              <Button mode="contained" loading={health.connecting} disabled={health.connecting} onPress={() => void health.connectPhone()}>
                Choose permissions
              </Button>
            )}
            <Button mode={onWeb ? 'contained' : 'text'} textColor={onWeb ? undefined : theme.onPrimaryContainer} onPress={() => router.push('/connections')}>
              {onWeb ? 'See wearables' : 'Other ways to add a wearable'}
            </Button>
          </Welcome>
        )}
        <ThemedText type="small" themeColor="textSecondary" style={styles.note}>
          Health records are read on this device and are not uploaded. Data from a connected account passes through the OpenFit server and is not
          stored there.
        </ThemedText>
        <Button compact onPress={() => router.push('/privacy')}>
          Privacy details
        </Button>
      </Screen>
    );
  }

  const loading = !snapshot && !health.error;
  const waiting = (id: string) => health.partial && !metrics.has(id);
  const rings: RingSlot[] = prefs.rings.map((id) => ({ metricId: id, value: metrics.get(id)?.value ?? null, goal: prefs.goals[id] ?? getDefaultGoal(id) }));
  return (
    <>
      <Screen onRefresh={health.refresh}>
        {health.error ? <ErrorNotice message={health.error} onRetry={() => void health.refresh()} /> : null}
        <SegmentedButtons value={range} onValueChange={setRange} buttons={RANGES} />

        <View style={styles.section}>
          <SectionHeader
            title={days === 1 ? new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }) : `Last ${days} days`}
            action={{ label: 'Edit', accessibilityLabel: 'Edit activity rings', onPress: () => setEditingRing(0) }}
          />
          <View style={[styles.rings, { backgroundColor: theme.card }]}>
            {loading || (health.partial && prefs.rings.every(waiting)) ? (
              <Skeleton height={176} radius={Shape.medium} />
            ) : (
              <ActivityRings
                slots={rings}
                days={days}
                editingSlot={editingRing}
                onEditSlot={setEditingRing}
                onSelectMetric={(slot, id) => savePrefs({ ...prefs, rings: prefs.rings.map((ring, index) => (index === slot ? id : ring)) as DashboardPrefs['rings'] })}
                onChangeGoal={(id, goal) => savePrefs({ ...prefs, goals: { ...prefs.goals, [id]: goal } })}
              />
            )}
          </View>
        </View>

        <View style={styles.section}>
          <SectionHeader title="Metrics" action={{ label: 'Edit', accessibilityLabel: 'Edit metrics', onPress: () => setEditingCards(true) }} />
          <View style={styles.grid}>
            {loading
              ? prefs.cards.map((id) => <SkeletonCard key={id} />)
              : prefs.cards.map((id) => {
                  if (id === SLEEP_CARD_ID ? health.sleepLoading : waiting(id)) return <SkeletonCard key={id} />;
                  if (id === SLEEP_CARD_ID) return <SleepCard key={id} sessions={snapshot?.sleepSessions ?? []} />;
                  const def = getMetricDef(id);
                  return def ? <MetricCard key={id} def={def} metric={metrics.get(id)} days={days} /> : null;
                })}
          </View>
          {prefs.cards.length ? null : (
            <ThemedText type="small" themeColor="textSecondary">
              Choose the health metrics you want to see.
            </ThemedText>
          )}
        </View>
        {health.settled && !health.phoneConnected && !onWeb ? (
          <Button mode="outlined" loading={health.connecting} disabled={health.connecting} onPress={() => void health.connectPhone()}>
            {`Add ${healthSourceName}`}
          </Button>
        ) : null}
      </Screen>
      <CardEditor
        visible={editingCards}
        selected={prefs.cards}
        onToggle={(id) => savePrefs({ ...prefs, cards: prefs.cards.includes(id) ? prefs.cards.filter((card) => card !== id) : [...prefs.cards, id] })}
        onClose={() => setEditingCards(false)}
      />
    </>
  );
}

function Welcome({ title, detail, children }: { title: string; detail: string; children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={[styles.welcome, { backgroundColor: theme.primaryContainer }]}>
      <MaterialIcon name="monitor-heart" size={40} color={theme.onPrimaryContainer} />
      <ThemedText type="subtitle" accessibilityRole="header" themeColor="onPrimaryContainer">
        {title}
      </ThemedText>
      <ThemedText themeColor="onPrimaryContainer">{detail}</ThemedText>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: Spacing.two },
  rings: { borderRadius: Shape.large, borderCurve: 'continuous', paddingVertical: Spacing.four, paddingHorizontal: Spacing.three },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  welcome: { borderRadius: Shape.extraLarge, borderCurve: 'continuous', padding: Spacing.four, gap: Spacing.three },
  note: { textAlign: 'center' },
});
