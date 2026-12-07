// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { parseRouteLine } from './track.ts';

const gpx = (body: string, meta = '') =>
  `<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">${meta}<trk>${body}</trk></gpx>`;

describe('parseRouteLine', () => {
  it('reads the points of a route without times, its name from the track', () => {
    const line = parseRouteLine(
      gpx(
        '<name>Testpass</name><trkseg><trkpt lat="46.5" lon="10"><ele>1000</ele></trkpt><trkpt lat="46.501" lon="10"><ele>1001.5</ele></trkpt></trkseg>',
        '<metadata><name>Meta</name></metadata>',
      ),
    );
    expect(line.title).toBe('Testpass');
    expect(line.points).toEqual([
      { latitude: 46.5, longitude: 10, elevation: 1000, time: 0 },
      { latitude: 46.501, longitude: 10, elevation: 1001.5, time: 0 },
    ]);
  });

  it('fills missing elevations from the point before, drops repeats, takes the metadata name', () => {
    const line = parseRouteLine(
      gpx(
        '<trkseg><trkpt lat="1" lon="1"/><trkpt lat="1" lon="2"><ele>5</ele></trkpt><trkpt lat="1" lon="2"><ele>6</ele></trkpt><trkpt lat="1" lon="3"/></trkseg>',
        '<metadata><name>Meta</name></metadata>',
      ),
    );
    expect(line.title).toBe('Meta');
    expect(line.points.map((p) => [p.longitude, p.elevation])).toEqual([
      [1, 5],
      [2, 5],
      // The repeat is left out; its elevation carries to the point after it.
      [3, 6],
    ]);
  });

  it('has elevation 0 and no title in a GPX without them', () => {
    const line = parseRouteLine(
      gpx('<trkseg><trkpt lat="1" lon="1"/><trkpt lat="1" lon="2"/></trkseg>'),
    );
    expect(line).toEqual({
      points: [
        { latitude: 1, longitude: 1, elevation: 0, time: 0 },
        { latitude: 1, longitude: 2, elevation: 0, time: 0 },
      ],
    });
  });
});
