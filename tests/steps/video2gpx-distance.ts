// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';

interface Part {
  layer: string;
  mesh: { positions: Float32Array; indices: Uint32Array };
}
interface Scene {
  build: (ground: () => number | null) => Part[];
  parts: Part[];
  repeat: Part[];
}
Given('a mapped hillside with an orchard and a two-storey house', async function (this: Scene) {
  const url = new URL('../../apps/video2gpx/src/worldScenery.ts', import.meta.url);
  const { sceneryMeshes } = await import(url.href);
  const input = {
    trees: [[42, 16, 5, 2, 1]],
    houses: [
      {
        rings: [
          [
            [10, 0],
            [20, 0],
            [20, 10],
            [10, 10],
          ],
        ],
        roof: [
          [10, 0, 0],
          [20, 0, 0],
          [20, 10, 0],
          [10, 10, 0],
        ],
        triangles: [0, 1, 2, 0, 2, 3],
        height: 6,
        levels: 2,
        wallColor: [235, 206, 175],
        roofColor: [160, 125, 108],
      },
    ],
  };
  this.build = (ground) => sceneryMeshes(input, ground);
});
When('I build the distant landscape twice', function (this: Scene) {
  this.parts = this.build(() => 35);
  this.repeat = this.build(() => 35);
});
Then('the same trees and window openings appear on both passes', function (this: Scene) {
  assert.deepEqual(this.parts, this.repeat);
  const find = (layer: string) => this.parts.find((p) => p.layer === layer)?.mesh;
  assert.ok(find('trees')?.indices.length);
  assert.equal(find('windows')?.indices.length, 4 * 3 * 2 * 6);
});
Then('the roof and the facade can be inspected without the orchard', function (this: Scene) {
  const house = this.parts.find((p) => p.layer === 'houses')?.mesh;
  assert.ok(house);
  assert.equal(Math.max(...house.positions), 41);
  assert.equal(house.indices.length, 30);
});
When('the distant terrain has no elevation', function (this: Scene) {
  this.parts = this.build(() => null);
});
Then('no distant geometry floats over the gap', function (this: Scene) {
  assert.deepEqual(this.parts, []);
});

Given('a surveyed roof at the edge of a hillside road', async function (this: Scene) {
  const url = new URL('../../apps/video2gpx/src/worldScenery.ts', import.meta.url);
  const { sceneryMeshes } = await import(url.href);
  const house = {
    rings: [
      [
        [4, 0],
        [14, 0],
        [14, 10],
        [4, 10],
      ],
    ],
    roof: [
      [4, 0, 0],
      [14, 0, 0],
      [14, 10, 0],
      [4, 10, 0],
    ],
    triangles: [0, 1, 2, 0, 2, 3],
    height: 7,
    levels: 2,
    heightSource: 'lidar',
    wallColor: [235, 206, 175],
    roofColor: [160, 125, 108],
  };
  this.build = () =>
    sceneryMeshes(
      {
        trees: [],
        houses: [
          house,
          {
            ...house,
            rings: [
              [
                [4, 0],
                [-4, 0],
                [-4, 10],
                [4, 10],
              ],
            ],
          },
        ],
      },
      (x: number) => (Math.abs(x) < 3 ? null : x > 10 ? 39 : 35),
    );
});
Then(
  'the measured eaves follow the median terrain datum without a blanket setback',
  function (this: Scene) {
    const house = this.parts.find((p) => p.layer === 'houses')?.mesh;
    assert.ok(house);
    assert.equal(Math.max(...house.positions), 44);
  },
);
Then('a footprint crossing the pavement is excluded', function (this: Scene) {
  assert.equal(this.parts.filter((p) => p.layer === 'houses').length, 1);
});

Given('a low wing meeting a higher building along a roof step', async function (this: Scene) {
  const { sceneryMeshes } = await import(
    new URL('../../apps/video2gpx/src/worldScenery.ts', import.meta.url).href
  );
  const house = {
    rings: [
      [
        [0, 0],
        [12, 0],
        [12, 6],
        [0, 6],
      ],
    ],
    walls: [
      [
        [0, 0, -3],
        [6, 0, -3],
      ],
      [
        [6, 0, 0],
        [12, 0, 0],
      ],
      [
        [12, 0, 0],
        [12, 6, 0],
      ],
      [
        [12, 6, 0],
        [6, 6, 0],
      ],
      [
        [6, 6, -3],
        [0, 6, -3],
      ],
      [
        [0, 6, -3],
        [0, 0, -3],
      ],
    ],
    steps: [
      [
        [6, 0, -3],
        [6, 6, -3],
        [6, 6, 0],
        [6, 0, 0],
      ],
    ],
    roof: [
      [0, 0, -3],
      [6, 0, -3],
      [6, 6, -3],
      [0, 6, -3],
      [6, 0, 0],
      [12, 0, 0],
      [12, 6, 0],
      [6, 6, 0],
    ],
    triangles: [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7],
    height: 6,
    levels: 2,
    heightSource: 'lidar',
    wallColor: [235, 206, 175],
    roofColor: [160, 125, 108],
  };
  this.build = (ground) => sceneryMeshes({ trees: [], houses: [house] }, ground);
});
Then(
  'the roof step has a closed wall and no window extends above its wing',
  function (this: Scene) {
    const walls = this.parts.find((p) => p.layer === 'houses')?.mesh;
    const windows = this.parts.find((p) => p.layer === 'windows')?.mesh;
    assert.ok(walls && windows);
    assert.equal(walls.indices.length, (6 + 1) * 6 + 12);
    for (let i = 0; i < windows.positions.length; i += 3) {
      const x: number | undefined = windows.positions[i];
      const y: number | undefined = windows.positions[i + 1];
      assert.ok(x !== undefined && y !== undefined);
      if (x < 6) assert.ok(y < 38);
    }
    assert.equal(windows.indices.length, (6 + 12) * 6);
  },
);
