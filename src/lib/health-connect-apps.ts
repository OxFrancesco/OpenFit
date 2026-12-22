/** App names for the packages that write to Health Connect. Android gives apps only the package name. */
const APPS: Record<string, string> = {
  'com.garmin.android.apps.connectmobile': 'Garmin Connect',
  'com.fitbit.FitbitMobile': 'Google Health (Fitbit)',
  'com.google.android.apps.fitness': 'Google Fit',
  'com.sec.android.app.shealth': 'Samsung Health',
  'com.ouraring.oura': 'Oura',
  'com.whoop.android': 'WHOOP',
  'com.withings.wiscale2': 'Withings',
  'fi.polar.polarflow': 'Polar Flow',
  'com.stt.android.suunto': 'Suunto',
  'com.yf.smart.coros.dist': 'COROS',
  'com.huami.watch.hmwatchmanager': 'Zepp',
  'com.xiaomi.hm.health': 'Zepp Life',
  'com.xiaomi.wearable': 'Mi Fitness',
  'com.huawei.health': 'Huawei Health',
  'com.wahoofitness.fitness': 'Wahoo',
  'com.ultrahuman.android': 'Ultrahuman',
  'com.gdjztech.ringconn': 'RingConn',
  'com.strava': 'Strava',
  'com.onepeloton.callisto': 'Peloton',
  'com.heytap.health.international': 'OHealth',
  'com.nothing.smartcenter': 'Nothing X',
};

/** Steps counted by the phone itself. */
const PHONE = /^(android$|com\.android\.healthconnect\.phone\.)/;

export function healthAppName(packageName: string | undefined | null) {
  if (!packageName) return null;
  if (PHONE.test(packageName)) return 'This phone';
  return APPS[packageName] ?? packageName;
}

export function healthAppNames(packages: readonly (string | undefined | null)[]) {
  return [...new Set(packages.map(healthAppName).filter((name): name is string => name !== null))];
}
