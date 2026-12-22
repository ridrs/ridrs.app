// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Given, Then } from '@cucumber/cucumber';

function sample<T>(values: ArrayLike<T>, i: number): T {
  const value = values[i];
  assert.ok(value !== undefined, `Missing mesh sample ${i}`);
  return value;
}

interface Preview {
  water: Float32Array;
  vertices: Float32Array;
  indices: Uint32Array;
  pavementHeight(x: number, z: number): number | null;
  point(distance: number): { y: number };
}
interface Comparison {
  shown: Preview;
  hidden: Preview;
}

const world = new URL('../../apps/video2gpx/src/world.ts', import.meta.url);

Given(
  'a Video2GPX route and two separate side roads with LiDAR heights',
  async function (this: Comparison) {
    const { Terrain } = await import(world.href);
    const data = {
      cells: 32,
      step: 2,
      tiles: [{ x: 0, z: 0, heights: Array(33 * 33).fill(20) }],
      route: [
        [0, 10, 10],
        [20, 30, 10],
        [40, 50, 10],
      ],
      road: Array(3).fill([18, 1, 3, 0, 0]),
      streets: [
        [
          [10, 22, 32, 2],
          [22, 24, 32, 2],
        ],
        [
          [38, 29, 32, 2],
          [50, 29, 32, 2],
        ],
      ],
    };
    this.shown = new Terrain(data);
    this.hidden = new Terrain({ ...data, streets: [] });
  },
);
Then(
  'the preview paves each side road at its own height and leaves the gap open',
  function (this: Comparison) {
    assert.equal(this.shown.pavementHeight(16, 32), 23);
    assert.equal(this.shown.pavementHeight(44, 32), 29);
    assert.equal(this.shown.pavementHeight(30, 32), null);
  },
);
Then('the route profile matches the same input without side roads', function (this: Comparison) {
  assert.equal(this.hidden.pavementHeight(16, 32), null);
  assert.equal(this.hidden.point(20).y, 18);
  assert.deepEqual(this.shown.point(20), this.hidden.point(20));
});

interface Terraces {
  mesh: { height(x: number, z: number): number | null };
}
Given('two nearly parallel side roads on separate terraces', async function (this: Terraces) {
  const { Terrain } = await import(world.href);
  const heights = Array.from(
    { length: 33 * 33 },
    (_, i) => 20 + 0.75 * (Math.floor(i / 33) * 2 - 30),
  );
  this.mesh = new Terrain({
    cells: 32,
    step: 2,
    tiles: [{ x: 0, z: 0, heights }],
    route: [
      [0, 10, 10],
      [20, 30, 10],
      [40, 50, 10],
    ],
    road: Array(3).fill([5, 1, 3, 0, 0]),
    streets: [
      [
        [10, 20, 30, 2],
        [30, 20, 30, 2],
        [50, 20, 30, 2],
      ],
      [
        [10, 26, 38, 2],
        [30, 26, 38, 2],
        [50, 26, 38, 2],
      ],
    ],
  });
});
Then(
  'the slope between their shoulders changes continuously without a vertical jump',
  function (this: Terraces) {
    for (const x of [19, 20, 20.25]) {
      let last = 19.9;
      for (let i = 0; i <= 30; i++) {
        const y = this.mesh.height(x, 32.5 + 0.1 * i);
        assert.ok(y !== null && y >= last - 0.02 && y <= last + 0.6, String(y));
        last = y;
      }
      const middle = this.mesh.height(x, 34);
      assert.ok(middle !== null && Math.abs(middle - 23) < 0.25);
    }
  },
);

Then('only the side roads use the landscape pavement material', function (this: Comparison) {
  const { water, vertices, indices } = this.shown;
  const marked = (i: number) => water[i] === -1.5;
  assert.ok(water.includes(-1.5));
  assert.ok(!this.hidden.water.includes(-1.5));
  assert.ok(water.includes(-1.25));
  assert.ok(!this.hidden.water.includes(-1.25));
  for (const [i, tag] of water.entries()) {
    if (tag === -1.25) assert.ok(Math.abs(sample(vertices, i * 3 + 2) - 32) < 4.36);
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = sample(indices, i);
    if (marked(a)) assert.ok(Math.abs(sample(vertices, a * 3 + 2) - 32) < 3);
    // Material identifiers must never interpolate into the neighbouring terrain.
    assert.equal(marked(a), marked(sample(indices, i + 1)));
    assert.equal(marked(a), marked(sample(indices, i + 2)));
  }
});

Given(
  'a level eight metre grid and a side road with measured banks',
  async function (this: Terraces) {
    const { Terrain } = await import(world.href);
    const x = [8, 12, 16, 20, 24, 28, 32, 36, 40];
    this.mesh = new Terrain({
      cells: 8,
      step: 8,
      tiles: [{ x: 0, z: 0, heights: Array(81).fill(20) }],
      route: [
        [0, 10, 8],
        [20, 30, 8],
        [40, 50, 8],
      ],
      road: Array(3).fill([20, 0, 3, 0, 0]),
      streets: [x.map((u) => [u, 20, 32, 2])],
      streetBanks: [x.map(() => [2, -3])],
    });
  },
);

Then('only the nearby slope follows the two laser measurements', function (this: Terraces) {
  for (const x of [23.9, 24, 24.1]) {
    for (const [z, y] of [
      [22, 20],
      [27.65, 22],
      [32, 20],
      [36.35, 17],
      [42, 20],
    ] as const) {
      const actual = this.mesh.height(x, z);
      assert.ok(actual !== null && Math.abs(actual - y) < 0.05, String(actual));
    }
  }
});

interface Bend {
  footprints: { x: number; z: number }[][];
}
Given('a side road with a tight reversing bend', async function (this: Bend) {
  const mesh = new URL('../../apps/video2gpx/src/worldRoad.ts', import.meta.url);
  const { streetSections, crossSection } = await import(mesh.href);
  const path = streetSections([
    [0, 0, 0, 2],
    [-3.8, 0.3, 1, 2],
    [-7.5, 0.6, 2.5, 2],
    [-7.4, 0.7, 4.2, 2],
    [-4, 0.9, 5.8, 2],
    [0, 1.2, 6.2, 2],
    [4, 1.6, 6.8, 2],
  ]);
  this.footprints = [];
  for (const { a, b } of path) {
    const p = crossSection(a);
    const q = crossSection(b);
    this.footprints.push([p[0], q[0], q[5], p[5]]);
  }
});

Then('every swept shoulder has a convex footprint', function (this: Bend) {
  assert.ok(this.footprints.length > 6);
  for (const ring of this.footprints) {
    for (const [i, a] of ring.entries()) {
      const b = sample(ring, (i + 1) % 4);
      const c = sample(ring, (i + 2) % 4);
      assert.ok((b.x - a.x) * (c.z - b.z) > (b.z - a.z) * (c.x - b.x));
    }
  }
});

interface Verge {
  verge: { water: Float32Array; edges: Float32Array; slopes: Float32Array };
}
Given('a gently sloping side road across the terrain grid', async function (this: Verge) {
  const { Terrain } = await import(world.href);
  this.verge = new Terrain({
    cells: 32,
    step: 2,
    tiles: [{ x: -128, z: -128, heights: Array(33 * 33).fill(90) }],
    route: [
      [0, -110, -110],
      [20, -90, -110],
    ],
    road: Array(2).fill([90, 0, 3, 0, 0]),
    streets: [
      [
        [-65.013, 89.575, -86.821, 3.1],
        [-68.551, 89.544, -88.679, 3.1],
        [-72.086, 89.507, -90.544, 3.096],
        [-75.586, 89.48, -92.473, 3.075],
        [-79.047, 89.462, -94.476, 3.018],
      ],
    ],
  });
});
Then('tiny clipped triangles do not tilt the lighting of the verge', function (this: Verge) {
  const { water, edges, slopes } = this.verge;
  let tested = 0;
  for (const [i, edge] of edges.entries()) {
    if (water[i] !== -1.25 || edge > 0.6) continue;
    tested++;
    assert.ok(Math.hypot(sample(slopes, i * 2), sample(slopes, i * 2 + 1)) < 0.1);
  }
  assert.ok(tested > 0);
});

interface Crest {
  sections: { a: { x: number; height: number }; b: { x: number; height: number } }[];
}
Given('a side road climbing onto a short level terrace', async function (this: Crest) {
  const { streetSections } = await import(
    new URL('../../apps/video2gpx/src/worldRoad.ts', import.meta.url).href
  );
  this.sections = streetSections([10, 10.8, 10.8, 10].map((y, i) => [4 * i, y, 0, 2]));
});
Then(
  'the street softens the grade changes without crossing the measured levels',
  function (this: Crest) {
    let prev: number | undefined;
    const stations = new Map<number, number>();
    for (const { a, b } of this.sections) {
      stations.set(a.x, a.height);
      stations.set(b.x, b.height);
      const grade = (b.height - a.height) / (b.x - a.x);
      assert.ok(a.height >= 10 && a.height <= 10.8);
      if (a.x < 4) assert.ok(grade >= 0);
      else if (a.x < 8) assert.ok(Math.abs(grade) < 1e-8);
      else assert.ok(grade <= 0);
      if (prev !== undefined) assert.ok(Math.abs(grade - prev) < 0.15);
      prev = grade;
    }
    assert.deepEqual(
      [0, 4, 8, 12].map((x) => stations.get(x)),
      [10, 10.8, 10.8, 10],
    );
  },
);
