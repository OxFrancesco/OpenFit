import { expect, test } from 'bun:test';
import { heatmapWeeks, moveToDay, summarizeDays } from './training-stats';

test('a workout from a watch marks its day on the calendar without changing lifting totals', () => {
  const now = new Date(2026, 8, 10, 20);
  const run = { id: 'polar:1', name: 'Run', type: 'running', startTime: new Date(2026, 8, 9, 23, 30).toISOString(), endTime: new Date(2026, 8, 10, 0, 30).toISOString(), activeMinutes: 60, caloriesKcal: null, distanceKm: 10, steps: null };
  const days = summarizeDays([], [], [run, { ...run, id: 'no-time', startTime: undefined }]);
  expect([...days.keys()]).toEqual(['2026-09-09']);
  expect(days.get('2026-09-09')).toMatchObject({ volumeKg: 0, sets: 0, activities: [{ id: 'polar:1' }] });
  const cells = heatmapWeeks(days, 1, now)[0].cells;
  expect(cells.find((cell) => cell.date === '2026-09-09').level).toBeGreaterThan(0);
});

test('backdating keeps the time of day and never lands in the future', () => {
  const now = new Date(2026, 8, 10, 9);
  expect(new Date(moveToDay(new Date(2026, 8, 10, 8, 15), '2026-09-03', now))).toEqual(new Date(2026, 8, 3, 8, 15));
  expect(new Date(moveToDay(new Date(2026, 8, 3, 22), '2026-09-10', now))).toEqual(now);
});
