// SPDX-License-Identifier: AGPL-3.0-or-later

import { buildTrack, EARTH_RADIUS } from '@ridrs/ride';
import { describe, expect, it } from 'vitest';
import {
  cameraAt,
  groundAt,
  lookAt,
  multiply,
  perspective,
  plainAt,
  plainMesh,
  postsBetween,
  project,
  ROAD,
  RoadWindow,
  roadMesh,
  sections,
  toLocal,
} from './geometry.ts';

const M_PER_DEGREE = (Math.PI / 180) * EARTH_RADIUS;

/** 3 km due north from 46.5° N, 10° E: 2 km at 7.5 % up from 1000 m, then 1 km flat. */
const TESTPASS = buildTrack(
  Array.from({ length: 301 }, (_, i) => ({
    latitude: 46.5 + (i * 10) / M_PER_DEGREE,
    longitude: 10,
    elevation: 1000 + Math.min(i * 10, 2000) * 0.075,
    time: 0,
  })),
);
const ORIGIN = { latitude: 46.5, longitude: 10, elevation: 1000 };

describe('the road in the local frame', () => {
  it('lies north along -z, east along x, height above the origin along y', () => {
    const [x, y, z] = toLocal(ORIGIN, 46.5 + 100 / M_PER_DEGREE, 10, 1007.5);
    expect([x, y, z].map((v) => Math.round(v * 100) / 100)).toEqual([0, 7.5, -100]);
    const east = toLocal(
      ORIGIN,
      46.5,
      10 + 100 / (M_PER_DEGREE * Math.cos((46.5 * Math.PI) / 180)),
      1000,
    );
    expect(east[0]).toBeCloseTo(100, 6);
  });

  it('has a cross section every 2 m whose right points east on a road due north', () => {
    const all = sections(TESTPASS, ORIGIN, 0, 20);
    expect(all.map((s) => s.distance)).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20]);
    for (const s of all) {
      expect(s.right[0]).toBeCloseTo(1, 6);
      expect(s.right[2]).toBeCloseTo(0, 6);
    }
    expect(all[10]?.centre[1]).toBeCloseTo(1.5, 6);
  });

  it('is 6 m of asphalt, its lines on it, ground beside it, dashes 6 m on and 6 m off', () => {
    const mesh = roadMesh(TESTPASS, ORIGIN, 0, 24);
    expect(mesh.count).toBe(mesh.positions.length / 3);
    const xs = new Set<number>();
    for (let i = 0; i < mesh.count; i += 1)
      xs.add(Math.round((mesh.positions[i * 3] as number) * 1000) / 1000);
    const sorted = [...xs].sort((a, b) => a - b);
    // On the road: asphalt, lines and dashes; the ground's outer edges start at the road's edge
    // and are moved out to the plain by the renderer (`groundAt`).
    expect(sorted).toEqual([-3, -2.9, -2.75, -0.075, 0.075, 2.75, 2.9, 3]);
    // 12 sections: 2 banks, asphalt, 2 edge lines = 5 bands of 12 quads; dashes on 0-6 and 12-18 m: 6 quads.
    expect(mesh.count).toBe((5 * 12 + 6) * 6);
    expect(mesh.grounds.filter((g) => g !== 0).length).toBe(2 * 12 * 3);
    // The plain is a square of its own.
    const plain = plainMesh();
    expect(plain.count).toBe(6);
    expect(Math.max(...plain.positions)).toBe(6000);
  });

  it('lays the plain 2 m below the lowest road around the rider and runs the ground down to it', () => {
    // The rider at 660 m: the road from 600 m on, 45 m above the origin there, the plain at 43 m.
    const plain = plainAt(TESTPASS, ORIGIN, 660);
    expect(plain).toBeCloseTo(43, 4);
    const mesh = roadMesh(TESTPASS, ORIGIN, 600, 1000);
    const vector = (array: Float32Array, i: number) =>
      [0, 1, 2].map((k) => array[i * 3 + k] as number) as unknown as [number, number, number];
    const all = Array.from({ length: mesh.count }, (_, i) =>
      groundAt(vector(mesh.positions, i), vector(mesh.rights, i), mesh.grounds[i] as number, plain),
    );
    // The outer edge of the ground: on the plain, 33 m out and 1.5 m more for each m the road is above it.
    const outer = all.filter(([x]) => Math.abs(x as number) > 33.5);
    expect(outer.length).toBeGreaterThan(0);
    for (const [x, y, z] of outer) {
      expect(y).toBeCloseTo(43, 4);
      const road = -(z as number) * 0.075;
      expect(Math.abs(x as number)).toBeCloseTo(33 + (road - 43) * 1.5, 1);
    }
  });

  it('puts a km post every 1000 m, not at the start', () => {
    expect(postsBetween(0, 3000)).toEqual([1000, 2000, 3000]);
    expect(postsBetween(1200, 2900)).toEqual([2000]);
  });
});

describe('the camera', () => {
  it("rides 1.6 m above the road, in a cyclist's line right of its centre, and looks north, up the climb", () => {
    const { eye, target } = cameraAt(TESTPASS, ORIGIN, 1000);
    expect(eye[1]).toBeCloseTo(75 + ROAD.eyeHeight, 6);
    expect(eye[2]).toBeCloseTo(-1000, 1);
    // Due north, right is east: the eye and the point it looks at lie 2.35 m east of the centre.
    expect(eye[0]).toBeCloseTo(ROAD.riderSide, 6);
    expect(target[0]).toBeCloseTo(ROAD.riderSide, 6);
    expect(target[2]).toBeCloseTo(-1042.5, 1);
    // 42.5 m ahead at 7.5 % is 3.19 m higher, looked at 1.2 m above the road: 2.79 m above the eye's road.
    expect(target[1] - (eye[1] - ROAD.eyeHeight)).toBeCloseTo(42.5 * 0.075 + ROAD.lookHeight, 1);
  });

  it('looks on straight and level beyond the end of the route', () => {
    const { eye, target } = cameraAt(TESTPASS, ORIGIN, TESTPASS.length);
    expect(target[2]).toBeLessThan(eye[2]);
    expect(target[1]).toBeCloseTo(150 + ROAD.lookHeight, 1);
  });

  it('sees the road ahead in the middle of the screen, low, and nothing behind it', () => {
    const { eye, target } = cameraAt(TESTPASS, ORIGIN, 2500);
    const matrix = multiply(perspective(Math.PI / 3, 16 / 9, 0.3, 3000), lookAt(eye, target));
    const east = ROAD.riderSide / (M_PER_DEGREE * Math.cos((46.5 * Math.PI) / 180));
    const ahead = project(matrix, toLocal(ORIGIN, 46.5 + 2600 / M_PER_DEGREE, 10 + east, 1150));
    expect(ahead).toBeDefined();
    expect(Math.abs(ahead?.[0] ?? 1)).toBeLessThan(1e-3);
    expect(ahead?.[1]).toBeLessThan(0);
    expect(ahead?.[1]).toBeGreaterThan(-1);
    expect(project(matrix, toLocal(ORIGIN, 46.5 + 2400 / M_PER_DEGREE, 10, 1150))).toBeUndefined();
  });
});

describe('the road window', () => {
  it('is built around the rider and anew after 300 m or going back', () => {
    const window = new RoadWindow(TESTPASS);
    const first = window.at(100);
    expect(first.rebuilt).toBe(true);
    expect(first.origin.elevation).toBeCloseTo(1007.5, 6);
    expect(window.at(399).rebuilt).toBe(false);
    expect(window.at(400).rebuilt).toBe(true);
    expect(window.at(350).rebuilt).toBe(true);
  });
});
