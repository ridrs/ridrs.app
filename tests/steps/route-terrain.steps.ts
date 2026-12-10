// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { copyFile, readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Given, Then, When } from '@cucumber/cucumber';
import { buildTrack, EARTH_RADIUS, parseRouteLine, type Track } from '@ridrs/ride';
import {
  airOf,
  bytesSource,
  type LinePlace,
  lineOf,
  loadAround,
  type Mesh,
  NO_STRUCTURES,
  type Origin,
  type PieceMesh,
  type Place,
  pointAt,
  ROAD,
  RoadWindow,
  STRUCTURE,
  sectionAt,
  selectPieces,
  surfaceAt,
  TERRAIN,
  Terrain,
  TerrainPieces,
  tileXY,
  type Vec3,
} from '@ridrs/road-view';
import { waitFor, within } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';

/*
 * The terrain of the road view (ADR 0163), headless: the test route's terrain file as video2gpx
 * route-terrain writes it (tests/fixtures/terrain/make-fixture.py), read as the route world reads
 * it, and the pieces the view would draw around the rider.
 */

const FIXTURE = resolve(import.meta.dirname, '../fixtures/terrain');
const PER_DEGREE = (Math.PI / 180) * EARTH_RADIUS;

interface Scenario {
  track: Track;
  terrain: Terrain;
  eye?: LinePlace;
  meshes: PieceMesh[];
  road?: { readonly origin: Origin; readonly mesh: Mesh };
}

const scenarios = new WeakMap<RidrsWorld, Scenario>();

function scenario(world: RidrsWorld): Scenario {
  const found = scenarios.get(world);
  assert.ok(found, 'no route was given');
  return found;
}

/** A place `east` m east of `place`. */
function eastOf(place: Place, east: number): Place {
  return {
    latitude: place.latitude,
    longitude: place.longitude + east / (PER_DEGREE * Math.cos((place.latitude * Math.PI) / 180)),
  };
}

/** m between two places (equirectangular). */
function between(a: Place, b: Place): number {
  const k = Math.cos((a.latitude * Math.PI) / 180);
  return Math.hypot((b.longitude - a.longitude) * k, b.latitude - a.latitude) * PER_DEGREE;
}

/** The corners of a piece, as places. */
function bounds(mesh: PieceMesh) {
  const n = TERRAIN.grid;
  return {
    north: mesh.latitudes[0] as number,
    south: mesh.latitudes[n] as number,
    west: mesh.longitudes[0] as number,
    east: mesh.longitudes[n] as number,
  };
}

/** m from a place to the nearest point of a piece. */
function distanceToPiece(place: Place, mesh: PieceMesh): number {
  const b = bounds(mesh);
  const nearest = {
    latitude: Math.min(Math.max(place.latitude, b.south), b.north),
    longitude: Math.min(Math.max(place.longitude, b.west), b.east),
  };
  return between(place, nearest);
}

Given('the test route with its terrain file', async function (this: RidrsWorld) {
  const gpx = await readFile(resolve(FIXTURE, 'route.gpx'), 'utf8');
  const track = buildTrack(parseRouteLine(gpx).points);
  const bytes = new Uint8Array(await readFile(resolve(FIXTURE, 'terrain.pmtiles')));
  const terrain = await Terrain.open(bytesSource(bytes, 'terrain.pmtiles'));
  scenarios.set(this, { track, terrain, meshes: [] });
});

When(
  'the terrain is loaded for the rider at {int} m',
  async function (this: RidrsWorld, at: number) {
    const s = scenario(this);
    const eye = lineOf(s.track).at(at);
    s.eye = eye;
    await loadAround(s.terrain, eye);
    const pieces = new TerrainPieces(s.terrain);
    s.meshes = pieces.at(eye).meshes;
    assert.equal(
      s.meshes.length,
      selectPieces(s.terrain, eye).length,
      'every piece has its heights',
    );
  },
);

When(
  'the view asks for the pieces around the rider at {int} m, frame by frame, nothing loaded before',
  function (this: RidrsWorld, at: number) {
    const s = scenario(this);
    s.eye = lineOf(s.track).at(at);
  },
);

Then(
  'within {int} frames every piece around the rider has its heights',
  async function (this: RidrsWorld, frames: number) {
    const s = scenario(this);
    const eye = s.eye as LinePlace;
    const pieces = new TerrainPieces(s.terrain);
    let drawn = 0;
    for (let frame = 0; frame < frames; frame += 1) {
      drawn = pieces.at(eye, 8).meshes.length;
      const wanted = selectPieces(s.terrain, eye).length;
      if (wanted > 0 && drawn === wanted) return;
      // A frame: the tiles asked for arrive in between.
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    assert.fail(
      `after ${frames} frames ${drawn} pieces have heights, of ${selectPieces(s.terrain, eye).length}`,
    );
  },
);

Then(
  'within {int} m of the road the terrain lies {float} m under the road, to {float} m',
  function (this: RidrsWorld, within: number, under: number, tolerance: number) {
    const s = scenario(this);
    const road = s.eye as LinePlace;
    for (let east = -within; east <= within; east += 0.5) {
      const place = eastOf(road, east);
      const height = s.terrain.heightAt(place.latitude, place.longitude);
      assert.ok(height !== undefined, `no terrain ${east} m east of the road`);
      assert.ok(
        Math.abs(height - (road.elevation - under)) <= tolerance,
        `${east} m east of the road the terrain lies at ${height.toFixed(2)} m, the road at ${road.elevation.toFixed(2)} m`,
      );
    }
  },
);

Then(
  "{int} m east of the road the terrain is the valley's side with its trees, to {int} m",
  function (this: RidrsWorld, east: number, tolerance: number) {
    const s = scenario(this);
    const road = s.eye as LinePlace;
    const place = eastOf(road, east);
    const height = s.terrain.heightAt(place.latitude, place.longitude) as number;
    const valley = road.elevation + 0.2 * east + 15;
    assert.ok(
      Math.abs(height - valley) <= tolerance,
      `${height.toFixed(1)} m, the valley's side ${valley.toFixed(1)} m`,
    );
  },
);

Then(
  'above the road at {int} m the terrain lies more than {int} m above the road',
  function (this: RidrsWorld, at: number, above: number) {
    const s = scenario(this);
    const road = lineOf(s.track).at(at);
    const height = s.terrain.heightAt(road.latitude, road.longitude) as number;
    assert.ok(
      height > road.elevation + above,
      `the terrain at ${height.toFixed(1)} m, the road at ${road.elevation.toFixed(1)} m`,
    );
  },
);

Then(
  "within {int} m of the eye the terrain's points are at most {int} m apart",
  function (this: RidrsWorld, within: number, apart: number) {
    const s = scenario(this);
    const near = s.meshes.filter((mesh) => distanceToPiece(s.eye as Place, mesh) <= within);
    assert.ok(near.length > 0, 'no piece near the eye');
    for (const mesh of near) {
      assert.ok(
        mesh.spacing <= apart,
        `a piece at zoom ${mesh.key.z}: ${mesh.spacing.toFixed(1)} m`,
      );
    }
  },
);

Then(
  'beyond {int} km of the eye they are more than {int} m apart',
  function (this: RidrsWorld, beyond: number, apart: number) {
    const s = scenario(this);
    const far = s.meshes.filter((mesh) => distanceToPiece(s.eye as Place, mesh) > beyond * 1000);
    assert.ok(far.length > 0, 'no piece that far');
    for (const mesh of far) {
      assert.ok(
        mesh.spacing > apart,
        `a piece at zoom ${mesh.key.z}: ${mesh.spacing.toFixed(1)} m`,
      );
    }
  },
);

Then(
  "the terrain's pieces cover the ground around the eye once, without overlapping",
  function (this: RidrsWorld) {
    const s = scenario(this);
    const eye = s.eye as Place;
    // The coarsest tiles the file has around the eye bound the terrain; inside them every place
    // lies in exactly one piece.
    const coarsest = s.terrain.zooms.at(-1) as number;
    let checked = 0;
    for (let north = -5000; north <= 5000; north += 97) {
      for (let east = -5000; east <= 5000; east += 97) {
        const place = eastOf(
          { latitude: eye.latitude + north / PER_DEGREE, longitude: eye.longitude },
          east,
        );
        const [fx, fy] = tileXY(place.latitude, place.longitude, coarsest);
        if (!s.terrain.loaded(coarsest, Math.floor(fx), Math.floor(fy))) continue;
        const holding = s.meshes.filter((mesh) => {
          const [px, py] = tileXY(place.latitude, place.longitude, mesh.key.z);
          return Math.floor(px) === mesh.key.x && Math.floor(py) === mesh.key.y;
        });
        assert.equal(holding.length, 1, `${north} m north, ${east} m east of the eye`);
        checked += 1;
      }
    }
    assert.ok(checked > 1000, `only ${checked} places checked`);
  },
);

Then(
  'along every edge of a piece its skirt reaches below the neighbouring piece',
  function (this: RidrsWorld) {
    const s = scenario(this);
    const n = TERRAIN.grid;
    const holding = (place: Place, except: PieceMesh) =>
      s.meshes.find((mesh) => {
        if (mesh === except) return false;
        const [px, py] = tileXY(place.latitude, place.longitude, mesh.key.z);
        return Math.floor(px) === mesh.key.x && Math.floor(py) === mesh.key.y;
      });
    let edges = 0;
    for (const mesh of s.meshes) {
      const b = bounds(mesh);
      const nudge = 1e-7;
      for (let i = 0; i <= n; i += 1) {
        const latitude = mesh.latitudes[i] as number;
        const longitude = mesh.longitudes[i] as number;
        for (const [place, row, col] of [
          [{ latitude: b.north + nudge, longitude }, 0, i],
          [{ latitude: b.south - nudge, longitude }, n, i],
          [{ latitude, longitude: b.west - nudge }, i, 0],
          [{ latitude, longitude: b.east + nudge }, i, n],
        ] as const) {
          const neighbour = holding(place, mesh);
          if (!neighbour) continue;
          const own = mesh.heights[row * (n + 1) + col] as number;
          const theirs = surfaceAt(neighbour, place.latitude, place.longitude);
          edges += 1;
          assert.ok(
            own - mesh.skirt < theirs,
            `a piece of zoom ${mesh.key.z} at ${own.toFixed(1)} m, its skirt ${mesh.skirt.toFixed(1)} m, its neighbour of zoom ${neighbour.key.z} at ${theirs.toFixed(1)} m`,
          );
        }
      }
    }
    assert.ok(edges > 100, `only ${edges} edge points have a neighbour`);
  },
);

Then(
  'the view draws no plain, sees {int} km and fogs at {int} km',
  function (this: RidrsWorld, far: number, fog: number) {
    const air = airOf(scenario(this).terrain);
    assert.deepEqual(air, { plain: false, far: far * 1000, fog: fog * 1000 });
  },
);

Then(
  'a route without a terrain file is drawn on the plain, seeing {int} km and fogging at {float} km',
  function (this: RidrsWorld, far: number, fog: number) {
    assert.deepEqual(airOf(undefined), { plain: true, far: far * 1000, fog: fog * 1000 });
  },
);

Then(
  "the terrain's credits are {string} and {string}",
  function (this: RidrsWorld, first: string, second: string) {
    assert.deepEqual([...scenario(this).terrain.credits].sort(), [first, second].sort());
  },
);

/** The folder of the downloaded route: where its `route.gpx` lies in the scenario's media. */
async function downloadedRouteFolder(): Promise<string> {
  const media = process.env.RIDRS_MEDIA_DIR;
  assert.ok(media, 'no media folder');
  const found = (await readdir(media, { recursive: true, withFileTypes: true })).find(
    (entry) => entry.isFile() && entry.name === 'route.gpx',
  );
  assert.ok(found, 'no route was downloaded');
  return found.parentPath;
}

Given(
  /^the downloaded route's folder holds the (terrain|world) file of tests\/fixtures\/terrain$/,
  async function (this: RidrsWorld, kind: string) {
    await copyFile(
      resolve(FIXTURE, `${kind}.pmtiles`),
      join(await downloadedRouteFolder(), `${kind}.pmtiles`),
    );
  },
);

Then(
  'eventually the route world credits the terrain to {string} and {string}',
  async function (this: RidrsWorld, first: string, second: string) {
    const root = this.uiViews[0]?.root;
    assert.ok(root, 'Expected the app to be shown');
    await waitFor(
      () => {
        const credits = within(root).getByTestId('route-terrain-credits').textContent ?? '';
        assert.ok(credits.includes(first) && credits.includes(second), credits);
      },
      { timeout: 5000 },
    );
  },
);

Then(
  'eventually the route world credits the world to {string} and {string}',
  async function (this: RidrsWorld, first: string, second: string) {
    const root = this.uiViews[0]?.root;
    assert.ok(root, 'Expected the app to be shown');
    await waitFor(
      () => {
        const credits = within(root).getByTestId('route-world-credits').textContent ?? '';
        assert.ok(credits.includes(first) && credits.includes(second), credits);
      },
      { timeout: 5000 },
    );
  },
);

Then('the route world credits no world', async function (this: RidrsWorld) {
  const root = this.uiViews[0]?.root;
  assert.ok(root, 'Expected the app to be shown');
  await new Promise((done) => setTimeout(done, 200));
  assert.equal(within(root).queryByTestId('route-world-credits'), null);
});

Then('the route world credits no terrain', async function (this: RidrsWorld) {
  const root = this.uiViews[0]?.root;
  assert.ok(root, 'Expected the app to be shown');
  // The terrain file is looked for as the route loads; give a missing one time to fail.
  await new Promise((done) => setTimeout(done, 200));
  assert.equal(within(root).queryByTestId('route-terrain-credits'), null);
});

/* Tunnels and bridges (ADR 0163, stage 3): the road built with the terrain's structures, probed by rays. */

/** The nearest hit of a ray from `from` along `along` (a unit vector) with the road's triangles; m along it. */
function hit(mesh: Mesh, from: Vec3, along: Vec3): number | undefined {
  const p = mesh.positions;
  let nearest: number | undefined;
  for (let i = 0; i + 8 < mesh.count * 3; i += 9) {
    const a: Vec3 = [p[i] as number, p[i + 1] as number, p[i + 2] as number];
    const e1: Vec3 = [
      (p[i + 3] as number) - a[0],
      (p[i + 4] as number) - a[1],
      (p[i + 5] as number) - a[2],
    ];
    const e2: Vec3 = [
      (p[i + 6] as number) - a[0],
      (p[i + 7] as number) - a[1],
      (p[i + 8] as number) - a[2],
    ];
    const h: Vec3 = [
      along[1] * e2[2] - along[2] * e2[1],
      along[2] * e2[0] - along[0] * e2[2],
      along[0] * e2[1] - along[1] * e2[0],
    ];
    const det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
    if (Math.abs(det) < 1e-9) continue;
    const f = 1 / det;
    const sv: Vec3 = [from[0] - a[0], from[1] - a[1], from[2] - a[2]];
    const u = f * (sv[0] * h[0] + sv[1] * h[1] + sv[2] * h[2]);
    if (u < 0 || u > 1) continue;
    const q: Vec3 = [
      sv[1] * e1[2] - sv[2] * e1[1],
      sv[2] * e1[0] - sv[0] * e1[2],
      sv[0] * e1[1] - sv[1] * e1[0],
    ];
    const v = f * (along[0] * q[0] + along[1] * q[1] + along[2] * q[2]);
    if (v < 0 || u + v > 1) continue;
    const t = f * (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]);
    if (t > 1e-6 && (nearest === undefined || t < nearest)) nearest = t;
  }
  return nearest;
}

function built(world: RidrsWorld) {
  const s = scenario(world);
  assert.ok(s.road, 'no road was built');
  return { s, road: s.road };
}

/** The road's centre at `distance`, `above` m up and `offset` m to the right, and its right vector. */
function onRoad(
  world: RidrsWorld,
  distance: number,
  offset: number,
  above: number,
): { at: Vec3; right: Vec3 } {
  const { s, road } = built(world);
  const section = sectionAt(s.track, road.origin, distance);
  const c = pointAt(s.track, road.origin, distance);
  const r = section.right;
  return { at: [c[0] + r[0] * offset, c[1] + above, c[2] + r[2] * offset], right: r };
}

/** Every `step` m from `from` to `to`. */
const every = (from: number, to: number, step = 5) => {
  const out: number[] = [];
  for (let d = from; d <= to + 1e-9; d += step) out.push(d);
  return out;
};

Then(
  'the road knows a tunnel from {int} m to {int} m and a bridge from {int} m to {int} m, to {int} m',
  function (this: RidrsWorld, t0: number, t1: number, b0: number, b1: number, within: number) {
    const { tunnels, bridges } = scenario(this).terrain.structures;
    assert.equal(tunnels.length, 1);
    assert.equal(bridges.length, 1);
    const [[ta, tb], [ba, bb]] = [
      tunnels[0] as readonly [number, number],
      bridges[0] as readonly [number, number],
    ];
    for (const [got, want] of [
      [ta, t0],
      [tb, t1],
      [ba, b0],
      [bb, b1],
    ] as const) {
      assert.ok(Math.abs(got - want) <= within, `${got} m, not ${want} m`);
    }
  },
);

Then('a route without a terrain file knows no tunnel and no bridge', function (this: RidrsWorld) {
  assert.deepEqual(NO_STRUCTURES, { tunnels: [], bridges: [] });
  const s = scenario(this);
  const plain = new RoadWindow(s.track).at(950);
  const { at } = (() => {
    s.road = { origin: plain.origin, mesh: plain.mesh };
    return onRoad(this, 950, 0, 0.05);
  })();
  assert.equal(hit(plain.mesh, at, [0, 1, 0]), undefined);
  s.road = undefined;
});

When(
  'the road is built with its tunnels and bridges around {int} m',
  function (this: RidrsWorld, at: number) {
    const s = scenario(this);
    const window = new RoadWindow(s.track, s.terrain.structures);
    const road = window.at(at);
    s.road = { origin: road.origin, mesh: road.mesh };
  },
);

Then(
  "from {int} m to {int} m a line straight up from the road's centre meets a vault {float} to {int} m above it",
  function (this: RidrsWorld, from: number, to: number, low: number, high: number) {
    const { road } = built(this);
    for (const d of every(from, to)) {
      const { at } = onRoad(this, d, 0, 0.05);
      const t = hit(road.mesh, at, [0, 1, 0]);
      assert.ok(t !== undefined && t + 0.05 >= low && t + 0.05 <= high, `at ${d} m: ${t}`);
    }
  },
);

Then(
  'from {int} m to {int} m a level line {float} m above the road meets a wall within {int} m of the centre on either side',
  function (this: RidrsWorld, from: number, to: number, above: number, within: number) {
    const { road } = built(this);
    for (const d of every(from, to)) {
      const { at, right } = onRoad(this, d, 0, above);
      for (const side of [-1, 1]) {
        const t = hit(road.mesh, at, [right[0] * side, 0, right[2] * side]);
        assert.ok(
          t !== undefined && t <= within,
          `at ${d} m to the ${side < 0 ? 'left' : 'right'}: ${t}`,
        );
      }
    }
  },
);

Then(
  "from {int} m to {int} m a line straight down just beyond the road's edge meets the tunnel's floor within {float} m",
  function (this: RidrsWorld, from: number, to: number, within: number) {
    const { road } = built(this);
    for (const d of every(from, to)) {
      for (const side of [-1, 1]) {
        const { at } = onRoad(this, d, side * (ROAD.width / 2 + 0.25), 0.01);
        const t = hit(road.mesh, at, [0, -1, 0]);
        assert.ok(
          t !== undefined && t <= within,
          `at ${d} m to the ${side < 0 ? 'left' : 'right'}: ${t}`,
        );
      }
    }
  },
);

Then(
  'from {int} m to {int} m a kerb {float} to {float} m high runs along either wall, at least {float} m wide',
  function (this: RidrsWorld, from: number, to: number, low: number, high: number, wide: number) {
    const { road } = built(this);
    const wall = STRUCTURE.tubeWidth / 2;
    for (const d of every(from, to)) {
      for (const side of [-1, 1]) {
        for (const offset of [wall - 0.05, wall - wide + 0.05]) {
          const { at } = onRoad(this, d, side * offset, 1);
          const t = hit(road.mesh, at, [0, -1, 0]);
          const height = t === undefined ? undefined : 1 - t;
          assert.ok(
            height !== undefined && height >= low && height <= high,
            `at ${d} m, ${offset} m to the ${side < 0 ? 'left' : 'right'}: ${height}`,
          );
        }
      }
    }
  },
);

Then(
  "at {int} m and at {int} m a line straight up from the road's centre meets nothing",
  function (this: RidrsWorld, first: number, second: number) {
    const { road } = built(this);
    for (const d of [first, second]) {
      assert.equal(hit(road.mesh, onRoad(this, d, 0, 0.05).at, [0, 1, 0]), undefined, `at ${d} m`);
    }
  },
);

Then(
  '{int} m into the tunnel the terrain lies under the road, to {float} m',
  function (this: RidrsWorld, into: number, tolerance: number) {
    const s = scenario(this);
    const [start] = s.terrain.structures.tunnels[0] as readonly [number, number];
    const road = lineOf(s.track).at(start + into);
    const h = s.terrain.heightAt(road.latitude, road.longitude) as number;
    assert.ok(
      Math.abs(h - road.elevation) <= tolerance,
      `${h.toFixed(2)} m, the road ${road.elevation.toFixed(2)} m`,
    );
  },
);

Then(
  '{int} m into the tunnel the terrain lies above the tube',
  function (this: RidrsWorld, into: number) {
    const s = scenario(this);
    const [start] = s.terrain.structures.tunnels[0] as readonly [number, number];
    const road = lineOf(s.track).at(start + into);
    const h = s.terrain.heightAt(road.latitude, road.longitude) as number;
    const top = STRUCTURE.wallHeight + STRUCTURE.vaultRise;
    assert.ok(
      h > road.elevation + top,
      `${h.toFixed(1)} m, the tube's top ${(road.elevation + top).toFixed(1)} m`,
    );
  },
);

Then(
  'at either mouth of the tunnel a portal stands around the tube, at least {int} m wide',
  function (this: RidrsWorld, wide: number) {
    const { s, road } = built(this);
    const [start, end] = s.terrain.structures.tunnels[0] as readonly [number, number];
    const p = road.mesh.positions;
    const top = STRUCTURE.wallHeight + STRUCTURE.vaultRise;
    for (const mouth of [start, end]) {
      const section = sectionAt(s.track, road.origin, mouth);
      const c = section.centre;
      const r = section.right;
      // Forward is the right vector turned a quarter to the left, seen from above.
      const f: Vec3 = [r[2], 0, -r[0]];
      let left = false;
      let right = false;
      let over = false;
      for (let i = 0; i < road.mesh.count; i += 1) {
        const v: Vec3 = [
          (p[i * 3] as number) - c[0],
          (p[i * 3 + 1] as number) - c[1],
          (p[i * 3 + 2] as number) - c[2],
        ];
        if (Math.abs(v[0] * f[0] + v[2] * f[2]) > ROAD.step) continue;
        const across = v[0] * r[0] + v[2] * r[2];
        left ||= across <= -(STRUCTURE.tubeWidth / 2 + wide) + 0.01;
        right ||= across >= STRUCTURE.tubeWidth / 2 + wide - 0.01;
        over ||= v[1] >= top + wide - 0.01;
      }
      assert.ok(left && right && over, `at ${mouth} m: left ${left}, right ${right}, over ${over}`);
    }
  },
);

Then(
  "from {int} m to {int} m a level line {float} m above the road meets a railing within {float} m beyond the road's edge on either side",
  function (this: RidrsWorld, from: number, to: number, above: number, beyond: number) {
    const { road } = built(this);
    for (const d of every(from, to)) {
      const { at, right } = onRoad(this, d, 0, above);
      for (const side of [-1, 1]) {
        const t = hit(road.mesh, at, [right[0] * side, 0, right[2] * side]);
        assert.ok(
          t !== undefined && t <= ROAD.width / 2 + beyond,
          `at ${d} m to the ${side < 0 ? 'left' : 'right'}: ${t}`,
        );
      }
    }
  },
);

Then(
  'at {int} m and at {int} m a level line {float} m above the road meets nothing within {int} m of the centre',
  function (this: RidrsWorld, first: number, second: number, above: number, within: number) {
    const { road } = built(this);
    for (const d of [first, second]) {
      const { at, right } = onRoad(this, d, 0, above);
      for (const side of [-1, 1]) {
        const t = hit(road.mesh, at, [right[0] * side, 0, right[2] * side]);
        assert.ok(t === undefined || t > within, `at ${d} m: ${t}`);
      }
    }
  },
);

Then(
  "from {int} m to {int} m a line straight down from the road's edge meets the deck within {float} m",
  function (this: RidrsWorld, from: number, to: number, within: number) {
    const { road } = built(this);
    for (const d of every(from, to)) {
      for (const side of [-1, 1]) {
        const { at } = onRoad(this, d, side * (ROAD.width / 2 - 0.3), -0.06);
        const t = hit(road.mesh, at, [0, -1, 0]);
        assert.ok(t !== undefined && t <= within, `at ${d} m: ${t}`);
      }
    }
  },
);

Then(
  'under the bridge piers stand at most {int} m apart, reaching at least {int} m down',
  function (this: RidrsWorld, apart: number, down: number) {
    const { s, road } = built(this);
    const [start, end] = s.terrain.structures.bridges[0] as readonly [number, number];
    const p = road.mesh.positions;
    const piers = new Set<number>();
    for (let i = 0; i < road.mesh.count; i += 1) {
      const v: Vec3 = [p[i * 3] as number, p[i * 3 + 1] as number, p[i * 3 + 2] as number];
      let best = start;
      let bestGap = Number.POSITIVE_INFINITY;
      for (let d = start - 5; d <= end + 5; d += 0.5) {
        const c = pointAt(s.track, road.origin, d);
        const gap = Math.hypot(v[0] - c[0], v[2] - c[2]);
        if (gap < bestGap) {
          bestGap = gap;
          best = d;
        }
      }
      if (bestGap > 10) continue;
      if (v[1] <= pointAt(s.track, road.origin, best)[1] - down) piers.add(Math.round(best));
    }
    const at = [...piers].sort((a, b) => a - b);
    assert.ok(at.length > 0, 'no pier');
    const gaps = [
      (at[0] as number) - start,
      ...at.slice(1).map((d, i) => d - (at[i] as number)),
      end - (at.at(-1) as number),
    ];
    assert.ok(
      gaps.every((gap) => gap <= apart + 2),
      `piers at ${at.join(', ')} m`,
    );
  },
);
