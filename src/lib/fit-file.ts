import { readableLabel, reading, sportFromLabel, type Sport, type WearableActivity } from '../../shared/wearables';

/**
 * A reader for the parts of the FIT binary format OpenFit shows: who recorded
 * the workout, its sessions and, when a session has no summary, its samples.
 * Written from the public FIT protocol description; unknown messages, developer
 * fields and compressed timestamps are skipped or decoded as the protocol says.
 */

const FIT_EPOCH_SECONDS = 631_065_600;
const MESSAGE = { fileId: 0, sport: 12, session: 18, record: 20 } as const;

type FieldDefinition = { number: number; size: number; type: number };
type Definition = { global: number; littleEndian: boolean; fields: FieldDefinition[]; developerSize: number };
type Message = Map<number, number | string>;

type FitContent = { fileId: Message | null; sports: Message[]; sessions: Message[]; records: { time: number; heartRate: number | null; distance: number | null }[] };

const SPORT_NAMES: Record<number, string> = {
  1: 'running', 2: 'cycling', 4: 'fitness equipment', 5: 'swimming', 6: 'basketball', 7: 'soccer', 8: 'tennis',
  9: 'american football', 10: 'training', 11: 'walking', 12: 'cross country skiing', 13: 'alpine skiing',
  14: 'snowboarding', 15: 'rowing', 16: 'mountaineering', 17: 'hiking', 18: 'multisport', 19: 'paddling',
  21: 'e-biking', 25: 'golf', 30: 'inline skating', 31: 'rock climbing', 33: 'ice skating', 35: 'snowshoeing',
  37: 'stand up paddleboarding', 38: 'surfing', 41: 'kayaking', 47: 'boxing', 48: 'floor climbing', 62: 'HIIT', 64: 'racket',
};
const SUB_SPORT_NAMES: Record<number, string> = {
  1: 'treadmill running', 3: 'trail running', 4: 'track running', 5: 'spinning', 6: 'indoor cycling', 7: 'road cycling',
  8: 'mountain biking', 14: 'indoor rowing', 15: 'elliptical', 16: 'stair climbing', 17: 'pool swimming',
  18: 'open water swimming', 19: 'flexibility training', 20: 'strength training', 43: 'yoga', 44: 'pilates',
  62: 'breathwork', 70: 'HIIT',
};
const MANUFACTURERS: Record<number, string> = {
  1: 'Garmin', 23: 'Suunto', 32: 'Wahoo', 89: 'Tacx', 123: 'Polar', 260: 'Zwift', 265: 'Strava', 267: 'Bryton', 289: 'Hammerhead', 294: 'COROS',
};

export function parseFit(bytes: Uint8Array): WearableActivity[] {
  const content: FitContent = { fileId: null, sports: [], sessions: [], records: [] };
  let offset = 0;
  // Several FIT files may be chained in one.
  while (offset + 12 <= bytes.length) {
    const headerSize = bytes[offset];
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const marker = String.fromCharCode(...bytes.subarray(offset + 8, offset + 12));
    if (headerSize < 12 || marker !== '.FIT') break;
    const dataStart = offset + headerSize;
    const dataEnd = Math.min(bytes.length, dataStart + view.getUint32(offset + 4, true));
    readMessages(view, dataStart, dataEnd, content);
    offset = dataEnd + 2;
  }

  const fileType = content.fileId?.get(0);
  if (fileType !== undefined && fileType !== 4) throw new Error('This FIT file is not a workout recording.');
  return toActivities(content);
}

function readMessages(view: DataView, start: number, end: number, content: FitContent) {
  const definitions = new Map<number, Definition>();
  let offset = start;
  let lastTimestamp = 0;
  try {
    while (offset < end) {
      const header = view.getUint8(offset);
      offset += 1;
      const compressed = (header & 0x80) !== 0;
      const local = compressed ? (header >> 5) & 0x03 : header & 0x0f;

      if (!compressed && header & 0x40) {
        const littleEndian = view.getUint8(offset + 1) === 0;
        const global = view.getUint16(offset + 2, littleEndian);
        const count = view.getUint8(offset + 4);
        offset += 5;
        const fields: FieldDefinition[] = [];
        for (let index = 0; index < count; index += 1, offset += 3) {
          fields.push({ number: view.getUint8(offset), size: view.getUint8(offset + 1), type: view.getUint8(offset + 2) });
        }
        let developerSize = 0;
        if (header & 0x20) {
          const developerFields = view.getUint8(offset);
          offset += 1;
          for (let index = 0; index < developerFields; index += 1, offset += 3) developerSize += view.getUint8(offset + 1);
        }
        definitions.set(local, { global, littleEndian, fields, developerSize });
        continue;
      }

      const definition = definitions.get(local);
      if (!definition) throw new Error('This FIT file is damaged.');
      const size = definition.fields.reduce((sum, field) => sum + field.size, 0) + definition.developerSize;
      // A recording cut short (flat battery) keeps everything up to the last complete message.
      if (offset + size > end) return;
      const message: Message = new Map();
      for (const field of definition.fields) {
        const value = readField(view, offset, field, definition.littleEndian);
        if (value !== null) message.set(field.number, value);
        offset += field.size;
      }
      offset += definition.developerSize;

      let timestamp = message.get(253);
      if (typeof timestamp === 'number') lastTimestamp = timestamp;
      else if (compressed) {
        const step = (header & 0x1f) - (lastTimestamp & 0x1f);
        lastTimestamp += step < 0 ? step + 0x20 : step;
        timestamp = lastTimestamp;
      }

      if (definition.global === MESSAGE.fileId) content.fileId ??= message;
      else if (definition.global === MESSAGE.sport) content.sports.push(message);
      else if (definition.global === MESSAGE.session) content.sessions.push(message);
      else if (definition.global === MESSAGE.record && typeof timestamp === 'number') {
        content.records.push({ time: timestamp, heartRate: reading(message.get(3)), distance: reading(message.get(5), 0, 0.01) });
      }
    }
  } catch (cause) {
    if (cause instanceof RangeError) return;
    throw cause;
  }
}

/** Reads one scalar, or null for the type's "invalid" marker. Arrays are not needed and return null. */
function readField(view: DataView, offset: number, field: FieldDefinition, littleEndian: boolean): number | string | null {
  const type = field.type & 0x1f;
  if (type === 7) {
    const bytes: number[] = [];
    for (let index = 0; index < field.size && view.getUint8(offset + index); index += 1) bytes.push(view.getUint8(offset + index));
    let text = '';
    try { text = decodeURIComponent(bytes.map((byte) => `%${byte.toString(16).padStart(2, '0')}`).join('')); }
    catch { text = String.fromCharCode(...bytes); }
    return text.trim() || null;
  }
  const valid = (value: number, invalid: number) => (value === invalid ? null : value);
  switch (`${type}:${field.size}`) {
    case '0:1': case '2:1': return valid(view.getUint8(offset), 0xff);
    case '1:1': return valid(view.getInt8(offset), 0x7f);
    case '3:2': return valid(view.getInt16(offset, littleEndian), 0x7fff);
    case '4:2': return valid(view.getUint16(offset, littleEndian), 0xffff);
    case '5:4': return valid(view.getInt32(offset, littleEndian), 0x7fffffff);
    case '6:4': return valid(view.getUint32(offset, littleEndian), 0xffffffff);
    case '8:4': return valid(view.getUint32(offset, littleEndian), 0xffffffff);
    case '10:1': return valid(view.getUint8(offset), 0);
    case '11:2': return valid(view.getUint16(offset, littleEndian), 0);
    case '12:4': return valid(view.getUint32(offset, littleEndian), 0);
    default: return null;
  }
}

function toActivities(content: FitContent): WearableActivity[] {
  const number = (message: Message | undefined | null, field: number) => {
    const value = message?.get(field);
    return typeof value === 'number' ? value : null;
  };
  const string = (message: Message | undefined | null, field: number) => {
    const value = message?.get(field);
    return typeof value === 'string' ? value : null;
  };
  const maker = MANUFACTURERS[number(content.fileId, 1) ?? -1] ?? null;
  const product = string(content.fileId, 8);
  const device = maker && product && !product.toLowerCase().includes(maker.toLowerCase()) ? `${maker} ${product}` : product ?? maker;
  const serial = number(content.fileId, 3);

  const describe = (sportCode: number | null, subSportCode: number | null, profile: string | null): { name: string; sport: Sport } => {
    const label = SUB_SPORT_NAMES[subSportCode ?? -1] ?? SPORT_NAMES[sportCode ?? -1] ?? null;
    return { name: profile ?? readableLabel(label), sport: sportFromLabel(label ?? profile) };
  };
  const build = (start: number, end: number, extra: Omit<WearableActivity, 'kind' | 'id' | 'source' | 'device' | 'startTime' | 'endTime'>): WearableActivity => {
    const startTime = new Date((start + FIT_EPOCH_SECONDS) * 1000).toISOString();
    return {
      kind: 'activity', id: serial ? `${startTime}#${serial}` : startTime, source: 'file', device, ...extra,
      startTime, endTime: new Date((Math.max(start, end) + FIT_EPOCH_SECONDS) * 1000).toISOString(),
    };
  };

  const activities = content.sessions.flatMap((session, index): WearableActivity[] => {
    const end = number(session, 253);
    const elapsed = reading(number(session, 7), 1, 0.001);
    const start = number(session, 2) ?? (end !== null && elapsed !== null ? Math.round(end - elapsed) : null);
    // 3 is the change between triathlon legs, not a workout.
    if (start === null || number(session, 5) === 3) return [];
    const sport = content.sports[index] ?? content.sports[0];
    const { name, sport: kind } = describe(
      number(session, 5) ?? number(sport, 0),
      number(session, 6) ?? number(sport, 1),
      string(session, 110) ?? string(sport, 3)
    );
    const cycles = reading(number(session, 10));
    const onFoot = kind === 'running' || kind === 'walking' || kind === 'hiking';
    return [build(start, elapsed !== null ? start + Math.round(elapsed) : end ?? start, {
      name,
      sport: kind,
      activeSeconds: roundOrNull(reading(number(session, 8), 1, 0.001)),
      distanceM: roundOrNull(reading(number(session, 9), 1, 0.01)),
      caloriesKcal: reading(number(session, 11)),
      avgHeartRate: reading(number(session, 16)),
      maxHeartRate: reading(number(session, 17)),
      elevationGainM: reading(number(session, 22), 0),
      // On foot the format counts strides, which are two steps each.
      steps: onFoot && cycles !== null ? cycles * 2 : null,
    })];
  });
  if (activities.length || content.records.length < 2) return activities;

  // No session summary: the recording was interrupted, so derive one from the samples.
  let rateSum = 0;
  let rateCount = 0;
  let rateMax: number | null = null;
  let distance: number | null = null;
  for (const record of content.records) {
    if (record.heartRate !== null) {
      rateSum += record.heartRate;
      rateCount += 1;
      if (rateMax === null || record.heartRate > rateMax) rateMax = record.heartRate;
    }
    if (record.distance !== null) distance = record.distance;
  }
  const first = content.records[0].time;
  const last = content.records[content.records.length - 1].time;
  const { name, sport } = describe(number(content.sports[0], 0), number(content.sports[0], 1), string(content.sports[0], 3));
  return [build(first, last, {
    name, sport, activeSeconds: last - first, distanceM: roundOrNull(distance), caloriesKcal: null,
    avgHeartRate: rateCount ? Math.round(rateSum / rateCount) : null, maxHeartRate: rateMax, elevationGainM: null, steps: null,
  })];
}

const roundOrNull = (value: number | null) => (value === null ? null : Math.round(value));
