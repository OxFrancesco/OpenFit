import { MetricTile } from './metric-tile';
import { ThemedText } from './themed-text';
import type { SleepSummary } from '@/lib/health-data';
import { SLEEP_CARD } from '@/lib/metric-catalog';

export function SleepCard({ sessions }: { sessions: SleepSummary[] }) {
  const pages = sessions.length
    ? sessions.map((session) => ({
        id: session.id,
        value: <ThemedText type="metric">{formatSleepDuration(session)}</ThemedText>,
        detail: [
          session.kind === 'nap' ? 'Nap' : 'Night',
          session.endTime ? formatDate(session.endTime) : null,
          session.deepMinutes ? `${formatMinutes(session.deepMinutes)} deep` : null,
          session.remMinutes ? `${formatMinutes(session.remMinutes)} REM` : null,
        ].filter(Boolean).join(' · '),
      }))
    : [{ id: 'empty', value: <ThemedText type="metric">--</ThemedText> }];
  const sources = [...new Set(sessions.flatMap((session) => session.sources ?? []))];
  return <MetricTile label="Sleep" icon={SLEEP_CARD.icon} glyph={SLEEP_CARD.glyph} pages={pages} pagerLabel="sleep session" sources={sources} />;
}

function formatSleepDuration(session: SleepSummary) {
  const raw = session.minutesAsleep ?? session.minutesInSleepPeriod;

  if (raw === null) {
    return '--';
  }

  return formatMinutes(raw);
}

function formatMinutes(value: number) {
  const minutes = Math.round(value);
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function formatDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}
