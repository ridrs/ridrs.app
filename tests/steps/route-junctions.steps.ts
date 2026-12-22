// SPDX-License-Identifier: AGPL-3.0-or-later

// ADR 0169: the junctions of the video routes on the device (route-junctions.feature).

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Given, Then, When } from '@cucumber/cucumber';
import {
  type RouteJunction,
  type RouteOffer,
  type RouteReversal,
  routeOfferState,
} from '@ridrs/contracts';
import { EARTH_RADIUS, reversalEntry } from '@ridrs/ride';
import type { RidrsWorld } from '../support/world.ts';
import { useRealPlugins } from './devices-and-metrics.steps.ts';

const MEDIA_DIR_ENV = 'RIDRS_MEDIA_DIR';
const ORIGIN = { latitude: 44.7, longitude: 5.4 };

interface ProbeRoutes {
  readonly probe: string;
  readonly media: string;
  /** The offers the probe source sets when it starts. */
  readonly offers: Map<string, RouteOffer>;
  /** The stored index's time of change after the first start. */
  indexChanged?: number;
  before?: { junctions: RouteJunction[]; reversals: RouteReversal[] };
}

const probes = new WeakMap<RidrsWorld, ProbeRoutes>();

function probeOf(world: RidrsWorld): ProbeRoutes {
  const probe = probes.get(world);
  assert.ok(probe, 'Expected the probe source of the route junctions');
  return probe;
}

/** A GPX track along straight lines given in m east and north of the origin, a point every 10 m at 5 m/s. */
function straightGpx(from: readonly [number, number], to: readonly [number, number]): string {
  return gpxThrough([from, to]);
}

/** A GPX through corners in m east and north of the origin, a point every 10 m, 2 s apart. */
function gpxThrough(corners: readonly (readonly [number, number])[]): string {
  const at: [number, number][] = [];
  for (let k = 0; k < corners.length - 1; k += 1) {
    const [x0, y0] = corners[k] as readonly [number, number];
    const [x1, y1] = corners[k + 1] as readonly [number, number];
    const steps = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 10));
    for (let s = k === 0 ? 0 : 1; s <= steps; s += 1) {
      at.push([x0 + ((x1 - x0) * s) / steps, y0 + ((y1 - y0) * s) / steps]);
    }
  }
  const start = Date.parse('2026-06-01T08:00:00Z');
  const points = at.map(([x, y], s) => {
    const latitude = ORIGIN.latitude + (y / EARTH_RADIUS) * (180 / Math.PI);
    const longitude =
      ORIGIN.longitude +
      (x / (EARTH_RADIUS * Math.cos((ORIGIN.latitude * Math.PI) / 180))) * (180 / Math.PI);
    const time = new Date(start + s * 2000).toISOString();
    return `<trkpt lat="${latitude.toFixed(7)}" lon="${longitude.toFixed(7)}"><ele>500</ele><time>${time}</time></trkpt>`;
  });
  return `<?xml version="1.0"?><gpx version="1.1" creator="ridrs tests"><trk><trkseg>${points.join('')}</trkseg></trk></gpx>`;
}

const CONTROL = `<?xml version="1.0" encoding="utf-8"?>
<gpx-import><name>Probe</name><video-file-path>video.mp4</video-file-path><gpx-file-path>track.gpx</gpx-file-path><framerate>30</framerate><start-frame>1</start-frame></gpx-import>`;

function videoOffer(probe: string, id: string, ready: boolean): RouteOffer {
  return {
    id: `${probe}/${id}`,
    kind: 'video',
    title: id,
    distance: 4000,
    ascent: 0,
    tags: {},
    availability: ready ? { state: 'ready', files: {} } : { state: 'fetchable', size: 1000 },
    world: { landscape: 'ui-world-video/landscape', route: id },
  };
}

function writeRoute(
  probe: ProbeRoutes,
  id: string,
  from: [number, number],
  to: [number, number],
  gpx = straightGpx(from, to),
): RouteOffer {
  const folder = join(probe.media, 'videos', probe.probe, id);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'route.xml'), CONTROL);
  writeFileSync(join(folder, 'track.gpx'), gpx);
  writeFileSync(join(folder, 'video.mp4'), new Uint8Array(64));
  return videoOffer(probe.probe, id, true);
}

const junctionsOf = (world: RidrsWorld, key: string) =>
  world.ensureHost().getState('route.junctions').get(key) as
    | { junctions: RouteJunction[]; reversals: RouteReversal[] }
    | undefined;

/** m along `onto` where a rider at `at` m of `key` turns round onto it; none where they cannot. */
const roundEntry = (world: RidrsWorld, key: string, at: number, onto?: string) =>
  (junctionsOf(world, key)?.reversals ?? [])
    .filter(({ offer }) => onto === undefined || offer === onto)
    .map(({ offer, knots }) => reversalEntry({ route: offer, knots }, at))
    .find((entry) => entry !== undefined);

Given(
  'the route junctions are kept by {string} for the routes of the probe source {string}',
  async function (this: RidrsWorld, plugin: string, probe: string) {
    await useRealPlugins(this, [plugin, 'storage-media-node']);
    const media = mkdtempSync(join(tmpdir(), 'ridrs-media-'));
    this.setEnv(MEDIA_DIR_ENV, media);
    const state: ProbeRoutes = { probe, media, offers: new Map() };
    probes.set(this, state);
    await this.writeProbePluginFolder({
      folder: probe,
      id: probe,
      types: ['transport'],
      state: { owns: [routeOfferState.id] },
    });
    this.getBehavior(probe).onStart.push((ctx) => {
      for (const [key, offer] of state.offers) ctx.state.set(routeOfferState, key, offer);
    });
    this.useMemoryStorage();
  },
);

const POINT = '{int} m east {int} m north';

Given(
  'the probe source has a continuous eastbound video with a different camera track',
  function (this: RidrsWorld) {
    const probe = probeOf(this);
    const offer = writeRoute(probe, 'east', [0, 5000], [4000, 5000]);
    const revision = 'b'.repeat(64);
    const dir = join(probe.media, 'videos', offer.id, 'scenic-road', revision);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'road.gpx'),
      straightGpx([0, 0], [4000, 0]).replace(/<time>[^<]+<\/time>/g, ''),
    );
    probe.offers.set(offer.id, {
      ...offer,
      world: {
        landscape: 'ui-world-route/landscape',
        route: offer.id,
        road: { revision, gaps: [] },
      },
    });
  },
);

Given(
  `the probe source has the video route {string} from ${POINT} to ${POINT}`,
  function (this: RidrsWorld, id: string, x0: number, y0: number, x1: number, y1: number) {
    const probe = probeOf(this);
    const offer = writeRoute(probe, id, [x0, y0], [x1, y1]);
    probe.offers.set(offer.id, offer);
  },
);

Given(
  'the probe source has the video route {string} out {int} m east and back on the other lane',
  function (this: RidrsWorld, id: string, out: number) {
    const probe = probeOf(this);
    const offer = writeRoute(
      probe,
      id,
      [0, 0],
      [0, 0],
      gpxThrough([
        [0, 0],
        [out, 0],
        [out, 5],
        [0, 5],
      ]),
    );
    probe.offers.set(offer.id, offer);
  },
);

Given(
  'the probe source offers the video route {string} for download only',
  function (this: RidrsWorld, id: string) {
    const probe = probeOf(this);
    const offer = videoOffer(probe.probe, id, false);
    probe.offers.set(offer.id, offer);
  },
);

When(
  `the probe source gets the video route {string} from ${POINT} to ${POINT}`,
  async function (this: RidrsWorld, id: string, x0: number, y0: number, x1: number, y1: number) {
    const probe = probeOf(this);
    const offer = writeRoute(probe, id, [x0, y0], [x1, y1]);
    probe.offers.set(offer.id, offer);
    this.ensureHost().getPluginContext(probe.probe)?.state.set(routeOfferState, offer.id, offer);
    await this.flushState();
  },
);

When(
  'the probe source removes the video route {string}',
  async function (this: RidrsWorld, id: string) {
    const probe = probeOf(this);
    const key = `${probe.probe}/${id}`;
    rmSync(join(probe.media, 'videos', probe.probe, id), { recursive: true, force: true });
    probe.offers.delete(key);
    this.ensureHost().getPluginContext(probe.probe)?.state.remove(routeOfferState, key);
    await this.flushState();
  },
);

Then(
  'the route {string} has a junction at {int} m onto {string} leaving (to the ){word}, joined at {int} m',
  async function (
    this: RidrsWorld,
    key: string,
    at: number,
    onto: string,
    side: string,
    entry: number,
  ) {
    const matches = () =>
      (junctionsOf(this, key)?.junctions ?? []).some(
        (junction) =>
          Math.abs(junction.at - at) <= 10 &&
          junction.options.some(
            (option) =>
              option.offer === onto && option.side === side && Math.abs(option.entry - entry) <= 10,
          ),
      );
    await this.waitForIo(
      matches,
      `a junction of "${key}" at ${at} m onto "${onto}", not ${JSON.stringify(junctionsOf(this, key))}`,
    );
    const index = join(probeOf(this).media, 'videos', 'route-junctions.json');
    probeOf(this).indexChanged ??= statSync(index).mtimeMs;
  },
);

Then('the route {string} has no junctions', async function (this: RidrsWorld, key: string) {
  await this.waitForIo(
    () => junctionsOf(this, key)?.junctions.length === 0,
    `"${key}" without junctions, not ${JSON.stringify(junctionsOf(this, key))}`,
  );
});

Then('the route {string} is not in the junctions', async function (this: RidrsWorld, key: string) {
  await this.waitForIo(
    () => junctionsOf(this, key) === undefined,
    `"${key}" to be left out of the junctions`,
  );
});

Then('the stored junction index was not written again', function (this: RidrsWorld) {
  const probe = probeOf(this);
  const index = join(probe.media, 'videos', 'route-junctions.json');
  assert.equal(statSync(index).mtimeMs, probe.indexChanged);
});

Then(
  'at {int} m the route {string} can be turned round onto {string}, joined at {int} m',
  async function (this: RidrsWorld, at: number, key: string, onto: string, entry: number) {
    await this.waitForIo(
      () => Math.abs((roundEntry(this, key, at, onto) ?? Number.NaN) - entry) <= 10,
      `"${key}" at ${at} m turning round onto "${onto}" at ${entry} m, not ${JSON.stringify(junctionsOf(this, key)?.reversals)}`,
    );
  },
);

Then(
  'at {int} m the route {string} cannot be turned round',
  async function (this: RidrsWorld, at: number, key: string) {
    await this.waitForIo(
      () => junctionsOf(this, key) !== undefined && roundEntry(this, key, at) === undefined,
      `"${key}" not to be turned round at ${at} m, not ${JSON.stringify(junctionsOf(this, key)?.reversals)}`,
    );
  },
);

Given(
  'the probe source has the video route {string} turning left after {int} m east',
  function (this: RidrsWorld, id: string, east: number) {
    const probe = probeOf(this);
    const offer = writeRoute(
      probe,
      id,
      [0, 0],
      [east, 2000],
      gpxThrough([
        [0, 0],
        [east, 0],
        [east, 2000],
      ]),
    );
    probe.offers.set(offer.id, offer);
  },
);

Then(
  'staying on {string} at the junction points {word}',
  function (this: RidrsWorld, key: string, side: string) {
    assert.equal(junctionsOf(this, key)?.junctions[0]?.staySide, side);
  },
);

When(
  'the probe source uses {string} for {string} on the next start',
  function (this: RidrsWorld, landscape: string, id: string) {
    const probe = probeOf(this);
    const key = `${probe.probe}/${id}`;
    const offer = probe.offers.get(key);
    assert.ok(offer);
    assert.notEqual(landscape, offer.world.landscape);
    const original = junctionsOf(this, key);
    assert.ok(original);
    probe.before = structuredClone(original);
    probe.offers.set(key, { ...offer, world: { ...offer.world, landscape } });
  },
);

Then(
  'the route {string} has the same junctions and reversals as before',
  async function (this: RidrsWorld, key: string) {
    const before = probeOf(this).before;
    assert.ok(before);
    await this.waitForIo(() => junctionsOf(this, key) !== undefined, `junctions for "${key}"`);
    assert.deepEqual(junctionsOf(this, key), before);
  },
);
