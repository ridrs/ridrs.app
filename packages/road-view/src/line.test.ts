// SPDX-License-Identifier: AGPL-3.0-or-later

import { buildTrack, EARTH_RADIUS } from '@ridrs/ride';
import { describe, expect, it } from 'vitest';
import { lineOf } from './line.ts';

const M_PER_DEGREE = (Math.PI / 180) * EARTH_RADIUS;

/** 1 km due north at 5 % from 46.5° N, 10° E, a point every 5 m. */
const STRAIGHT = buildTrack(
  Array.from({ length: 201 }, (_, i) => ({
    latitude: 46.5 + (i * 5) / M_PER_DEGREE,
    longitude: 10,
    elevation: 1000 + i * 5 * 0.05,
    time: 0,
  })),
);

describe('the smoothed line', () => {
  it('leaves a straight, even road as it is, up to its ends', () => {
    const line = lineOf(STRAIGHT);
    for (const d of [0, 0.5, 3, 250, 999.5, STRAIGHT.length]) {
      const place = line.at(d);
      expect((place.latitude - 46.5) * M_PER_DEGREE).toBeCloseTo(d, 3);
      expect(place.longitude).toBeCloseTo(10, 9);
      expect(place.elevation).toBeCloseTo(1000 + d * 0.05, 6);
      const [east, north] = line.heading(d);
      expect(east).toBeCloseTo(0, 9);
      expect(north).toBeCloseTo(1, 9);
    }
    expect(line.turn(500)).toBeCloseTo(0, 9);
  });

  it('is the same line whichever piece of it was asked first', () => {
    const fresh = buildTrack(STRAIGHT.points);
    const backwards = lineOf(fresh);
    const samples = [900, 10, 600].map((k) => backwards.sample(k));
    const forwards = lineOf(buildTrack(STRAIGHT.points));
    expect([900, 10, 600].map((k) => forwards.sample(k))).toEqual(samples);
  });
});
