// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';

interface Example {
  manifest: {
    project: string;
    start: number;
    step: number;
    count: number;
    track: {
      frames: number[][];
      poses: unknown[];
      samples: number[][];
      size: number[];
      lens: number[];
      height: number;
    };
  };
  ride: unknown;
  received: number[];
  api: {
    hybridManifest: (m: unknown, project: string) => unknown;
    hybridPart: (ride: unknown, time: number) => number | undefined;
    hybridStream: (
      ride: unknown,
      read: (i: number) => Promise<ArrayBuffer>,
      display: (mesh: unknown, i: number) => void,
      fail: (s: string) => void,
    ) => { show(t: number): void; clear(): void };
    hybridMesh: (
      b: ArrayBuffer,
    ) => Record<'positions' | 'indices' | 'slopes' | 'surface', Float32Array | Uint32Array>;
  };
}
const moduleUrl = new URL('../../apps/video2gpx/src/worldHybrid.ts', import.meta.url);

function triangle() {
  const bytes = new ArrayBuffer(76);
  new Uint32Array(bytes).set([0x41473256, 3, 1, 1]);
  new Float32Array(bytes, 16, 9).set([1, 2, 3, 2, 2, 3, 1, 2, 4]);
  new Uint8Array(bytes, 52, 12).set([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255]);
  new Uint32Array(bytes, 64).set([0, 1, 2]);
  return bytes;
}

Given('a Variant A ride from 29 to 329 seconds', async function (this: Example) {
  this.api = await import(moduleUrl.href);
  this.manifest = {
    project: 'coast',
    start: 29,
    step: 15,
    count: 20,
    track: {
      size: [1280, 720],
      lens: [756, 762, 640, 360],
      height: 1.375,
      samples: [],
      poses: [],
      frames: [],
    },
  };
  const t = this.manifest.track;
  for (let i = 0; i <= 3000; i++) {
    const time = 29 + i / 10;
    t.samples.push([time, i, 0]);
    t.poses.push({
      t: time,
      C: [i, 0, 0],
      R: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      block: 0,
    });
    t.frames.push([time, 0, i, 0, 0, 0, 0, 0, 1, 0, 0]);
  }
  this.ride = this.api.hybridManifest(this.manifest, 'coast');
});
Then(
  'the displayed parts at 29, 43.99, 44, 240 and 329 seconds are 0, 0, 1, 14 and 19',
  function (this: Example) {
    assert.deepEqual(
      [29, 43.99, 44, 240, 329].map((t) => this.api.hybridPart(this.ride, t)),
      [0, 0, 1, 14, 19],
    );
  },
);
Then('it has no mesh at 28 or 330 seconds', function (this: Example) {
  for (const t of [28, 330]) assert.equal(this.api.hybridPart(this.ride, t), undefined);
});
When(
  'I seek from 45 to 240 seconds and the earlier transfer finishes last',
  async function (this: Example) {
    const pending = new Map<number, (value: ArrayBuffer) => void>();
    this.received = [];
    const stream = this.api.hybridStream(
      this.ride,
      (i) => new Promise((resolve) => pending.set(i, resolve)),
      (mesh, i) => {
        if (mesh) this.received.push(i);
      },
      assert.fail,
    );
    stream.show(45);
    stream.show(240);
    const resolve14 = pending.get(14);
    assert.ok(resolve14);
    resolve14(triangle());
    await new Promise((resolve) => setImmediate(resolve));
    const resolve1 = pending.get(1);
    assert.ok(resolve1);
    resolve1(triangle());
    await new Promise((resolve) => setImmediate(resolve));
    stream.clear();
  },
);
Then('Godot only receives the mesh for part 14', function (this: Example) {
  assert.deepEqual(this.received, [14]);
});
Then('the triangle keeps its positions, indices and RGB', function (this: Example) {
  const mesh = this.api.hybridMesh(triangle());
  assert.equal(mesh.positions.buffer.byteLength, 36);
  assert.equal(mesh.indices.buffer.byteLength, 12);
  assert.deepEqual([...mesh.positions], [1, 2, 3, 2, 2, 3, 1, 2, 4]);
  assert.deepEqual([...mesh.indices], [0, 1, 2]);
  assert.deepEqual([...mesh.slopes], [1, 0, 0, 1, 0, 0]);
  assert.deepEqual([...mesh.surface], [-128, 0, -128, 0, -128, 1]);
});
Then('a truncated mesh or an invalid vertex index is rejected', function (this: Example) {
  assert.throws(() => this.api.hybridMesh(triangle().slice(0, 75)));
  const invalid = triangle();
  new Uint32Array(invalid, 64)[2] = 3;
  assert.throws(() => this.api.hybridMesh(invalid));
});
Then('a different project or an incomplete camera path is rejected', function (this: Example) {
  assert.throws(() => this.api.hybridManifest(this.manifest, 'elsewhere'));
  this.manifest.track.frames.splice(1000, 10);
  assert.throws(() => this.api.hybridManifest(this.manifest, 'coast'));
});

const merged = { project: 'coast', start: 29, end: 329, parts: 2 };
function fusedTriangle() {
  const b = new ArrayBuffer(16 + 28 * 3 + 12);
  new Uint32Array(b).set([0x46473256, 3, 1, 0]);
  new Float32Array(b, 16, 21).set([
    0, 5.125, 1, 1, 5, 1, 1, 5, 0, 0.5, 1, 0.5, 1, 0.5, 1, -128, 0.75, -128, 0.75, -128, 0.75,
  ]);
  new Uint32Array(b, 100).set([0, 1, 2]);
  return b;
}
Then(
  'a fused landscape must match that project and the entire ride',
  async function (this: Example) {
    const { fusionParts } = await import(moduleUrl.href);
    assert.equal(fusionParts(this.ride, merged), 2);
    for (const invalid of [
      { end: 300 },
      { start: 0 },
      { project: 'other' },
      { parts: 0 },
      { parts: 65 },
    ]) {
      assert.throws(() => fusionParts(this.ride, { ...merged, ...invalid }));
    }
  },
);
Then(
  'its terrain attributes and its surveyed road height reach Godot intact',
  async function (this: Example) {
    const { fusionMeshes } = await import(moduleUrl.href);
    const meshes = await fusionMeshes(2, async () => fusedTriangle());
    assert.equal(meshes.length, 2);
    assert.equal(meshes[0].positions[1], 5.125);
    assert.deepEqual([...meshes[1].surface], [-128, 0.75, -128, 0.75, -128, 0.75]);
    assert.equal(meshes[1].indices.buffer.byteLength, 12);
  },
);
Then('an incomplete landscape cannot replace the original', async function (this: Example) {
  const { fusionMeshes } = await import(moduleUrl.href);
  await assert.rejects(
    fusionMeshes(2, async (i: number) => (i === 1 ? triangle() : fusedTriangle())),
  );
  const bad = fusedTriangle();
  new Uint32Array(bad, 100)[0] = 9;
  await assert.rejects(fusionMeshes(1, async () => bad));
});

Then(
  'Fusion 2 and its comparison read different revisions of the same ride',
  async function (this: Example) {
    const { fusionSources } = await import(moduleUrl.href);
    const seen: string[] = [];
    const sources = await fusionSources(this.ride, async (i: number | null, revision: string) => {
      seen.push(revision);
      if (i === null) return new TextEncoder().encode(JSON.stringify(merged)).buffer;
      return fusedTriangle();
    });
    assert.equal(sources.fusion.parts, 2);
    assert.equal(sources['fusion-2'].parts, 2);
    await sources['fusion-2'].read(1);
    await sources.fusion.read(1);
    assert.deepEqual(seen.slice(-2), ['fusion-2', 'fusion']);
  },
);
Then('a mismatched second revision is rejected independently', async function (this: Example) {
  const { fusionSources } = await import(moduleUrl.href);
  const sources = await fusionSources(
    this.ride,
    async (_i: number | null, key: string) =>
      new TextEncoder().encode(JSON.stringify({ ...merged, end: key === 'fusion' ? 329 : 300 }))
        .buffer,
  );
  assert.equal(sources.fusion.parts, 2);
  assert.equal(sources['fusion-2'], undefined);
  assert.match(sources.error, /Fusion/);
});

Then(
  'the available world stages are LiDAR with road, Variant A and each installed fusion',
  async function (this: Example) {
    const { worldStages } = await import(moduleUrl.href);
    const base = [['lidar', 'LiDAR mit Straße']];
    const variant = [...base, ['hybrid', 'Variante A']];
    const second = ['fusion-2', 'Fusion 2'];
    assert.deepEqual(worldStages(), base);
    assert.deepEqual(worldStages({ ride: this.ride }), variant);
    assert.deepEqual(worldStages({ ride: this.ride, 'fusion-2': {} }), [...variant, second]);
    assert.deepEqual(worldStages({ ride: this.ride, fusion: {}, 'fusion-2': {} }), [
      ...variant,
      ['fusion', 'Fusion'],
      second,
    ]);
  },
);
Then(
  'moving along the route selects the matching reconstruction interval by distance',
  async function (this: Example) {
    const { timeAtStation } = await import(moduleUrl.href);
    for (const [distance, time] of [
      [0, 29],
      [149.5, 43.95],
      [150, 44],
      [3000, 329],
    ]) {
      assert.equal(timeAtStation(this.manifest.track, distance), time);
    }
    assert.equal(timeAtStation(this.manifest.track, 3001), undefined);
    assert.equal(timeAtStation(this.manifest.track, -1), undefined);
  },
);
