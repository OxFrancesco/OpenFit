import { expect, mock, test } from 'bun:test';
const state = { origins: ['example.health'], value: 0, requests: 0, allowed: true, sleep: false, background: false, exercise: false, granted: [], extra: [], records: {}, totals: {} };
mock.module('react-native-health-connect', () => ({
  SdkAvailabilityStatus: { SDK_AVAILABLE: 3 },
  ExerciseType: { OTHER_WORKOUT: 0, BIKING: 8, HIGH_INTENSITY_INTERVAL_TRAINING: 36, RUNNING_TREADMILL: 57, STRENGTH_TRAINING: 70 },
  getSdkStatus: async () => 3, initialize: async () => true,
  getGrantedPermissions: async () => state.allowed ? [{ accessType: 'read', recordType: 'Steps' },
    ...state.extra.map(recordType => ({ accessType: 'read', recordType })),
    ...(state.sleep ? [{accessType:'read',recordType:'SleepSession'}] : []),
    ...(state.exercise ? [{accessType:'read',recordType:'ExerciseSession'}, {accessType:'read',recordType:'ActiveCaloriesBurned'}, {accessType:'read',recordType:'Distance'}] : []),
    ...(state.background ? [{accessType:'read',recordType:'BackgroundAccessPermission'}] : [])] : [],
  aggregateGroupByPeriod: async (request) => state.periods ? state.periods(request) : [{ startTime: '2026-09-10T00:00:00', result: { dataOrigins: state.origins, COUNT_TOTAL: state.value } }],
  aggregateRecord: async ({ recordType }) => (state.requests += 1, 0) || (state.totals[recordType] ? state.totals[recordType] : recordType === 'Distance' ? { DISTANCE: { inKilometers: 5.2 }, dataOrigins: ['example.health'] } : { ACTIVE_CALORIES_TOTAL: { inKilocalories: 310 }, dataOrigins: ['example.health'] }),
  readRecords: async (type, options) => ((state.requests += 1) && { records: state.records[type] ? state.records[type]
    : type === 'SleepSession' && Date.parse(options.timeRangeFilter.startTime) <= Date.parse('2026-09-09T23:00:00Z') ? [{startTime:'2026-09-09T23:00:00Z',endTime:'2026-09-10T08:00:00Z'}]
    : type === 'ExerciseSession' ? [{ startTime: '2026-09-10T07:00:00Z', endTime: '2026-09-10T07:45:00Z', exerciseType: 57, metadata: { id: 'w1' } }, { startTime: '2026-09-10T18:00:00Z', endTime: '2026-09-10T18:30:00Z', exerciseType: 36, title: 'Evening HIIT' }]
    : [] }),
  requestPermission: async (requested) => { state.granted = requested; return requested.filter(p => p.recordType === 'BackgroundAccessPermission'); }, openHealthConnectSettings() {},
}));
const { readDeviceHealth, requestDeviceHealth, canReadDeviceHealthInBackground } = await import('./device-health.android');

test('background access alone does not count as granting health data', async () => {
  await expect(requestDeviceHealth()).rejects.toThrow('No health permissions');
  expect(state.granted.some(p => p.recordType === 'BackgroundAccessPermission')).toBe(true);
  expect(state.granted.some(p => p.recordType === 'Steps')).toBe(true);
});

test('background reads are only possible once Health Connect grants them', async () => {
  expect(await canReadDeviceHealthInBackground()).toBe(false);
  state.background = true;
  expect(await canReadDeviceHealthInBackground()).toBe(true);
  state.background = false;
});

test('workouts get readable names, per-session calories and distance', async () => {
  state.exercise = true;
  const { exercises } = await readDeviceHealth([], new Date('2026-09-10T00:00:00Z'), new Date('2026-09-10T23:00:00Z'));
  expect(exercises.map(e => e.name)).toEqual(['Evening HIIT', 'Treadmill run']);
  expect(exercises[1]).toMatchObject({ id: 'w1', activeMinutes: 45, caloriesKcal: 310, distanceKm: 5.2 });
  state.exercise = false;
});
test('Health Connect distinguishes aggregate zero, absent data, and denied permission', async () => {
  const read = async () => (await readDeviceHealth(['steps'], new Date('2026-09-10T00:00:00Z'), new Date('2026-09-10T12:00:00Z'))).metrics[0];
  expect((await read()).value).toBe(0);
  state.origins = [];
  expect((await read()).value).toBeNull();
  state.allowed = false;
  expect((await read()).error).toContain('Allow this data type');
});

test('today fetches overnight sleep records that started before midnight', async () => {
  state.allowed = true;
  state.sleep = true;
  const result = await readDeviceHealth([], new Date('2026-09-10T00:00:00Z'), new Date('2026-09-10T12:00:00Z'));
  expect(result.sleepSessions).toHaveLength(1);
  expect(result.sleepSessions[0].minutesInSleepPeriod).toBe(540);
  state.sleep = false;
});

const sample = (dataOrigin, time, heartRateVariabilityMillis) => ({ time, heartRateVariabilityMillis, metadata: { dataOrigin } });
const range = [new Date('2026-09-08T00:00:00Z'), new Date('2026-09-10T23:00:00Z')];

test('readings use the app that covers most days instead of averaging two devices', async () => {
  state.extra = ['HeartRateVariabilityRmssd'];
  state.records = { HeartRateVariabilityRmssd: [sample('com.ouraring.oura', '2026-09-08T12:00:00Z', 50), sample('com.ouraring.oura', '2026-09-09T12:00:00Z', 52), sample('fi.polar.polarflow', '2026-09-09T12:00:00Z', 80)] };
  expect((await readDeviceHealth(['daily-heart-rate-variability'], ...range)).metrics[0]).toMatchObject({ value: 51, sources: ['Oura'] });
  state.extra = []; state.records = {};
});

test('a daily average is read again for one app when two apps recorded it', async () => {
  state.extra = ['RestingHeartRate'];
  state.periods = ({ dataOriginFilter }) => ['2026-09-08T00:00:00', '2026-09-09T00:00:00'].map((startTime, i) => ({ startTime,
    result: dataOriginFilter ? { BPM_AVG: 50, dataOrigins: dataOriginFilter } : { BPM_AVG: 65, dataOrigins: i ? ['com.ouraring.oura'] : ['fi.polar.polarflow', 'com.ouraring.oura'] } }));
  expect((await readDeviceHealth(['daily-resting-heart-rate'], ...range)).metrics[0]).toMatchObject({ value: 50, sources: ['Oura'] });
  state.extra = []; state.periods = undefined;
});

test('blood pressure and overnight skin temperature changes are read', async () => {
  state.extra = ['BloodPressure', 'SkinTemperature'];
  const metadata = { dataOrigin: 'com.withings.wiscale2' };
  state.records = { BloodPressure: [{ time: '2026-09-09T12:00:00Z', systolic: { inMillimetersOfMercury: 120 }, diastolic: { inMillimetersOfMercury: 78 }, metadata }],
    SkinTemperature: [{ startTime: '2026-09-09T00:00:00Z', endTime: '2026-09-09T08:00:00Z', metadata, deltas: [{ time: '2026-09-09T12:00:00Z', delta: { inCelsius: -0.2 } }, { time: '2026-09-09T13:00:00Z', delta: { inCelsius: 0.4 } }] }] };
  const { metrics } = await readDeviceHealth(['blood-pressure-systolic', 'blood-pressure-diastolic', 'skin-temperature'], ...range);
  expect(metrics.map(m => m.value)).toEqual([120, 78, expect.closeTo(0.1)]);
  expect(metrics[0].sources).toEqual(['Withings']);
  state.extra = []; state.records = {};
});

test('a workout names its app, has heart rate and falls back to total calories', async () => {
  state.extra = ['ExerciseSession', 'TotalCaloriesBurned', 'HeartRate'];
  state.records = { ExerciseSession: [{ startTime: '2026-09-10T07:00:00Z', endTime: '2026-09-10T07:45:00Z', exerciseType: 57, metadata: { id: 'w1', dataOrigin: 'com.fitbit.FitbitMobile' } }] };
  state.totals = { TotalCaloriesBurned: { ENERGY_TOTAL: { inKilocalories: 420 }, dataOrigins: ['x'] }, HeartRate: { BPM_AVG: 140, BPM_MAX: 171, dataOrigins: ['x'] } };
  const { exercises } = await readDeviceHealth([], ...range);
  expect(exercises[0]).toMatchObject({ caloriesKcal: 420, avgHeartRate: 140, maxHeartRate: 171, distanceKm: null, sources: ['Google Health (Fitbit)'] });
});

test('a list of workouts takes one request, and details are read once per finished workout', async () => {
  const { readWorkoutDetails, forgetWorkoutDetails } = await import('./device-health.android');
  forgetWorkoutDetails();
  const range = [new Date('2026-08-12T00:00:00Z'), new Date('2026-09-10T23:00:00Z')];
  state.allowed = true; state.exercise = true; state.extra = []; state.requests = 0;
  state.records.ExerciseSession = Array.from({ length: 40 }, (_, i) => {
    const start = Date.parse('2026-08-12T07:00:00Z') + i * 17 * 3_600_000;
    return { startTime: new Date(start).toISOString(), endTime: new Date(start + 2_700_000).toISOString(), exerciseType: 57, metadata: { id: `w${i}`, dataOrigin: 'example.health' } };
  });
  const { exercises } = await readDeviceHealth([], ...range, { workouts: 'list', sleep: false });
  expect(exercises).toHaveLength(40);
  expect(exercises[0]).toMatchObject({ name: 'Treadmill run', activeMinutes: 45, caloriesKcal: null });
  expect(state.requests).toBe(1);
  expect((await readWorkoutDetails(exercises.slice(0, 1)))[0]).toMatchObject({ caloriesKcal: 310, distanceKm: 5.2 });
  const once = state.requests;
  expect(once).toBe(3); // The list, then calories and distance.
  await readWorkoutDetails(exercises.slice(0, 1));
  expect(state.requests).toBe(once);
  // Another app's workout keeps what it already knows.
  expect((await readWorkoutDetails([{ ...exercises[0], caloriesKcal: 500 }]))[0].caloriesKcal).toBe(500);
  state.requests = 0;
  expect((await readDeviceHealth([], ...range, { workouts: 'none', sleep: false })).exercises).toEqual([]);
  expect(state.requests).toBe(0);
  delete state.records.ExerciseSession; state.exercise = false;
});
