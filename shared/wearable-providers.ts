/**
 * What OpenFit knows about each account it can connect to. The app, the API
 * routes and the worker all read this list. To add a brand: add an entry here
 * and a module in `workers/health-agent/src/providers`.
 */

export type ProviderAccess =
  /** Anyone can register an app; the server only needs the client id and secret. */
  | 'credentials'
  /** The user pastes a key from their own account. Off unless the server enables it. */
  | 'personal-key'
  /** The company must approve OpenFit first. */
  | 'approval';

export type ProviderInfo = {
  name: string;
  access: ProviderAccess;
  /** What a sync imports, in the user's words. Empty when nothing is imported yet. */
  imports: string;
  note?: string;
  infoUrl: string;
  /** Where the server owner registers OpenFit. */
  registerUrl: string;
  /** Exact address users are sent to. Checked before redirecting. Omitted when it comes from the server settings. */
  authorizationUrl?: string;
  /** False when the provider's terms forbid giving its data to an AI service, or OpenFit has not confirmed that they allow it. Such data stays out of the AI export. */
  aiExport: boolean;
  /** Delete imported records this many days after they were last fetched, when the provider forbids keeping copies. */
  keepDays?: number;
};

export const CLOUD_PROVIDER_IDS = [
  'oura',
  'whoop',
  'withings',
  'polar',
  'wahoo',
  'garmin-personal',
  'garmin',
  'strava',
] as const;
export type CloudProviderId = (typeof CLOUD_PROVIDER_IDS)[number];

export const CLOUD_PROVIDERS: Record<CloudProviderId, ProviderInfo> = {
  oura: {
    name: 'Oura',
    access: 'credentials',
    imports: 'Sleep, readiness, HRV, resting heart rate, activity and workouts',
    note: 'Needs an active Oura membership.',
    infoUrl: 'https://cloud.ouraring.com/v2/docs',
    registerUrl: 'https://cloud.ouraring.com/oauth/applications',
    authorizationUrl: 'https://cloud.ouraring.com/oauth/authorize',
    aiExport: false,
  },
  whoop: {
    name: 'WHOOP',
    access: 'credentials',
    imports: 'Recovery, sleep, HRV, resting heart rate, energy and workouts',
    infoUrl: 'https://developer.whoop.com/docs/introduction',
    registerUrl: 'https://developer-dashboard.whoop.com',
    authorizationUrl: 'https://api.prod.whoop.com/oauth/oauth2/auth',
    aiExport: false,
    keepDays: 1,
  },
  withings: {
    name: 'Withings',
    access: 'credentials',
    imports: 'Weight, body fat, blood pressure, sleep, steps and workouts',
    note: 'Withings accounts created after 12 October 2026 need Withings+.',
    infoUrl: 'https://developer.withings.com/api-reference',
    registerUrl: 'https://developer.withings.com/dashboard/',
    authorizationUrl: 'https://account.withings.com/oauth2_user/authorize2',
    aiExport: false,
  },
  polar: {
    name: 'Polar',
    access: 'credentials',
    imports: 'Workouts, sleep, HRV, steps and calories',
    note: 'Workouts appear from the day you connect. Data from Polar.',
    infoUrl: 'https://www.polar.com/accesslink-api/',
    registerUrl: 'https://admin.polaraccesslink.com',
    authorizationUrl: 'https://flow.polar.com/oauth2/authorization',
    aiExport: true,
  },
  wahoo: {
    name: 'Wahoo',
    access: 'credentials',
    imports: 'Workouts with distance, heart rate and calories',
    infoUrl: 'https://cloud-api.wahooligan.com/',
    registerUrl: 'https://developers.wahooligan.com',
    authorizationUrl: 'https://api.wahooligan.com/oauth/authorize',
    aiExport: false,
  },
  'garmin-personal': {
    name: 'Garmin (personal key)',
    access: 'personal-key',
    imports: 'Workouts, sleep, HRV, resting heart rate, steps, calories and weight',
    note: 'For your own Garmin data and non-commercial use only.',
    infoUrl: 'https://developer.garmin.com/gc-developer-program/personal/personal-faq/',
    registerUrl: 'https://connect.garmin.com/app/settings/personalApiToken',
    aiExport: true,
  },
  garmin: {
    name: 'Garmin Connect',
    access: 'approval',
    imports: '',
    note: 'Garmin must approve OpenFit first. Until then, use Health Connect, Apple Health or a FIT file.',
    infoUrl: 'https://developer.garmin.com/gc-developer-program/',
    registerUrl: 'https://www.garmin.com/en-US/forms/StarterGarminConnectDeveloperAccess/',
    aiExport: false,
  },
  strava: {
    name: 'Strava',
    access: 'approval',
    imports: '',
    note: "Strava's API terms don't allow a combined training log. Use Health Connect, Apple Health or a file export.",
    infoUrl: 'https://www.strava.com/legal/api_policy',
    registerUrl: 'https://www.strava.com/settings/api',
    authorizationUrl: 'https://www.strava.com/oauth/authorize',
    aiExport: false,
  },
};

export function isCloudProviderId(value: unknown): value is CloudProviderId {
  return (CLOUD_PROVIDER_IDS as readonly unknown[]).includes(value);
}

const LOCAL_SOURCE_NAMES: Record<string, string> = { file: 'File', bluetooth: 'Bluetooth' };

export function sourceName(source: string) {
  return LOCAL_SOURCE_NAMES[source] ?? (source.startsWith('garmin') ? 'Garmin' : isCloudProviderId(source) ? CLOUD_PROVIDERS[source].name : source);
}

/** The longest range one sync may ask for. */
export const MAX_SYNC_DAYS = 32;
