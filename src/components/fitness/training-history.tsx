import * as Haptics from 'expo-haptics';
import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, View } from 'react-native';
import { Button, IconButton } from 'react-native-paper';
import Animated, {
  Easing,
  FadeIn,
  LayoutAnimationConfig,
  useReducedMotion,
} from 'react-native-reanimated';

import { EntryRow, workoutText } from '@/components/fitness/entry-row';
import { LiftSparkline } from '@/components/fitness/lift-sparkline';
import { TrainingHeatmap } from '@/components/fitness/training-heatmap';
import { Skeleton } from '@/components/loading';
import { ThemedText } from '@/components/themed-text';
import { ErrorNotice } from '@/components/ui/error-notice';
import { Screen } from '@/components/ui/screen';
import { SectionHeader } from '@/components/ui/section-header';
import { Shape, Spacing } from '@/constants/theme';
import { useDeviceWorkouts, useWorkoutDetails } from '@/hooks/use-device-workouts';
import { useTheme } from '@/hooks/use-theme';
import { confirm } from '@/lib/confirm';
import { getCatalogExercise } from '@/lib/exercise-catalog';
import { clearSnapshotCache } from '@/lib/health-cache';
import {
  formatWeight,
  type ScheduleCheckin,
  type WorkoutLog,
} from '@/lib/fitness-domain';
import {
  bestWeightsBefore,
  deleteCheckin,
  deleteWorkoutLog,
  listCheckinsBetween,
  listWorkoutLogsBetween,
} from '@/lib/fitness-store';
import { loadTodayPlan } from '@/lib/today-plan';
import { scheduleDays } from '@/lib/workout-schedule';
import {
  activeDayKeys,
  addDays,
  dateFromKey,
  dayKey,
  exerciseProgress,
  personalRecordLogIds,
  startOfLocalDay,
  startOfWeek,
  summarizeDays,
  weekStreak,
  type DaySummary,
  type ExerciseProgress,
  type WeekStreak,
} from '@/lib/training-stats';
import { dedupeExercises } from '@/lib/device-health-core';
import type { ExerciseSummary } from '@/lib/health-data';
import { activitySummary } from '@/lib/wearable-merge';
import { deleteWearableRecord, listWearableActivities } from '@/lib/wearable-store';
import { isLocalSource } from '../../../shared/wearables';
import { syncTrainingWidgets } from '@/lib/training-widget-sync';

const HISTORY_WEEKS = 26;
const LIFT_COUNT = 6;
const SPARK_SESSIONS = 12;
/** The longest period Health Connect lets an app read. Imported records reach further back. */
const DEVICE_WORKOUT_DAYS = 30;
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
const RADIUS = Shape.large;
const KIND_LABELS: Record<ScheduleCheckin['kind'], string> = {
  strength: 'Strength',
  cardio: 'Cardio',
  mobility: 'Mobility',
  stretching: 'Stretching',
};
const wholeNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const fadeIn = (duration: number) => FadeIn.duration(duration).easing(EASE_OUT);

type HistoryData = {
  logs: WorkoutLog[];
  checkins: ScheduleCheckin[];
  imported: ExerciseSummary[];
  streak: WeekStreak;
  /** False only when nothing was ever logged, not just in the loaded window. */
  everActive: boolean;
  /** Heaviest weight per exercise before the loaded window. */
  priorBestKg: Map<string, number>;
  now: Date;
};

async function loadHistory(): Promise<HistoryData> {
  const now = new Date();
  const start = addDays(startOfWeek(now), -7 * (HISTORY_WEEKS - 1)).toISOString();
  const end = addDays(startOfLocalDay(now), 1).toISOString();
  const [logs, checkins, plan, priorBestKg, activities] = await Promise.all([
    listWorkoutLogsBetween(start, end),
    listCheckinsBetween(start, end),
    loadTodayPlan({ now }).catch(() => null),
    bestWeightsBefore(start),
    // All of them: an imported file is often older than the calendar, and the day arrows can still reach it.
    listWearableActivities(),
  ]);
  const imported = activities.map(activitySummary);
  // Logs saved from a plan before entries were linked copied the plan text into notes; hide that copy.
  const copiedPrefixes = (plan?.library ?? []).flatMap((item) => scheduleDays(item.schedule).map((day) => `${day} · `));
  for (const log of logs) {
    if (copiedPrefixes.some((prefix) => log.notes.startsWith(prefix))) log.notes = '';
  }
  const streak =
    plan?.streak ??
    weekStreak(activeDayKeys([...logs, ...checkins].map((item) => item.performedAt)), 3, now);
  const everActive =
    logs.length > 0 || checkins.length > 0 || streak.best > 0 || priorBestKg.size > 0;
  return { logs, checkins, imported, streak, everActive, priorBestKg, now };
}

const errorMessage = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

function formatDayTitle(key: string, now: Date) {
  const date = dateFromKey(key);
  return date.toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

function formatShortDay(key: string) {
  return dateFromKey(key).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

/** Habit-style history: streak, calendar heatmap, day detail, lift progression. */
const NO_ACTIVITIES: ExerciseSummary[] = [];

export function TrainingHistory() {
  const { date: initialDate } = useLocalSearchParams<{ date?: string }>();
  const theme = useTheme();
  const reduced = useReducedMotion();
  const { workouts: deviceWorkouts, error: deviceMessage, refresh: refreshDevice } = useDeviceWorkouts(DEVICE_WORKOUT_DAYS);
  const [data, setData] = useState<HistoryData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestedDate = initialDate && DATE_KEY.test(initialDate) ? initialDate : null;
  const [selected, setSelected] = useState<string | null>(requestedDate);
  const [seenRequest, setSeenRequest] = useState(requestedDate);
  const request = useRef(0);

  // Forget the link once used, so the same day can be opened again later.
  useEffect(() => {
    if (requestedDate) router.setParams({ date: undefined });
  }, [requestedDate]);

  if (requestedDate !== seenRequest) {
    setSeenRequest(requestedDate);
    if (requestedDate) setSelected(requestedDate);
  }

  const reload = useCallback(async () => {
    const id = ++request.current;
    try {
      const next = await loadHistory();
      if (id !== request.current) return;
      setData(next);
      setError(null);
    } catch (cause) {
      if (id === request.current) setError(errorMessage(cause));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void reload();
      const subscription = AppState.addEventListener('change', (state) => {
        if (state !== 'active') return;
        void reload();
        void refreshDevice();
      });
      return () => {
        subscription.remove();
        request.current += 1;
      };
    }, [refreshDevice, reload])
  );

  const days = useMemo(
    () =>
      data
        ? summarizeDays(
            data.logs,
            data.checkins,
            dedupeExercises([...deviceWorkouts, ...data.imported])
          )
        : new Map<string, DaySummary>(),
    [data, deviceWorkouts]
  );
  const activeKeys = useMemo(() => [...days.keys()].sort(), [days]);
  const records = useMemo(() => (data ? personalRecordLogIds(data.logs, data.priorBestKg) : new Set<string>()), [data]);
  const lifts = useMemo(
    () => (data ? exerciseProgress(data.logs, data.priorBestKg).filter((lift) => lift.bestKg > 0).slice(0, LIFT_COUNT) : []),
    [data]
  );
  const weekVolumeKg = useMemo(() => {
    if (!data) return 0;
    const weekStart = dayKey(startOfWeek(data.now));
    let total = 0;
    for (const [key, summary] of days) if (key >= weekStart) total += summary.volumeKg;
    return total;
  }, [data, days]);

  const today = data ? dayKey(data.now) : null;
  const selectedDate =
    selected ?? (today && days.has(today) ? today : activeKeys[activeKeys.length - 1] ?? today);
  const previousDay = selectedDate ? activeKeys.filter((key) => key < selectedDate).pop() ?? null : null;
  const nextDay = selectedDate ? activeKeys.find((key) => key > selectedDate) ?? null : null;

  const step = useCallback(
    (direction: -1 | 1) => {
      const target = direction < 0 ? previousDay : nextDay;
      if (target) setSelected(target);
    },
    [nextDay, previousDay]
  );

  const remove = useCallback(
    (title: string, run: () => Promise<void>) =>
      confirm(title, 'This removes the entry from this device.', 'Delete', () => {
        if (process.env.EXPO_OS !== 'web') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        // Stay on this day even when its last entry goes away.
        setSelected((current) => current ?? selectedDate);
        void (async () => {
          let failure = '';
          try {
            await run();
            syncTrainingWidgets().catch(() => {});
          } catch (cause) {
            failure = `Could not delete the entry. ${errorMessage(cause)}`;
          }
          await reload();
          await refreshDevice(true);
          if (failure) setError(failure);
        })();
      }),
    [refreshDevice, reload, selectedDate]
  );

  const summary = selectedDate ? days.get(selectedDate) : undefined;
  const activities = useWorkoutDetails(summary?.activities ?? NO_ACTIVITIES);
  const refreshAll = () => Promise.all([reload(), refreshDevice(true)]);

  if (!data) {
    return <Screen>{error ? <ErrorNotice message={error} onRetry={() => void reload()} /> : <HistorySkeleton />}</Screen>;
  }

  const notice = error ?? deviceMessage;
  if (!data.everActive && !days.size) {
    return (
      <Screen onRefresh={refreshAll}>
        {notice ? <ErrorNotice message={notice} /> : null}
        <View style={[styles.empty, { backgroundColor: theme.card }]}>
          <ThemedText type="subtitle">No workouts yet</ThemedText>
          <ThemedText type="small" themeColor="textSecondary" style={styles.centered}>
            Log an exercise, or bring in workouts from a watch or a file.
          </ThemedText>
          <Button mode="contained" onPress={() => router.push('/exercises')}>
            Log an exercise
          </Button>
          <Button onPress={() => router.push('/connections')}>Add a wearable or file</Button>
        </View>
      </Screen>
    );
  }

  return (
    <Screen onRefresh={refreshAll}>
      {/* Row exits are for deletes only; leaving the screen must not leave fading rows behind. */}
      <LayoutAnimationConfig skipExiting>
        {notice ? <ErrorNotice message={notice} /> : null}
        <StatTiles streak={data.streak} weekVolumeKg={weekVolumeKg} />

        <View style={[styles.card, { backgroundColor: theme.card }]}>
          <TrainingHeatmap
            days={days}
            now={data.now}
            selected={selectedDate}
            onSelect={setSelected}
            onStep={step}
            maxWeeks={HISTORY_WEEKS}
          />
          {selectedDate ? (
            <View style={[styles.detail, { borderTopColor: theme.separator }]}>
              <View style={styles.detailHeader}>
                <IconButton
                  icon="chevron-left"
                  disabled={!previousDay}
                  onPress={() => step(-1)}
                  accessibilityLabel={
                    previousDay ? `Previous training day, ${formatShortDay(previousDay)}` : 'No earlier training day'
                  }
                  style={styles.iconButton}
                />
                <View style={styles.detailTitle}>
                  <ThemedText type="smallBold" accessibilityRole="header" numberOfLines={1} style={styles.centered}>
                    {formatDayTitle(selectedDate, data.now)}
                  </ThemedText>
                  <DayMeta summary={summary} />
                </View>
                <IconButton
                  icon="chevron-right"
                  disabled={!nextDay}
                  onPress={() => step(1)}
                  accessibilityLabel={nextDay ? `Next training day, ${formatShortDay(nextDay)}` : 'No later training day'}
                  style={styles.iconButton}
                />
              </View>

              {selectedDate !== today ? (
                <Button
                  mode="text"
                  compact
                  icon="plus"
                  contentStyle={styles.textButton}
                  onPress={() => router.push(`/exercises?date=${selectedDate}` as Href)}
                >
                  Add to this day
                </Button>
              ) : null}
              <LayoutAnimationConfig key={selectedDate} skipExiting>
                <Animated.View entering={reduced ? undefined : fadeIn(140)} style={styles.dayRows}>
                  {summary?.logs.map((log) => {
                    const name = getCatalogExercise(log.exerciseId)?.name ?? 'Exercise';
                    return (
                      <EntryRow
                        key={log.id}
                        title={name}
                        badge={records.has(log.id) ? 'PR' : undefined}
                        detail={`${log.sets} × ${log.reps}${log.weightKg > 0 ? ` · ${formatWeight(log.weightKg, log.enteredUnit)}` : ''}`}
                        note={log.notes || undefined}
                        onPress={() => router.push({ pathname: '/log-workout', params: { logId: log.id, exerciseId: log.exerciseId } } as Href)}
                        onDelete={() => remove(`Delete ${name}?`, () => deleteWorkoutLog(log.id))}
                      />
                    );
                  })}
                  {summary?.checkins.map((checkin) => (
                    <EntryRow
                      key={checkin.id}
                      title={checkin.name}
                      detail={KIND_LABELS[checkin.kind]}
                      onDelete={() => remove(`Delete ${checkin.name}?`, () => deleteCheckin(checkin.id))}
                    />
                  ))}
                  {activities.map((activity) => {
                    const source = activity.source ?? '';
                    const local = isLocalSource(source) && activity.id.startsWith(`${source}:`);
                    return (
                      <EntryRow
                        key={activity.id}
                        {...workoutText(activity)}
                        onDelete={
                          local
                            ? () => remove(`Delete ${activity.name}?`, async () => {
                                await deleteWearableRecord(source, 'activity', activity.id.slice(source.length + 1));
                                clearSnapshotCache();
                              })
                            : undefined
                        }
                      />
                    );
                  })}
                  {!summary || (!summary.logs.length && !summary.checkins.length && !summary.activities.length) ? (
                    <View style={styles.nothing}>
                      <ThemedText type="small" style={{ color: theme.textSecondary }}>
                        Nothing logged
                      </ThemedText>
                      {selectedDate === today ? (
                        <Button
                          mode="text"
                          compact
                          contentStyle={styles.textButton}
                          onPress={() => router.navigate('/fitness')}
                        >
                          Open today&apos;s plan
                        </Button>
                      ) : null}
                    </View>
                  ) : null}
                </Animated.View>
              </LayoutAnimationConfig>
            </View>
          ) : null}
        </View>

        {lifts.length ? (
          <View style={styles.section}>
            <SectionHeader title="Lifts" />
            <View style={styles.list}>
              {lifts.map((lift) => (
                <LiftRow key={lift.exerciseId} lift={lift} />
              ))}
            </View>
          </View>
        ) : null}

      </LayoutAnimationConfig>
    </Screen>
  );
}

function StatTiles({ streak, weekVolumeKg }: { streak: WeekStreak; weekVolumeKg: number }) {
  const theme = useTheme();
  const volume = wholeNumber.format(weekVolumeKg);
  const weeks = streak.current === 1 ? 'week' : 'weeks';

  return (
    <View style={styles.tiles}>
      {streak.best > 0 ? (
        <View
          accessible
          accessibilityLabel={`Week streak, ${streak.current} ${weeks}${streak.best > streak.current ? `, best ${streak.best}` : ''}`}
          style={[styles.tile, { backgroundColor: theme.card }]}
        >
          <ThemedText type="metric" numberOfLines={1} adjustsFontSizeToFit>
            {streak.current}
          </ThemedText>
          <ThemedText type="caption" style={{ color: theme.textSecondary }} numberOfLines={1}>
            Week streak
          </ThemedText>
          {streak.best > streak.current ? (
            <ThemedText type="caption" style={{ color: theme.textSecondary }} numberOfLines={1}>
              Best {streak.best}
            </ThemedText>
          ) : null}
        </View>
      ) : null}
      <View
        accessible
        accessibilityLabel={`This week, ${streak.thisWeek} of ${streak.goal} days`}
        style={[styles.tile, { backgroundColor: theme.card }]}
      >
        <ThemedText type="metric" numberOfLines={1} adjustsFontSizeToFit>
          {streak.thisWeek}/{streak.goal}
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            {' '}days
          </ThemedText>
        </ThemedText>
        <ThemedText type="caption" style={{ color: theme.textSecondary }} numberOfLines={1}>
          This week
        </ThemedText>
      </View>
      {weekVolumeKg > 0 ? (
        <View
          accessible
          accessibilityLabel={`Volume this week, ${volume} kilograms`}
          style={[styles.tile, { backgroundColor: theme.card }]}
        >
          <ThemedText type="metric" numberOfLines={1} adjustsFontSizeToFit>
            {volume}
            <ThemedText type="small" style={{ color: theme.textSecondary }}>
              {' '}kg
            </ThemedText>
          </ThemedText>
          <ThemedText type="caption" style={{ color: theme.textSecondary }} numberOfLines={1}>
            Volume
          </ThemedText>
        </View>
      ) : null}
    </View>
  );
}

function DayMeta({ summary }: { summary: DaySummary | undefined }) {
  const theme = useTheme();
  if (!summary) return null;
  const parts = [
    summary.scheduleDays.join(', '),
    summary.volumeKg > 0 ? `${wholeNumber.format(summary.volumeKg)} kg` : '',
  ].filter(Boolean);
  if (!parts.length) return null;
  return (
    <ThemedText type="caption" numberOfLines={1} style={[styles.centered, { color: theme.textSecondary }]}>
      {parts.join(' · ')}
    </ThemedText>
  );
}

function LiftRow({ lift }: { lift: ExerciseProgress }) {
  const theme = useTheme();
  const name = getCatalogExercise(lift.exerciseId)?.name ?? 'Exercise';
  const latest = formatWeight(lift.latestKg, lift.unit);
  const best = formatWeight(lift.bestKg, lift.unit);
  const showBest = lift.bestKg > lift.latestKg;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}, latest ${latest}${showBest ? `, best ${best}` : ', personal best'}`}
      accessibilityHint="Opens a form to log this lift"
      android_ripple={{ color: theme.separator }}
      onPress={() => router.push({ pathname: '/log-workout', params: { exerciseId: lift.exerciseId } } as Href)}
      style={({ pressed }) => [
        styles.liftRow,
        { backgroundColor: theme.card },
        pressed && process.env.EXPO_OS !== 'android' && styles.pressed,
      ]}
    >
      <View style={styles.flex}>
        <ThemedText type="smallBold" numberOfLines={1}>
          {name}
        </ThemedText>
        {showBest ? (
          <ThemedText type="caption" style={[styles.tabular, { color: theme.textSecondary }]} numberOfLines={1}>
            Best {best}
          </ThemedText>
        ) : null}
      </View>
      <LiftSparkline values={lift.sessions.slice(-SPARK_SESSIONS).map((session) => session.topKg)} color={theme.primary} />
      <ThemedText type="smallBold" style={[styles.tabular, styles.liftValue]} numberOfLines={1}>
        {latest}
      </ThemedText>
    </Pressable>
  );
}

function HistorySkeleton() {
  return (
    <View style={styles.root} accessible accessibilityLabel="Loading history">
      <View style={styles.tiles}>
        {[0, 1, 2].map((index) => (
          <View key={index} style={styles.flex}>
            <Skeleton height={76} radius={RADIUS} />
          </View>
        ))}
      </View>
      <Skeleton height={240} radius={RADIUS} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    alignSelf: 'stretch',
    gap: Spacing.three,
  },
  section: {
    gap: Spacing.two,
  },
  tiles: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  tile: {
    flex: 1,
    minWidth: 0,
    borderRadius: RADIUS,
    borderCurve: 'continuous',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + Spacing.one,
    gap: Spacing.half,
  },
  card: {
    borderRadius: RADIUS,
    borderCurve: 'continuous',
    paddingTop: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
    gap: Spacing.two,
  },
  detail: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Spacing.two,
    gap: Spacing.two,
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  detailTitle: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    gap: Spacing.half,
  },
  dayRows: {
    gap: Spacing.one,
    paddingBottom: Spacing.two,
  },
  nothing: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  list: {
    gap: Spacing.one,
  },
  liftRow: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderRadius: 12,
    borderCurve: 'continuous',
    overflow: 'hidden',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  liftValue: {
    minWidth: 64,
    textAlign: 'right',
  },
  empty: {
    alignItems: 'center',
    gap: Spacing.three,
    borderRadius: RADIUS,
    borderCurve: 'continuous',
    padding: Spacing.four,
  },
  iconButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    margin: 0,
  },
  flex: {
    flex: 1,
    minWidth: 0,
    gap: Spacing.half,
  },
  shrink: {
    flexShrink: 1,
  },
  centered: {
    textAlign: 'center',
  },
  textButton: {
    minHeight: 48,
  },
  selfStart: {
    alignSelf: 'flex-start',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  pressed: {
    opacity: 0.7,
  },
});
