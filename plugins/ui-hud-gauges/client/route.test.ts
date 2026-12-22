// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  cameraBearing,
  distanceCorner,
  fitPlaces,
  gradeColour,
  gradeTextColour,
  headingAt,
  indexAtDistance,
  locateOnTrack,
  measureTrack,
  nearestOnPolyline,
  pickMapTarget,
  profileOf,
  profileYAt,
  riderAt,
  thin,
  trackOffset,
} from './route.ts';

const NORTH_THEN_EAST = [
  { latitude: 46.0, longitude: 7.0 },
  { latitude: 46.004, longitude: 7.0 },
  { latitude: 46.008, longitude: 7.003 },
];

describe('fitPlaces', () => {
  it('fits the places into the drawing, north up, with the pad around them', () => {
    const project = fitPlaces(NORTH_THEN_EAST, 200, 100, 10);
    const [start, , end] = NORTH_THEN_EAST.map(project);
    expect(start?.y).toBeCloseTo(90, 0);
    expect(end?.y).toBeCloseTo(10, 0);
    expect(end?.x ?? 0).toBeGreaterThan(start?.x ?? 0);
  });
});

describe('measureTrack and indexAtDistance', () => {
  it('finds the point of the track at or before the ridden distance', () => {
    const measured = measureTrack(NORTH_THEN_EAST);
    expect(measured[0]?.distance).toBe(0);
    expect(measured[1]?.distance).toBeCloseTo(445, 0);
    expect(indexAtDistance(measured, 0)).toBe(0);
    expect(indexAtDistance(measured, 450)).toBe(1);
    expect(indexAtDistance(measured, 5000)).toBe(2);
  });

  it('stays on the outbound leg of an out-and-back track instead of jumping to the return leg', () => {
    const outAndBack = measureTrack([
      { latitude: 46.0, longitude: 7.0 },
      { latitude: 46.002, longitude: 7.0 },
      { latitude: 46.004, longitude: 7.0 },
      { latitude: 46.002, longitude: 7.0 },
      { latitude: 46.0, longitude: 7.0 },
    ]);
    // Same geographic spot appears at ~222 m (outbound, index 1) and ~667 m (return, index 3).
    expect(indexAtDistance(outAndBack, 223)).toBe(1);
    expect(headingAt(outAndBack, 1)).toBeCloseTo(0, 0);
    expect(indexAtDistance(outAndBack, 668)).toBe(3);
    expect(headingAt(outAndBack, 3)).toBeCloseTo(180, 0);
  });
});

describe('thin', () => {
  it('keeps the first and the last and at most the number asked for', () => {
    const items = Array.from({ length: 1001 }, (_, i) => i);
    const kept = thin(items, 400);
    expect(kept).toHaveLength(400);
    expect(kept[0]).toBe(0);
    expect(kept.at(-1)).toBe(1000);
    expect(thin([1, 2, 3], 400)).toEqual([1, 2, 3]);
  });
});

describe('profileOf', () => {
  it('colours each stretch by its gradient', () => {
    // 1 km between samples: 10 m up is 1 %, 70 m up is 7 %.
    const { stretches, line } = profileOf([100, 110, 180], 2000, 200, 50);
    expect(stretches.map((s) => s.colour)).toEqual([gradeColour(1), gradeColour(7)]);
    expect(stretches.map((s) => [s.from, s.to])).toEqual([
      [0, 0.5],
      [0.5, 1],
    ]);
    expect(line).toHaveLength(3);
  });

  it('has nothing to draw without two elevations', () => {
    expect(profileOf([100], 1000, 200, 50).stretches).toEqual([]);
  });

  it('interpolates the rider vertical position along the profile curve', () => {
    const { line } = profileOf([100, 140, 180], 2000, 200, 50);
    const startY = profileYAt(line, 0) ?? 0;
    const midY = profileYAt(line, 50) ?? 0;
    const endY = profileYAt(line, 200) ?? 0;
    expect(startY).toBeGreaterThan(midY);
    expect(midY).toBeGreaterThan(endY);
  });
});

describe('distanceCorner', () => {
  const W = 344;
  const H = 76;
  const label = { width: 136, height: 22, inset: { x: 12, y: 7 } };
  const corner = (elevations: number[]) =>
    distanceCorner(profileOf(elevations, 2000, W, H).line, W, H, label);

  it('takes the top left on a climb, where the profile is low', () => {
    expect(corner([100, 105, 115, 130, 145])).toBe('top-left');
  });

  it('takes the top right on a descent, where the profile is low', () => {
    expect(corner([145, 130, 115, 105, 100])).toBe('top-right');
  });

  it('keeps the top right on a flat route', () => {
    expect(corner([100, 100, 100, 100, 100])).toBe('top-right');
  });

  it('goes to the bottom when the profile is high all along, where its fill fades out', () => {
    expect(corner([100, 140, 140, 140, 140, 140, 140, 140, 140, 100])).toMatch(/^bottom-/);
  });
});

describe('gradeTextColour', () => {
  it('matches gradeColour below 8 % and lifts steep dark bands for legibility', () => {
    expect(gradeTextColour(1)).toBe(gradeColour(1));
    expect(gradeTextColour(5)).toBe(gradeColour(5));
    expect(gradeTextColour(8.5)).not.toBe(gradeColour(8.5));
    expect(gradeTextColour(12)).not.toBe(gradeColour(12));
  });
});

describe('headingAt', () => {
  it('points along the track, clockwise from north', () => {
    expect(headingAt(NORTH_THEN_EAST, 0, 100)).toBeCloseTo(0, 0);
    const east = [
      { latitude: 46, longitude: 7 },
      { latitude: 46, longitude: 7.01 },
    ];
    expect(headingAt(east, 0)).toBeCloseTo(90, 0);
  });

  it('faces along the road up to a hairpin, not across to the road after it', () => {
    // 100 m east, a hairpin, then back west 20 m further north: about 0.0009° of longitude per
    // 70 m at 46°, 0.00018° of latitude per 20 m.
    const hairpin = [
      { latitude: 46, longitude: 7 },
      { latitude: 46, longitude: 7.0006 },
      { latitude: 46, longitude: 7.0013 },
      { latitude: 46.00018, longitude: 7.0013 },
      { latitude: 46.00018, longitude: 7.0006 },
      { latitude: 46.00018, longitude: 7 },
    ];
    expect(headingAt(hairpin, 0)).toBeCloseTo(90, 0);
  });

  it('keeps the last direction at the end of the track', () => {
    const east = [
      { latitude: 46, longitude: 7 },
      { latitude: 46, longitude: 7.01 },
    ];
    expect(headingAt(east, 1)).toBeCloseTo(90, 0);
  });

  it('keeps facing the road ahead when looking ahead folds back onto the start at a U-turn', () => {
    // 25 m east, then 25 m straight back west to the same spot (~0.00032° lon at 46°).
    const uTurn = [
      { latitude: 46, longitude: 7 },
      { latitude: 46, longitude: 7.00032 },
      { latitude: 46, longitude: 7 },
    ];
    expect(headingAt(uTurn, 0, 50)).toBeCloseTo(90, 0);
  });

  it('keeps the arrival direction when the track ends with stationary points', () => {
    const stationaryEnd = [
      { latitude: 46, longitude: 7 },
      { latitude: 46, longitude: 7.01 },
      { latitude: 46, longitude: 7.01 },
    ];
    expect(headingAt(stationaryEnd, 2)).toBeCloseTo(90, 0);
  });
});

describe('locateOnTrack and trackOffset', () => {
  // Due north, a cut of the video after ~445 m: the next point lies ~1.78 km further on.
  const CUT = measureTrack(
    [46.0, 46.002, 46.004, 46.02, 46.022, 46.024].map((latitude) => ({ latitude, longitude: 7.0 })),
  );
  const OUT_AND_BACK = measureTrack(
    [46.0, 46.002, 46.004, 46.002, 46.0].map((latitude) => ({ latitude, longitude: 7.0 })),
  );

  it('finds the rider near the place the odometer expects', () => {
    expect(locateOnTrack(CUT, { latitude: 46.001, longitude: 7.0 }, 100)).toBeCloseTo(111.2, 0);
  });

  it('finds the rider beyond a cut, where the odometer does not reach', () => {
    const after = locateOnTrack(CUT, { latitude: 46.021, longitude: 7.0 }, 556);
    expect(after).toBeCloseTo((CUT[3]?.distance ?? 0) + 111.2, 0);
  });

  it('keeps to the leg of an out-and-back track that the odometer expects', () => {
    const spot = { latitude: 46.001, longitude: 7.0 };
    expect(locateOnTrack(OUT_AND_BACK, spot, 111)).toBeCloseTo(111.2, 0);
    expect(locateOnTrack(OUT_AND_BACK, spot, 778)).toBeCloseTo(778.4, 0);
  });

  it('finds nothing off the track', () => {
    expect(locateOnTrack(CUT, { latitude: 46.001, longitude: 7.01 }, 100)).toBeUndefined();
  });

  it('keeps the offset of the track to the odometer from the last place found', () => {
    const offset = trackOffset(CUT, { distance: 556, latitude: 46.021, longitude: 7.0 }, 0);
    expect(offset).toBeCloseTo((CUT[3]?.distance ?? 0) - 445, 0);
    expect(trackOffset(CUT, { distance: 600, latitude: 46.001, longitude: 7.01 }, offset)).toBe(
      offset,
    );
  });
});

describe('nearestOnPolyline and pickMapTarget', () => {
  const ACTIVE = measureTrack([
    { latitude: 46.0, longitude: 7.0 },
    { latitude: 46.004, longitude: 7.0 },
    { latitude: 46.008, longitude: 7.0 },
  ]);
  const BRANCH = measureTrack([
    { latitude: 46.004, longitude: 7.0 },
    { latitude: 46.004, longitude: 6.994 },
  ]);
  const SHARED_REVERSE = measureTrack([
    { latitude: 46.008, longitude: 7.0 },
    { latitude: 46.0, longitude: 7.0 },
  ]);
  const project = fitPlaces([...ACTIVE, ...BRANCH], 400, 400, 20);
  const others = [
    {
      id: 'video/branch',
      title: 'Branch',
      world: { landscape: 'ui-world-video/landscape', route: 'video/branch' },
      places: BRANCH,
    },
    {
      id: 'video/reverse',
      title: 'Reverse',
      world: { landscape: 'ui-world-video/landscape', route: 'video/reverse' },
      places: SHARED_REVERSE,
    },
  ];

  it('projects a click onto the nearest segment and interpolates track distance', () => {
    const mid = project({ latitude: 46.002, longitude: 7.0 });
    const hit = nearestOnPolyline({ x: mid.x + 5, y: mid.y }, ACTIVE, project);
    expect(hit?.px).toBeCloseTo(5, 1);
    expect(hit?.distance).toBeCloseTo(222.4, 0);
  });

  it('prefers the active route on a road shared with another video', () => {
    const shared = project({ latitude: 46.002, longitude: 7.0 });
    const picked = pickMapTarget(shared, project, ACTIVE, others);
    expect(picked?.kind).toBe('active');
    if (picked?.kind === 'active') {
      expect(picked.distance).toBeCloseTo(222.4, 0);
    }
  });

  it('picks another video when the click lies on its branch away from the active route', () => {
    const branchMid = project({ latitude: 46.004, longitude: 6.997 });
    const picked = pickMapTarget(branchMid, project, ACTIVE, others);
    expect(picked?.kind).toBe('other');
    if (picked?.kind === 'other') {
      expect(picked.id).toBe('video/branch');
      expect(picked.distance).toBeCloseTo((BRANCH[1]?.distance ?? 0) / 2, 0);
    }
  });

  it('ignores clicks far from every track', () => {
    expect(pickMapTarget({ x: 0, y: 0 }, project, ACTIVE, others, 15)).toBeUndefined();
  });
});

describe('route camera', () => {
  const corner = measureTrack([
    { latitude: 0, longitude: 0 },
    { latitude: 0.001, longitude: 0 },
    { latitude: 0.001, longitude: 0 },
    { latitude: 0.001, longitude: 0.001 },
  ]);
  const bend = corner[1]?.distance ?? 0;

  it('moves through the actual vertex between reports, including repeated points', () => {
    expect(riderAt(corner, bend / 2)?.latitude).toBeCloseTo(0.0005, 8);
    expect(riderAt(corner, bend)?.longitude).toBe(0);
    expect(riderAt(corner, bend + 1)?.longitude).toBeCloseTo(0.000009, 7);
    expect(riderAt(corner, -1)).toEqual(corner[0]);
    expect(riderAt(corner, 500)).toEqual(corner.at(-1));
    expect(riderAt([], 0)).toBeUndefined();
  });

  it('rotates continuously through a sparse corner and holds the arrival direction', () => {
    expect(cameraBearing(corner, bend - 20)).toBe(0);
    expect(cameraBearing(corner, bend)).toBeCloseTo(45);
    expect(cameraBearing(corner, bend + 20)).toBeCloseTo(90);
    expect(cameraBearing(corner, 500)).toBeCloseTo(90);
    for (let i = -200; i < 200; i += 1) {
      const delta =
        cameraBearing(corner, bend + (i + 1) / 10) - cameraBearing(corner, bend + i / 10);
      expect(delta).toBeGreaterThanOrEqual(0);
      expect(delta).toBeLessThan(0.35);
    }
  });

  it('crosses north directly and turns smoothly even on a retraced road', () => {
    const north = measureTrack([
      { latitude: 0, longitude: 0.0001 },
      { latitude: 0.001, longitude: 0 },
      { latitude: 0.002, longitude: 0.0001 },
    ]);
    const apex = north[1]?.distance ?? 0;
    expect(cameraBearing(north, apex - 1)).toBeGreaterThan(359);
    expect(cameraBearing(north, apex + 1)).toBeLessThan(1);
    if (!corner[0] || !corner[1]) throw new Error('Missing corner');
    const back = measureTrack([corner[0], corner[1], corner[0]]);
    expect(cameraBearing(back, bend - 20)).toBe(0);
    expect(cameraBearing(back, bend)).toBeCloseTo(270);
    expect(cameraBearing(back, bend + 20)).toBeCloseTo(180);
    const returning = riderAt(back, bend + 4);
    if (!returning) throw new Error('No returning rider');
    expect(locateOnTrack(back, returning, bend + 4)).toBeCloseTo(bend + 4);
  });
});
