import { useCallback, useEffect, useRef, useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import { BleManager, State, type Subscription } from 'react-native-ble-plx';

import {
  bytesFromBase64,
  HEART_RATE_MEASUREMENT,
  HEART_RATE_SERVICE,
  parseHeartRateMeasurement,
  type HeartRateMeasurement,
} from '@/lib/heart-rate-sensor';

const SCAN_MS = 20_000;
const RECONNECT_MS = 3_000;
const STATE_TIMEOUT_MS = 5_000;

export type Sensor = { id: string; name: string };
export type SensorStatus = 'idle' | 'scanning' | 'connecting' | 'connected' | 'reconnecting';

const sensorName = (device: { name: string | null; localName?: string | null }) =>
  device.name ?? device.localName ?? 'Heart-rate sensor';

async function requestPermission() {
  if (Platform.OS !== 'android') return true;
  const { PERMISSIONS, RESULTS } = PermissionsAndroid;
  // Android 11 and older treat a Bluetooth search as a location request.
  const wanted =
    Number(Platform.Version) >= 31
      ? [PERMISSIONS.BLUETOOTH_SCAN, PERMISSIONS.BLUETOOTH_CONNECT]
      : [PERMISSIONS.ACCESS_FINE_LOCATION];
  const result = await PermissionsAndroid.requestMultiple(wanted);
  return wanted.every((permission) => result[permission] === RESULTS.GRANTED);
}

function permissionMessage() {
  if (Platform.OS === 'android' && Number(Platform.Version) < 31)
    return 'On this Android version, finding Bluetooth sensors needs location permission. OpenFit does not read your location.';
  return 'Allow Bluetooth for OpenFit in system settings to find sensors.';
}

/** iOS reports `Unknown` for a moment after start. */
async function readyState(manager: BleManager) {
  const current = await manager.state();
  if (current !== State.Unknown && current !== State.Resetting) return current;
  return new Promise<State>((resolve) => {
    const timeout = setTimeout(() => finish(current), STATE_TIMEOUT_MS);
    const subscription = manager.onStateChange((next) => {
      if (next !== State.Unknown && next !== State.Resetting) finish(next);
    });
    function finish(state: State) {
      clearTimeout(timeout);
      subscription.remove();
      resolve(state);
    }
  });
}

function stateMessage(state: State) {
  if (state === State.PoweredOff) return 'Turn on Bluetooth, then search again.';
  if (state === State.Unauthorized) return permissionMessage();
  if (state === State.Unsupported) return 'This device does not support Bluetooth sensors.';
  return 'Bluetooth is not ready yet. Search again in a moment.';
}

const errorText = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/** Finds a standard Bluetooth heart-rate sensor and streams its readings, reconnecting when it drops out. */
export function useHeartRateSensor(onReading: (reading: HeartRateMeasurement) => void) {
  const [status, setStatus] = useState<SensorStatus>('idle');
  const [sensors, setSensors] = useState<Sensor[]>([]);
  const [sensor, setSensor] = useState<Sensor | null>(null);
  const [error, setError] = useState<string | null>(null);
  const manager = useRef<BleManager | null>(null);
  const subscriptions = useRef<Subscription[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Changes whenever the user picks, leaves or searches, so late callbacks of the previous choice are ignored. */
  const session = useRef(0);
  const listener = useRef(onReading);
  useEffect(() => {
    listener.current = onReading;
  }, [onReading]);

  const release = useCallback(() => {
    session.current += 1;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    for (const subscription of subscriptions.current) subscription.remove();
    subscriptions.current = [];
    return session.current;
  }, []);

  useEffect(
    () => () => {
      release();
      // Destroying the manager also stops a search and closes the connection.
      void manager.current?.destroy().catch(() => undefined);
      manager.current = null;
    },
    [release]
  );

  const stopScan = useCallback(() => {
    void manager.current?.stopDeviceScan();
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setStatus((current) => (current === 'scanning' ? 'idle' : current));
  }, []);

  const scan = useCallback(async () => {
    const id = release();
    setError(null);
    setSensors([]);
    setSensor(null);
    setStatus('scanning');
    const fail = (message: string) => {
      if (session.current !== id) return;
      setStatus('idle');
      setError(message);
    };
    try {
      if (!(await requestPermission())) return fail(permissionMessage());
      const ble = (manager.current ??= new BleManager());
      const state = await readyState(ble);
      if (session.current !== id) return;
      if (state !== State.PoweredOn) return fail(stateMessage(state));
      const add = (device: { id: string; name: string | null; localName?: string | null }) => {
        if (session.current !== id) return;
        setSensors((current) =>
          current.some((item) => item.id === device.id) ? current : [...current, { id: device.id, name: sensorName(device) }]
        );
      };
      // A strap already paired with another app on this phone does not advertise, but can be shared.
      for (const device of await ble.connectedDevices([HEART_RATE_SERVICE])) add(device);
      if (session.current !== id) return;
      await ble.startDeviceScan([HEART_RATE_SERVICE], null, (cause, device) => {
        if (cause) fail(cause.message);
        else if (device) add(device);
      });
      timer.current = setTimeout(stopScan, SCAN_MS);
    } catch (cause) {
      fail(errorText(cause));
    }
  }, [release, stopScan]);

  const connect = useCallback(
    async (target: Sensor) => {
      const ble = manager.current;
      if (!ble) return;
      const id = release();
      void ble.stopDeviceScan();
      setError(null);
      setSensor(target);
      setStatus('connecting');

      const open = async (first: boolean) => {
        try {
          const device = await ble.connectToDevice(target.id, { timeout: 15_000 });
          if (session.current !== id) {
            await ble.cancelDeviceConnection(target.id).catch(() => undefined);
            return;
          }
          await device.discoverAllServicesAndCharacteristics();
          if (session.current !== id) return;
          let lost = false;
          const reconnect = () => {
            if (lost || session.current !== id) return;
            lost = true;
            for (const subscription of subscriptions.current) subscription.remove();
            subscriptions.current = [];
            setStatus('reconnecting');
            timer.current = setTimeout(() => void open(false), RECONNECT_MS);
          };
          subscriptions.current.push(
            ble.onDeviceDisconnected(target.id, reconnect),
            device.monitorCharacteristicForService(HEART_RATE_SERVICE, HEART_RATE_MEASUREMENT, (cause, characteristic) => {
              if (session.current !== id) return;
              if (cause) {
                void ble.cancelDeviceConnection(target.id).catch(() => undefined);
                reconnect();
                return;
              }
              const reading = characteristic?.value ? parseHeartRateMeasurement(bytesFromBase64(characteristic.value)) : null;
              if (reading) listener.current(reading);
            })
          );
          setStatus('connected');
        } catch (cause) {
          if (session.current !== id) return;
          if (first) {
            await ble.cancelDeviceConnection(target.id).catch(() => undefined);
            setSensor(null);
            setStatus('idle');
            setError(`Could not connect to ${target.name}. ${errorText(cause)}`);
            return;
          }
          timer.current = setTimeout(() => void open(false), RECONNECT_MS);
        }
      };
      await open(true);
    },
    [release]
  );

  const disconnect = useCallback(() => {
    release();
    if (sensor) void manager.current?.cancelDeviceConnection(sensor.id).catch(() => undefined);
    setSensor(null);
    setSensors([]);
    setStatus('idle');
  }, [release, sensor]);

  return { status, sensors, sensor, error, scan, stopScan, connect, disconnect };
}
