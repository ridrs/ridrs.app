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
  type PieceMesh,
  type Place,
  selectPieces,
  surfaceAt,
  TERRAIN,
  Terrain,
  TerrainPieces,
  tileXY,
} from '@ridrs/road-view';
import { waitFor, within } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';

/*
 * The terrain of the road view (ADR 0161), headless: the test route's terrain file as video2gpx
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
  "the downloaded route's folder holds the terrain file of tests\\/fixtures\\/terrain",
  async function (this: RidrsWorld) {
    await copyFile(
      resolve(FIXTURE, 'terrain.pmtiles'),
      join(await downloadedRouteFolder(), 'terrain.pmtiles'),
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

Then('the route world credits no terrain', async function (this: RidrsWorld) {
  const root = this.uiViews[0]?.root;
  assert.ok(root, 'Expected the app to be shown');
  // The terrain file is looked for as the route loads; give a missing one time to fail.
  await new Promise((done) => setTimeout(done, 200));
  assert.equal(within(root).queryByTestId('route-terrain-credits'), null);
});
