import { Platform } from 'react-native';
import { DAY_METRICS } from '../../shared/wearables';

const FROM_WEARABLES = new Set<string>(DAY_METRICS);
const DEVICE = new Set(['nutrition-log', 'hydration-log', 'core-body-temperature', 'blood-glucose', 'sleep']);
/** Apple Health has no elevation total or skin temperature change, so on iPhone these need a connected provider. */
const NOT_ON_IPHONE = new Set(['altitude', 'skin-temperature']);

/** Whether this platform's health store has the metric, leaving connected providers aside. */
export function deviceProvidesMetric(id: string) {
  if (id === 'recovery-score') return false;
  return (FROM_WEARABLES.has(id) || DEVICE.has(id)) && !(Platform.OS === 'ios' && NOT_ON_IPHONE.has(id));
}

export function supportsHealthMetric(id: string) {
  return FROM_WEARABLES.has(id) || DEVICE.has(id);
}
