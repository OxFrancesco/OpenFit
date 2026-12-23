import { expect, test } from 'bun:test';
import { redirectWorkoutLink } from './workout-links';

test('shortcuts and widgets made for the old Workouts screen still open the right place', () => {
  expect(redirectWorkoutLink('fitty://fitness?section=history')).toBe('/history');
  expect(redirectWorkoutLink('/fitness?section=history&date=2026-12-01')).toBe('/history?date=2026-12-01');
  expect(redirectWorkoutLink('fitty:///fitness?section=exercises&date=nonsense')).toBe('/exercises');
  expect(redirectWorkoutLink('fitty://fitness?section=today')).toBeNull();
  expect(redirectWorkoutLink('/workout-schedule?create=1')).toBeNull();
  expect(redirectWorkoutLink('fitty://history?section=plans')).toBeNull();
});
