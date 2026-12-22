import { unregisterWidgetRefresh } from './background-refresh';
import { loadDashboardPrefs } from './dashboard-prefs';
import { clearSnapshotCache } from './health-cache';
import { disconnectDeviceHealth } from './health-source';
import { clearStoredToken } from './token-store';
import { forgetCloudProviders } from './wearable-sync';
import { emptyWidgetData } from './widget-data';
import { syncWidgets } from './widget-sync';

/** Stops reading this phone's health store. Connected accounts and imported files stay. */
export async function disconnectPhoneHealth() {
  await disconnectDeviceHealth();
  clearSnapshotCache();
  await syncWidgets(emptyWidgetData(await loadDashboardPrefs()));
  await unregisterWidgetRefresh();
}

/** For sign-out: nothing that belongs to the account may stay readable on the device. */
export async function clearHealthSession() {
  await forgetCloudProviders();
  await clearStoredToken();
  await disconnectPhoneHealth();
}
