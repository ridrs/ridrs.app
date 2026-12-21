// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from 'node:assert/strict';
import { Given, Then } from '@cucumber/cucumber';

interface Coast {
  scene: {
    vertices: Float32Array;
    edges: Float32Array;
    indices: Uint32Array;
    height(x: number, z: number): number;
    ground(x: number, z: number): number;
  };
}

Given(
  'a Video2GPX beach with missing laser samples, a measured cliff and a high inland point',
  async function (this: Coast) {
    const world = new URL('../../apps/video2gpx/src/world.ts', import.meta.url);
    const { Terrain } = await import(world.href);
    const cells = 32;
    const tiles = [-64, 0].map((x) => {
      const heights = Array.from({ length: 33 ** 2 }, (_, i) => {
        const col = x + 2 * (i % 33);
        const z = 2 * Math.floor(i / 33);
        if (col === 40 && z === 40) return 32;
        return z >= 38 || z === 0 ? 50 : 1;
      });
      const fallback = heights.map((h) => (h === 50 ? '1' : '0')).join('');
      const shore = Array.from({ length: cells }, (_, i) => {
        const a = x + i * 2,
          b = a + 2;
        const left = heights[20 * 33 + i],
          right = heights[20 * 33 + i + 1];
        return {
          cell: 20 * cells + i,
          level: 0,
          land: [a, 40, left, b, 40, right, a, 41, 0, b, 40, right, b, 41, 0, a, 41, 0],
          water: [a, 41, 0, b, 41, 0, a, 42, 1, b, 41, 0, b, 42, 1, a, 42, 1],
        };
      });
      return { x, z: 0, heights, fallback, shore, wet: [[0, [21 * cells, 11 * cells]]] };
    });
    const data = {
      tiles,
      cells,
      step: 2,
      route: [
        [0, 0, 10],
        [16, 16, 10],
      ],
    };
    const source = JSON.stringify(data);
    this.scene = new Terrain(data);
    assert.equal(JSON.stringify(data), source);
  },
);

Then(
  'the sea meets the low beach without columns in the grid or cut triangles',
  function (this: Coast) {
    const t = this.scene;
    assert.equal(t.height(0, 43), 0);
    assert.equal(t.ground(0, 40), 50);
    for (const z of [38, 40, 40.5]) {
      assert.ok(t.height(0, z) >= 0 && t.height(0, z) < 3);
    }
    const copies = [...new Set(t.indices)].filter(
      (i) => t.vertices[i * 3] === 0 && t.vertices[i * 3 + 2] === 40,
    );
    assert.ok(copies.length >= 4);
    assert.ok(copies[0] !== undefined);
    for (const i of copies) assert.equal(t.vertices[i * 3 + 1], t.vertices[copies[0] * 3 + 1]);
  },
);

Then(
  'the coastal correction preserves the measured cliff and inland point',
  function (this: Coast) {
    assert.equal(this.scene.height(40, 40), 32);
    assert.equal(this.scene.height(0, 0), 50);
  },
);

Then('the beach material fades inland beyond the cut cells', function (this: Coast) {
  const edge = (row: number) => {
    const value = this.scene.edges[33 * row + 32];
    assert.ok(value !== undefined);
    return value;
  };
  assert.ok(edge(20) > edge(15) && edge(15) > edge(0));
  assert.equal(edge(0), 100);
});

interface Offshore {
  distances: Float32Array;
  mesh: { positions: Float32Array; surface: Float32Array };
}
Given(
  'a low coarse headland overlapping mapped sea outside the corridor',
  async function (this: Offshore) {
    const world = new URL('../../apps/video2gpx/src/world.ts', import.meta.url);
    const { Terrain } = await import(world.href);
    const ring = { x0: 90, z0: 90, step: 20, rows: 4, cols: 4, heights: Array(16).fill(20) };
    const t = new Terrain({
      cells: 4,
      step: 2,
      route: [
        [0, 0, 0],
        [4, 4, 0],
      ],
      tiles: [{ x: 0, z: 0, heights: Array(25).fill(2) }],
      offshore: [
        {
          x: 256,
          z: 256,
          size: 512,
          level: 0,
          points: [0, 121, 512, 121, 0, 512, 512, 121, 512, 512, 0, 512],
        },
      ],
      horizon: { rings: [ring] },
    });
    this.distances = t.water.filter((d: number) => d >= 0);
    this.mesh = t.ranges.find((r: { objects?: unknown }) => r.objects).objects;
  },
);

Then(
  'the coarse terrain stays below the sea and its dry neighbour takes the beach material',
  function (this: Offshore) {
    const { positions, surface } = this.mesh;
    for (let i = 0; i < positions.length / 3; i++) {
      const z = positions[3 * i + 2];
      const y = positions[3 * i + 1];
      assert.ok(z !== undefined && y !== undefined);
      if (z > 121) assert.ok(y < 0);
      if (z === 110) {
        assert.equal(y, 2);
        const material = surface[2 * i];
        assert.ok(material !== undefined && material > 100);
      }
    }
  },
);

Then(
  'shallow water also fades into deep blue across the offshore triangles',
  function (this: Offshore) {
    assert.ok(this.distances.includes(0));
    assert.ok(this.distances.some((d) => d > 0 && d < 24));
    assert.ok(this.distances.includes(32));
  },
);
