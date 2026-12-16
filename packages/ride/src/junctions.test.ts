// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { findJunctions, findReversals, type Reversal, reversalEntry } from './junctions.ts';
import { buildTrack, EARTH_RADIUS, type Track } from './route-track.ts';

const ORIGIN = { latitude: 44.7, longitude: 5.4 };

/** A track through points given in m east and north of the origin, one point every 10 m. */
function track(...corners: readonly [number, number][]): Track {
  const points = [];
  for (let k = 0; k < corners.length - 1; k += 1) {
    const [x0, y0] = corners[k] as [number, number];
    const [x1, y1] = corners[k + 1] as [number, number];
    const steps = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 10));
    for (let s = k === 0 ? 0 : 1; s <= steps; s += 1) {
      const x = x0 + ((x1 - x0) * s) / steps;
      const y = y0 + ((y1 - y0) * s) / steps;
      points.push({
        latitude: ORIGIN.latitude + (y / EARTH_RADIUS) * (180 / Math.PI),
        longitude:
          ORIGIN.longitude +
          (x / (EARTH_RADIUS * Math.cos((ORIGIN.latitude * Math.PI) / 180))) * (180 / Math.PI),
        elevation: 500,
        time: points.length * 2,
      });
    }
  }
  return buildTrack(points);
}

const east = track([0, 0], [4000, 0]);

describe('findJunctions', () => {
  it('finds a crossing, the other route leaving to the left', () => {
    const north = track([2000, -2000], [2000, 2000]);
    const junctions = findJunctions(east, [{ id: 'north', track: north }]);
    expect(junctions).toHaveLength(1);
    const [junction] = junctions;
    expect(junction?.at).toBeCloseTo(2000, -1);
    expect(junction?.options).toEqual([expect.objectContaining({ route: 'north', side: 'left' })]);
    expect(junction?.options[0]?.entry).toBeCloseTo(2000, -1);
    expect(junction?.options[0]?.remaining).toBeCloseTo(2000, -1);
  });

  it('tells a route leaving to the right', () => {
    const south = track([2000, 2000], [2000, -2000]);
    expect(findJunctions(east, [{ id: 'south', track: south }])[0]?.options[0]?.side).toBe('right');
  });

  it('never offers the same road ridden the other way', () => {
    const west = track([4000, 0], [0, 0]);
    expect(findJunctions(east, [{ id: 'west', track: west }])).toEqual([]);
  });

  it('never offers a route with less than 1 km left after the junction', () => {
    const short = track([2000, -2000], [2000, 800]);
    expect(findJunctions(east, [{ id: 'short', track: short }])).toEqual([]);
  });

  it('never offers a junction within 200 m of the end of the route', () => {
    const north = track([3900, -2000], [3900, 2000]);
    expect(findJunctions(east, [{ id: 'north', track: north }])).toEqual([]);
  });

  it('offers a shared road once, where the other route forks off', () => {
    const fork = track([500, 0], [1500, 0], [1500, 2000]);
    const junctions = findJunctions(east, [{ id: 'fork', track: fork }]);
    expect(junctions).toHaveLength(1);
    expect(junctions[0]?.at).toBeGreaterThan(1400);
    expect(junctions[0]?.at).toBeLessThanOrEqual(1500);
    expect(junctions[0]?.options[0]).toEqual(
      expect.objectContaining({ route: 'fork', side: 'left' }),
    );
  });

  it('reads both exits from the approach even with offset camera tracks', () => {
    for (const sign of [-1, 1]) {
      const bend = track([0, 0], [2000, 0], [2000, 2000 * sign]);
      const through = track([0, 4], [4000, 4]);
      const [fork] = findJunctions(bend, [{ id: 'through', track: through }]);
      expect(fork?.staySide).toBe(sign > 0 ? 'left' : 'right');
      expect(fork?.options[0]?.side).toBe('straight');
    }
  });

  it('offers a route that starts on this one', () => {
    const from = track([2000, 0], [2000, 3000]);
    const junctions = findJunctions(east, [{ id: 'from', track: from }]);
    expect(junctions).toHaveLength(1);
    expect(junctions[0]?.options[0]).toEqual(
      expect.objectContaining({ route: 'from', side: 'left' }),
    );
    expect(junctions[0]?.options[0]?.entry).toBeLessThan(30);
  });

  it('does not offer a fork where the other route runs on beside this one', () => {
    const beside = track([500, 0], [1500, 0], [1500, 15], [3500, 15]);
    expect(findJunctions(east, [{ id: 'beside', track: beside }])).toEqual([]);
  });

  it('makes junctions within 50 m one, with an option for each route', () => {
    const north = track([2000, -2000], [2000, 2000]);
    const south = track([2030, 2000], [2030, -2000]);
    const junctions = findJunctions(east, [
      { id: 'north', track: north },
      { id: 'south', track: south },
    ]);
    expect(junctions).toHaveLength(1);
    expect(junctions[0]?.options.map((o) => [o.route, o.side])).toEqual([
      ['north', 'left'],
      ['south', 'right'],
    ]);
  });

  it('finds nothing where the tracks lie apart', () => {
    const far = track([0, 5000], [4000, 5000]);
    expect(findJunctions(east, [{ id: 'far', track: far }])).toEqual([]);
  });
});

describe('findReversals', () => {
  it('finds the same road ridden the other way, joined where the rider turns round', () => {
    const west = track([4000, 0], [0, 0]);
    const [reversal, ...more] = findReversals(east, [{ id: 'west', track: west }]);
    expect(more).toEqual([]);
    expect(reversal?.route).toBe('west');
    // At 2500 m east the westward route is 1500 m along.
    expect(reversalEntry(reversal as Reversal, 2500)).toBeCloseTo(1500, -1);
  });

  it('ends where less than 1 km of the other route is left', () => {
    const west = track([4000, 0], [0, 0]);
    const [reversal] = findReversals(east, [{ id: 'west', track: west }]);
    expect(reversalEntry(reversal as Reversal, 500)).toBeUndefined();
    expect(reversalEntry(reversal as Reversal, 1100)).toBeCloseTo(2900, -1);
  });

  it('finds no reversal on a route ridden the same way or across', () => {
    const same = track([0, 0], [4000, 0]);
    const north = track([2000, -2000], [2000, 2000]);
    expect(
      findReversals(east, [
        { id: 'same', track: same },
        { id: 'north', track: north },
      ]),
    ).toEqual([]);
  });

  it('finds the shared stretch only, where the other route runs this road the other way', () => {
    const back = track([3000, 2000], [3000, 0], [1000, 0], [1000, -2000]);
    const [reversal] = findReversals(east, [{ id: 'back', track: back }]);
    expect(reversal?.knots[0]?.[0]).toBeGreaterThanOrEqual(995);
    expect(reversal?.knots.at(-1)?.[0]).toBeLessThanOrEqual(3005);
    expect(reversalEntry(reversal as Reversal, 2000)).toBeCloseTo(3000, -1);
  });
});

describe('findReversals on its own road (ADR 0171)', () => {
  // Out 3 km and back on the other lane: 6 km.
  const outAndBack = track([0, 0], [3000, 0], [3000, 5], [0, 5]);

  it('turns round onto the same route where it rides its own road back', () => {
    const own = findReversals(outAndBack, [], 'self').filter(({ route }) => route === 'self');
    expect(own.length).toBeGreaterThan(0);
    const at = (m: number) => own.map((r) => reversalEntry(r, m)).find((e) => e !== undefined);
    // Out at 1500 m, the way back passes there at 4505 m; back at 4005 m, out passed at 2000 m.
    expect(at(1500)).toBeCloseTo(4505, -1);
    expect(at(4005)).toBeCloseTo(2000, -1);
  });

  it('does not turn round where the way back is less than 200 m along the video', () => {
    const own = findReversals(outAndBack, [], 'self');
    expect(own.map((r) => reversalEntry(r, 2950)).find((e) => e !== undefined)).toBeUndefined();
  });

  it('keeps 1 km of the route left after turning round', () => {
    const own = findReversals(outAndBack, [], 'self');
    // At 500 m out, the way back passes at 5505 m: 500 m left.
    expect(own.map((r) => reversalEntry(r, 500)).find((e) => e !== undefined)).toBeUndefined();
  });

  it('finds no stretch on a hairpin shorter than 300 m', () => {
    const hairpin = track([0, 0], [2000, 0], [2000, 8], [1800, 8], [1800, 300], [1800, 3000]);
    expect(findReversals(hairpin, [], 'self')).toEqual([]);
  });

  it('finds no stretch without its own id, nor on a loop', () => {
    expect(findReversals(outAndBack, [])).toEqual([]);
    const loop = track([0, 0], [2000, 0], [2000, 2000], [0, 2000], [0, 10]);
    expect(findReversals(loop, [], 'self')).toEqual([]);
  });
});
