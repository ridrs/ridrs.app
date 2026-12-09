// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { roadWindowDistanceAt as distanceAt } from './road-window.ts';

describe("the road window's timetable", () => {
  const table = {
    segments: [
      { from: 1000, distance: 100, rate: 10 },
      { from: 2000, distance: 110, rate: 5 },
    ],
    to: 3000,
  };

  it('gives the distance along its segments', () => {
    expect(distanceAt(table, 1500)).toBeCloseTo(105, 9);
    expect(distanceAt(table, 2500)).toBeCloseTo(112.5, 9);
  });

  it('holds before its start and beyond its end', () => {
    expect(distanceAt(table, 0)).toBe(100);
    expect(distanceAt(table, 9000)).toBeCloseTo(115, 9);
  });
});
