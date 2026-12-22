import { describe, expect, test } from 'bun:test';
import { gzipSync, strToU8, zipSync } from 'fflate';
import { readFileSync } from 'node:fs';
import { elevationGain, readActivityFile } from './activity-files';

const fit = name => new Uint8Array(readFileSync(new URL(`../../test-support/fit/${name}.fit`, import.meta.url)));
const EDGE = '2015-10-13-08-43-15';
const tcx = `<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="Running">
<Id>2026-09-10T07:00:00.000Z</Id>
<Lap StartTime="2026-09-10T07:00:00.000Z"><TotalTimeSeconds>600</TotalTimeSeconds><DistanceMeters>2000</DistanceMeters><Calories>150</Calories>
<AverageHeartRateBpm><Value>140</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>160</Value></MaximumHeartRateBpm>
<Track><Trackpoint><Time>2026-09-10T07:00:00.000Z</Time><AltitudeMeters>10</AltitudeMeters></Trackpoint><Trackpoint><Time>2026-09-10T07:10:00.000Z</Time><AltitudeMeters>30</AltitudeMeters></Trackpoint></Track></Lap>
<Lap StartTime="2026-09-10T07:10:00.000Z"><TotalTimeSeconds>300</TotalTimeSeconds><DistanceMeters>1000</DistanceMeters><Calories>75</Calories>
<AverageHeartRateBpm><Value>170</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>181</Value></MaximumHeartRateBpm></Lap>
<Creator><Name>Polar Vantage V3</Name></Creator></Activity></Activities></TrainingCenterDatabase>`;
const gpx = `<?xml version="1.0"?><gpx creator="Garmin Connect" version="1.1" xmlns:ns3="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><trk><name>Tom &amp; Ana ride</name><type>road_biking</type><trkseg>
<trkpt lat="45.0" lon="9.0"><ele>100</ele><time>2026-09-11T07:00:00Z</time><extensions><ns3:TrackPointExtension><ns3:hr>120</ns3:hr></ns3:TrackPointExtension></extensions></trkpt>
<trkpt lat="45.01" lon="9.0"><ele>120</ele><time>2026-09-11T07:05:00Z</time><extensions><ns3:TrackPointExtension><ns3:hr>140</ns3:hr></ns3:TrackPointExtension></extensions></trkpt>
</trkseg></trk></gpx>`;

describe('FIT recordings match the values Garmin\'s SDK reports', () => {
  test('Garmin ride', () => {
    expect(readActivityFile('ride.fit', fit(EDGE)).activities).toMatchObject([{ sport: 'cycling', device: 'Garmin', startTime: '2015-10-13T15:43:15.000Z',
      endTime: '2015-10-13T16:10:18.000Z', activeSeconds: 1558, distanceM: 11536, caloriesKcal: 418, avgHeartRate: null, elevationGainM: 66 }]);
  });
  test('run with compressed timestamps', () => {
    expect(readActivityFile('run.fit', fit('compressed-speed-distance')).activities).toMatchObject([{ sport: 'running', activeSeconds: 3773,
      distanceM: 10249, caloriesKcal: 708, avgHeartRate: 170, maxHeartRate: 190, steps: 10124 }]);
  });
  test('Wahoo ride with developer fields', () => {
    expect(readActivityFile('bolt.fit', fit('elemnt-bolt-no-application-id-inside-developer-data-id')).activities).toMatchObject([{ device: 'Wahoo', activeSeconds: 132, distanceM: 964 }]);
  });
  test('a recording cut short still gives a workout from its samples', () => {
    const [activity] = readActivityFile('cut.fit', fit(EDGE).slice(0, 3000)).activities;
    expect(activity.startTime.slice(0, 10)).toBe('2015-10-13');
    expect(activity.distanceM).toBeGreaterThan(1000);
  });
});

test('TCX adds up laps and weights average heart rate by lap time', () => {
  expect(readActivityFile('run.tcx', strToU8(tcx)).activities).toMatchObject([{ sport: 'running', device: 'Polar Vantage V3', activeSeconds: 900,
    distanceM: 3000, caloriesKcal: 225, avgHeartRate: 150, maxHeartRate: 181, elevationGainM: 20, endTime: '2026-09-10T07:15:00.000Z' }]);
});

test('GPX derives distance and heart rate from the track', () => {
  const [activity] = readActivityFile('ride.gpx', strToU8(gpx)).activities;
  expect(activity).toMatchObject({ name: 'Tom & Ana ride', sport: 'cycling', activeSeconds: 300, avgHeartRate: 130, maxHeartRate: 140, elevationGainM: 20, caloriesKcal: null });
  expect(activity.distanceM).toBeCloseTo(1112, -1);
});

test('archives import every workout once and report what could not be read', () => {
  const zip = zipSync({ 'activities/1.fit.gz': gzipSync(fit(EDGE)), 'activities/copy.fit': fit(EDGE), 'activities/2.gpx': strToU8(gpx), 'activities/bad.tcx': strToU8('nope'), 'profile.csv': strToU8('a,b') });
  const result = readActivityFile('export.zip', zip);
  expect(result.activities.map(item => item.sport).sort()).toEqual(['cycling', 'cycling']);
  expect(result.failed.map(item => item.name)).toEqual(['activities/bad.tcx']);
});

test('rejects entity declarations, unrelated files and empty archives with a reason', () => {
  const reason = (name, data) => readActivityFile(name, data).failed[0].reason;
  expect(reason('x.gpx', strToU8('<?xml version="1.0"?><!DOCTYPE gpx [<!ENTITY a "b">]><gpx/>'))).toContain('does not accept');
  expect(reason('x.pdf', strToU8('%PDF-1.4'))).toContain('not a FIT, TCX or GPX');
  expect(reason('x.zip', zipSync({ 'notes.txt': strToU8('hi') }))).toContain('no FIT, TCX or GPX');
  expect(reason('x.fit', new Uint8Array())).toContain('not a FIT');
});

test('small altitude noise does not count as climbing', () => {
  expect(elevationGain([10, 11, 10, 12, 10, 11])).toBe(0);
  expect(elevationGain([10, 20, 15, 30])).toBe(25);
});
