// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Given, Then, When } from '@cucumber/cucumber';
import { buildTrack, parseRouteLine, type Track } from '@ridrs/ride';
import {
  type Building,
  bytesSource,
  centreOf,
  groundOf,
  lineOf,
  loadAround,
  type Place,
  Terrain,
  type Tree,
  World,
  type WorldPart,
} from '@ridrs/road-view';
import type { RidrsWorld } from '../support/world.ts';

/*
 * The world along a route (ADR 0168), headless: the test world as video2gpx route-world writes it
 * (tests/fixtures/terrain/make-fixture.py), read as the route world reads it.
 */

const FIXTURE = resolve(import.meta.dirname, '../fixtures/terrain');
const PER_DEGREE = 111_195;
/** As far as the tests read the world around a place: beyond either corridor. */
const READ = 3000;

interface Scenario {
  track: Track;
  terrain: Terrain;
  world?: World;
  part?: WorldPart;
}
const scenarios = new WeakMap<RidrsWorld, Scenario>();
function scenario(world: RidrsWorld): Scenario {
  const found = scenarios.get(world);
  assert.ok(found, 'no route was given');
  return found;
}
function part(world: RidrsWorld): WorldPart {
  const found = scenario(world).part;
  assert.ok(found, 'the world was not read');
  return found;
}

/** The place `east` m east (negative: west) of the road at `at` m: the test route runs due north. */
function beside(track: Track, at: number, east: number): Place {
  const p = lineOf(track).at(at);
  return {
    latitude: p.latitude,
    longitude: p.longitude + east / (PER_DEGREE * Math.cos((p.latitude * Math.PI) / 180)),
  };
}
function between(a: Place, b: Place): number {
  const k = Math.cos((a.latitude * Math.PI) / 180);
  return Math.hypot((b.longitude - a.longitude) * k, b.latitude - a.latitude) * PER_DEGREE;
}
/** m east-west and north-south a footprint spans. */
function spanOf(footprint: readonly Place[]): [number, number] {
  const lats = footprint.map((p) => p.latitude);
  const lons = footprint.map((p) => p.longitude);
  const k = Math.cos(((lats[0] as number) * Math.PI) / 180);
  return [
    (Math.max(...lons) - Math.min(...lons)) * k * PER_DEGREE,
    (Math.max(...lats) - Math.min(...lats)) * PER_DEGREE,
  ];
}
function buildingNear(s: Scenario, place: Place): Building | undefined {
  return s.part?.buildings.find((b) => between(centreOf(b.footprint), place) < 3);
}
/** Whether a place lies inside a footprint (even-odd rule on lat/lon). */
function inside(place: Place, footprint: readonly Place[]): boolean {
  let within = false;
  for (let i = 0, j = footprint.length - 1; i < footprint.length; j = i, i += 1) {
    const a = footprint[i] as Place;
    const b = footprint[j] as Place;
    if (
      a.latitude > place.latitude !== b.latitude > place.latitude &&
      place.longitude <
        ((b.longitude - a.longitude) * (place.latitude - a.latitude)) / (b.latitude - a.latitude) +
          a.longitude
    )
      within = !within;
  }
  return within;
}

Given('the test route with its terrain and world files', async function (this: RidrsWorld) {
  const gpx = await readFile(resolve(FIXTURE, 'route.gpx'), 'utf8');
  const track = buildTrack(parseRouteLine(gpx).points);
  const open = async (name: string) =>
    bytesSource(new Uint8Array(await readFile(resolve(FIXTURE, name))), name);
  const terrain = await Terrain.open(await open('terrain.pmtiles'));
  const world = await World.open(await open('world.pmtiles'));
  scenarios.set(this, { track, terrain, world });
});

When('the world is read around {int} m', async function (this: RidrsWorld, at: number) {
  const s = scenario(this);
  assert.ok(s.world, 'the route has no world file');
  s.part = await s.world.around(lineOf(s.track).at(at), READ);
});

When(
  'a route without a world file is read around {int} m',
  function (this: RidrsWorld, _at: number) {
    // As the route world does where a route has no world file: nothing to draw.
    const s = scenario(this);
    delete s.world;
    s.part = { buildings: [], trees: [] };
  },
);

When('the terrain is loaded around {int} m', async function (this: RidrsWorld, at: number) {
  const s = scenario(this);
  await loadAround(s.terrain, lineOf(s.track).at(at));
});

Then(
  'the world has a building {int} m {word} of the road at {int} m, {int} by {int} m, {int} m high to {float} m, with a {word} roof',
  function (
    this: RidrsWorld,
    off: number,
    side: string,
    at: number,
    wide: number,
    deep: number,
    high: number,
    tolerance: number,
    roof: string,
  ) {
    const s = scenario(this);
    const place = beside(s.track, at, side === 'west' ? -off : off);
    const building = buildingNear(s, place);
    assert.ok(building, `no building at ${at} m, ${off} m ${side}`);
    const [ew, ns] = spanOf(building.footprint);
    assert.ok(Math.abs(ew - wide) < 0.5 && Math.abs(ns - deep) < 0.5, `${ew} × ${ns} m`);
    assert.ok(Math.abs(building.height - high) <= tolerance, `${building.height} m high`);
    assert.equal(building.roof, roof);
  },
);

Then(
  'the building at {int} m stands on the lowest ground under its walls, to {float} m',
  function (this: RidrsWorld, at: number, tolerance: number) {
    const s = scenario(this);
    const building = part(this).buildings.find(
      (b) => Math.abs(between(centreOf(b.footprint), lineOf(s.track).at(at)) - 30) < 10,
    );
    assert.ok(building, `no building beside ${at} m`);
    const ground = groundOf(s.terrain, building);
    assert.ok(ground !== undefined, 'the terrain is not loaded there');
    let lowest = Number.POSITIVE_INFINITY;
    for (const corner of building.footprint) {
      lowest = Math.min(lowest, s.terrain.heightAt(corner.latitude, corner.longitude) as number);
    }
    assert.ok(Math.abs(ground - lowest) <= tolerance, `stands at ${ground} m, lowest ${lowest} m`);
  },
);

Then(
  'the world has {int} trees {int} m east of the road from {int} m to {int} m, {int} m apart, each {int} m high to {float} m',
  function (
    this: RidrsWorld,
    count: number,
    east: number,
    from: number,
    to: number,
    apart: number,
    high: number,
    tolerance: number,
  ) {
    const s = scenario(this);
    const row: Tree[] = [];
    for (let at = from; at <= to; at += apart) {
      const place = beside(s.track, at, east);
      const tree = part(this).trees.find((t) => between(t, place) < 1.5);
      assert.ok(tree, `no tree ${east} m east at ${at} m`);
      assert.ok(Math.abs(tree.height - high) <= tolerance, `${tree.height} m high at ${at} m`);
      row.push(tree);
    }
    assert.equal(new Set(row.map((t) => t.id)).size, count);
  },
);

Then('no tree stands within a building', function (this: RidrsWorld) {
  const { trees, buildings } = part(this);
  for (const tree of trees) {
    for (const building of buildings) {
      assert.ok(!inside(tree, building.footprint), `tree ${tree.id} in building ${building.id}`);
    }
  }
});

Then(
  'the world has no tree {int} m east of the road at {int} m',
  function (this: RidrsWorld, east: number, at: number) {
    const place = beside(scenario(this).track, at, east);
    assert.ok(!part(this).trees.some((t) => between(t, place) < 20));
  },
);

Then(
  'it has a building {float} km east of the road at {int} m',
  function (this: RidrsWorld, km: number, at: number) {
    const s = scenario(this);
    assert.ok(buildingNear(s, beside(s.track, at, km * 1000)), `no building ${km} km east`);
  },
);

Then(
  "the world's credits are {string} and {string}",
  function (this: RidrsWorld, first: string, second: string) {
    assert.deepEqual(scenario(this).world?.credits, [first, second]);
  },
);

Then('the world file is offered under the ODbL', function (this: RidrsWorld) {
  assert.equal(scenario(this).world?.meta.licence, 'ODbL-1.0');
});

Then('the world has no building and no tree', function (this: RidrsWorld) {
  assert.deepEqual(part(this), { buildings: [], trees: [] });
});
