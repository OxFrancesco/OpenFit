import { XMLParser } from 'fast-xml-parser';
import { gunzipSync, strFromU8, unzipSync } from 'fflate';

import { parseFit } from '@/lib/fit-file';
import { readableLabel, reading, sportFromLabel, type WearableActivity } from '../../shared/wearables';

/**
 * Reads workouts exported from any brand: FIT, TCX and GPX files, the same
 * files gzipped (Strava's export) and ZIP archives of them (Garmin Connect's
 * "Export file" and bulk exports). Everything happens on the device.
 */

export const FILE_SOURCE = 'file';
export const MAX_IMPORT_BYTES = 100 * 1024 * 1024;
const MAX_ENTRY_BYTES = 60 * 1024 * 1024;
const MAX_ARCHIVE_FILES = 2_000;
const MAX_UNPACKED_BYTES = 300 * 1024 * 1024;

export type ActivityFileResult = { activities: WearableActivity[]; failed: { name: string; reason: string }[] };

type XmlNode = Record<string, unknown>;

export function readActivityFile(name: string, bytes: Uint8Array): ActivityFileResult {
  if (bytes.length > MAX_IMPORT_BYTES) return { activities: [], failed: [{ name, reason: 'The file is larger than 100 MB.' }] };
  const result: ActivityFileResult = { activities: [], failed: [] };
  const read = (entryName: string, data: Uint8Array) => {
    try {
      const activities = parseOne(entryName, data);
      if (activities.length) result.activities.push(...activities);
      else result.failed.push({ name: entryName, reason: 'It contains no workout.' });
    } catch (cause) {
      result.failed.push({ name: entryName, reason: cause instanceof Error ? cause.message : 'It could not be read.' });
    }
  };

  if (isZip(bytes)) {
    let count = 0;
    let total = 0;
    let skipped = false;
    let entries: Record<string, Uint8Array>;
    try {
      entries = unzipSync(bytes, {
        filter: (file) => {
          if (!/\.(fit|tcx|gpx)(\.gz)?$/i.test(file.name)) return false;
          count += 1;
          total += file.originalSize;
          const fits = count <= MAX_ARCHIVE_FILES && file.originalSize <= MAX_ENTRY_BYTES && total <= MAX_UNPACKED_BYTES;
          skipped ||= !fits;
          return fits;
        },
      });
    } catch {
      return { activities: [], failed: [{ name, reason: 'The ZIP archive is damaged.' }] };
    }
    for (const [entryName, data] of Object.entries(entries)) read(entryName, data);
    if (skipped) result.failed.push({ name, reason: 'The archive is too large to import at once, so some files were skipped.' });
    else if (!count) result.failed.push({ name, reason: 'The archive has no FIT, TCX or GPX files.' });
  } else {
    read(name, bytes);
  }
  result.activities = [...new Map(result.activities.map((activity) => [activity.id, activity])).values()];
  return result;
}

function isZip(bytes: Uint8Array) {
  return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

function parseOne(name: string, input: Uint8Array): WearableActivity[] {
  let bytes = input;
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    // The gzip trailer holds the unpacked size; check it before allocating.
    const size = new DataView(bytes.buffer, bytes.byteOffset + bytes.length - 4, 4).getUint32(0, true);
    if (size > MAX_ENTRY_BYTES) throw new Error('It is too large.');
    bytes = gunzipSync(bytes);
  }
  if (strFromU8(bytes.subarray(8, 12), true) === '.FIT') return parseFit(bytes);
  const text = strFromU8(bytes).replace(/^\uFEFF/, '').trimStart();
  if (!text.startsWith('<')) throw new Error('It is not a FIT, TCX or GPX file.');
  if (/<!DOCTYPE/i.test(text.slice(0, 2_000))) throw new Error('It uses an XML feature OpenFit does not accept.');
  const root = xml.parse(text) as XmlNode;
  if (root.TrainingCenterDatabase) return parseTcx(node(root.TrainingCenterDatabase));
  if (root.gpx) return parseGpx(node(root.gpx), fileTitle(name));
  throw new Error('It is not a FIT, TCX or GPX file.');
}

const LISTS = new Set(['Activity', 'Lap', 'Track', 'Trackpoint', 'trk', 'trkseg', 'trkpt']);
const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  removeNSPrefix: true,
  parseTagValue: false,
  isArray: (tag) => LISTS.has(tag),
});

const node = (value: unknown): XmlNode => (value && typeof value === 'object' && !Array.isArray(value) ? (value as XmlNode) : {});
const nodes = (value: unknown): XmlNode[] => (Array.isArray(value) ? value.map(node) : []);
const text = (value: unknown): string | null => {
  const raw = value && typeof value === 'object' ? (value as XmlNode)['#text'] : value;
  return typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, 200) : null;
};
const fileTitle = (name: string) => name.split('/').pop()?.replace(/\.(fit|tcx|gpx)(\.gz)?$/i, '').replace(/[_-]+/g, ' ').trim() || 'Workout';
const average = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
const maximum = (values: number[]) => values.reduce<number | null>((best, value) => (best === null || value > best ? value : best), null);
const total = (values: (number | null)[]) => {
  const known = values.filter((value): value is number => value !== null);
  return known.length ? known.reduce((sum, value) => sum + value, 0) : null;
};
const round = (value: number | null) => (value === null ? null : Math.round(value));

/** Climb above a 3 m threshold, which keeps GPS noise from adding up. */
export function elevationGain(altitudes: readonly number[]) {
  if (altitudes.length < 2) return null;
  let gain = 0;
  let reference = altitudes[0];
  for (const altitude of altitudes) {
    if (altitude - reference >= 3) {
      gain += altitude - reference;
      reference = altitude;
    } else if (altitude < reference) reference = altitude;
  }
  return gain;
}

function parseTcx(root: XmlNode): WearableActivity[] {
  return nodes(node(root.Activities).Activity).flatMap((activity): WearableActivity[] => {
    const laps = nodes(activity.Lap);
    const points = laps.flatMap((lap) => nodes(lap.Track).flatMap((track) => nodes(track.Trackpoint)));
    const times = points.map((point) => Date.parse(text(point.Time) ?? '')).filter(Number.isFinite);
    const started = Date.parse(text(laps[0]?.['@StartTime']) ?? text(activity.Id) ?? '');
    const start = Number.isFinite(started) ? started : times[0];
    if (start === undefined || !Number.isFinite(start)) return [];
    const activeSeconds = total(laps.map((lap) => reading(text(lap.TotalTimeSeconds))));
    const lastLap = Date.parse(text(laps.at(-1)?.['@StartTime']) ?? '');
    const lastLapEnd = lastLap + (reading(text(laps.at(-1)?.TotalTimeSeconds)) ?? 0) * 1000;
    const end = Math.max(start, times.at(-1) ?? 0, Number.isFinite(lastLapEnd) ? lastLapEnd : 0);
    const label = text(activity['@Sport']);
    const creator = text(node(activity.Creator).Name);
    // Laps carry averages; weight them by time so a short lap does not skew the result.
    const lapRates = laps.flatMap((lap) => {
      const rate = reading(text(node(lap.AverageHeartRateBpm).Value));
      return rate === null ? [] : [{ rate, seconds: reading(text(lap.TotalTimeSeconds)) ?? 1 }];
    });
    const lapSeconds = lapRates.reduce((sum, lap) => sum + lap.seconds, 0);
    const rates = points.flatMap((point) => reading(text(node(point.HeartRateBpm).Value)) ?? []);
    return [{
      kind: 'activity',
      id: new Date(start).toISOString(),
      source: FILE_SOURCE,
      device: creator,
      name: label && label !== 'Other' ? readableLabel(label) : text(activity.Notes)?.split('\n')[0].slice(0, 80) ?? 'Workout',
      sport: sportFromLabel(label),
      startTime: new Date(start).toISOString(),
      endTime: new Date(end).toISOString(),
      activeSeconds: round(activeSeconds),
      distanceM: total(laps.map((lap) => reading(text(lap.DistanceMeters)))),
      caloriesKcal: total(laps.map((lap) => reading(text(lap.Calories)))),
      avgHeartRate: round(lapRates.length ? lapRates.reduce((sum, lap) => sum + lap.rate * lap.seconds, 0) / lapSeconds : average(rates)),
      maxHeartRate: maximum([...laps.flatMap((lap) => reading(text(node(lap.MaximumHeartRateBpm).Value)) ?? []), ...rates]),
      elevationGainM: round(elevationGain(points.flatMap((point) => reading(text(point.AltitudeMeters), -500) ?? []))),
      steps: null,
    }];
  });
}

function parseGpx(root: XmlNode, title: string): WearableActivity[] {
  return nodes(root.trk).flatMap((track): WearableActivity[] => {
    const segments = nodes(track.trkseg).map((segment) => nodes(segment.trkpt));
    const points = segments.flat();
    const times = points.map((point) => Date.parse(text(point.time) ?? '')).filter(Number.isFinite);
    if (times.length < 2) return [];
    const [start, end] = range(times);
    let distance = 0;
    let active = 0;
    for (const segment of segments) {
      for (let index = 1; index < segment.length; index += 1) distance += metresBetween(segment[index - 1], segment[index]);
      const segmentTimes = segment.map((point) => Date.parse(text(point.time) ?? '')).filter(Number.isFinite);
      if (segmentTimes.length > 1) active += segmentTimes[segmentTimes.length - 1] - segmentTimes[0];
    }
    const rates = points.flatMap((point) => reading(text(node(node(point.extensions).TrackPointExtension).hr)) ?? []);
    const label = text(track.type);
    // Strava used to write numeric sport codes here.
    const sportLabel = label && !/^\d+$/.test(label) ? label : text(track.name);
    return [{
      kind: 'activity',
      id: new Date(start).toISOString(),
      source: FILE_SOURCE,
      device: text(root['@creator']),
      name: text(track.name) ?? title,
      sport: sportFromLabel(sportLabel),
      startTime: new Date(start).toISOString(),
      endTime: new Date(end).toISOString(),
      activeSeconds: active > 0 ? Math.round(active / 1000) : null,
      distanceM: distance > 0 ? Math.round(distance) : null,
      caloriesKcal: null,
      avgHeartRate: round(average(rates)),
      maxHeartRate: maximum(rates),
      elevationGainM: round(elevationGain(points.flatMap((point) => reading(text(point.ele), -500) ?? []))),
      steps: null,
    }];
  });
}

/** `Math.min(...times)` overflows the stack on long tracks. */
function range(values: number[]): [number, number] {
  let low = Infinity;
  let high = -Infinity;
  for (const value of values) {
    if (value < low) low = value;
    if (value > high) high = value;
  }
  return [low, high];
}

function metresBetween(a: XmlNode, b: XmlNode) {
  const [lat1, lon1, lat2, lon2] = [a['@lat'], a['@lon'], b['@lat'], b['@lon']].map((value) => (Number(value) * Math.PI) / 180);
  const h = Math.sin((lat2 - lat1) / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin((lon2 - lon1) / 2) ** 2;
  const metres = 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
  return Number.isFinite(metres) ? metres : 0;
}
