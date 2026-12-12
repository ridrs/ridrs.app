// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Given, Then } from '@cucumber/cucumber';
import { configure, Uint8ArrayReader, Uint8ArrayWriter, ZipReader } from '@zip.js/zip.js';
import { incyclistPackage } from '../support/simulated-downloads.ts';
import { gpxRouteBytes, RIDE_CATALOG, scenic, terrainBytes } from '../support/simulated-scenic.ts';
import type { RidrsWorld } from '../support/world.ts';

configure({ useWebWorkers: false });

/*
 * Video routes from ridrs Scenic (tests/features/world/scenic-routes.feature): the simulated
 * Scenic (tests/support/simulated-scenic.ts) and the offers of `video-source-scenic`.
 */

const offerKeys = (world: RidrsWorld, plugin: string) =>
  [...world.ensureHost().getState('route.offer').keys()].filter((key) =>
    key.startsWith(`${plugin}/`),
  );

const catalogRequests = (world: RidrsWorld) =>
  scenic(world).requests.filter((request) => request.url === RIDE_CATALOG);

Then(
  'the video source {string} offers {int} routes',
  async function (this: RidrsWorld, plugin: string, count: number) {
    await this.waitForIo(
      () => offerKeys(this, plugin).length === count,
      `"${plugin}" to offer ${count} routes, not ${offerKeys(this, plugin).length}`,
    );
  },
);

Then('there is no route offer {string}', async function (this: RidrsWorld, key: string) {
  await this.waitForIo(
    () => !this.ensureHost().getState('route.offer').has(key),
    `no route offer "${key}"`,
  );
});

Given('ridrs Scenic cannot be reached', function (this: RidrsWorld) {
  scenic(this).offline = true;
});

Given(
  'ridrs Scenic no longer lists {string} and {string}',
  function (this: RidrsWorld, first: string, second: string) {
    scenic(this).withdrawn.add(first);
    scenic(this).withdrawn.add(second);
  },
);

Given(
  'ridrs Scenic also lists the YouTube video {string}',
  function (this: RidrsWorld, id: string) {
    scenic(this).youtube.add(id);
  },
);

Then('ridrs Scenic was asked for its ride catalog', async function (this: RidrsWorld) {
  await this.waitForIo(() => catalogRequests(this).length > 0, 'a request for the ride catalog');
});

Then(
  'ridrs Scenic was asked for its ride catalog with the ETag of the last one',
  async function (this: RidrsWorld) {
    const { served } = scenic(this);
    await this.waitForIo(
      () => catalogRequests(this).length >= 2,
      'a second request for the ride catalog',
    );
    const last = catalogRequests(this).at(-1);
    assert.equal(last?.headers['If-None-Match'], served[0], JSON.stringify(last?.headers));
    assert.equal(served.length, 1, 'the unchanged catalog was served again');
  },
);

Given(
  'the media storage holds the route {string} downloaded by the former Van Gestel source',
  async function (this: RidrsWorld, id: string) {
    // As the plugin `video-source-vangestel` left it (ADR 0094): the package unpacked in its folder.
    const folder = join(process.env.RIDRS_MEDIA_DIR ?? '', 'videos', 'video-source-vangestel', id);
    mkdirSync(folder, { recursive: true });
    const reader = new ZipReader(new Uint8ArrayReader(await incyclistPackage()));
    for (const entry of await reader.getEntries()) {
      if (!entry.directory)
        writeFileSync(join(folder, entry.filename), await entry.getData(new Uint8ArrayWriter()));
    }
    await reader.close();
  },
);

/*
 * Routes ridden by their GPX (tests/features/world/scenic-gpx-routes.feature, ADR 0153).
 */

const routeFolderOf = (key: string) =>
  join(process.env.RIDRS_MEDIA_DIR ?? '', 'videos', ...key.split('/'));

const offerOf = (world: RidrsWorld, key: string) =>
  world.ensureHost().getState('route.offer').get(key) as
    | {
        kind?: string;
        videos?: { count: number; share: number };
        availability?: { state?: string; size?: number };
        attribution?: string;
      }
    | undefined;

Given('ridrs Scenic also lists the GPX route {string}', function (this: RidrsWorld, id: string) {
  scenic(this).tracks.add(id);
});

Given('ridrs Scenic publishes {string} only for routes', function (this: RidrsWorld, id: string) {
  scenic(this).routeOnly.add(id);
});

Then(
  'the route offer {string} is offered only for routes',
  async function (this: RidrsWorld, key: string) {
    await this.waitForIo(
      () => (offerOf(this, key) as { onlyInRoutes?: boolean } | undefined)?.onlyInRoutes === true,
      `"${key}" offered only for routes`,
    );
  },
);

Then(
  'the route offer {string} is offered as a route of its own',
  async function (this: RidrsWorld, key: string) {
    await this.waitForIo(
      () => offerOf(this, key) !== undefined && !('onlyInRoutes' in (offerOf(this, key) ?? {})),
      `"${key}" offered as a route of its own`,
    );
  },
);

Given('ridrs Scenic serves the GPX of {string} damaged', function (this: RidrsWorld, id: string) {
  scenic(this).damageGpx(id);
});

Given(
  'ridrs Scenic lists the terrain of tests\\/fixtures\\/terrain for {string}',
  function (this: RidrsWorld, id: string) {
    scenic(this).terrains.add(id);
  },
);

Given(
  'ridrs Scenic serves the terrain of {string} damaged',
  function (this: RidrsWorld, id: string) {
    scenic(this).damageTerrain(id);
  },
);

Then(
  'the route offer {string} is {string} with the size of its GPX and its terrain',
  async function (this: RidrsWorld, key: string, state: string) {
    const size = gpxRouteBytes().length + terrainBytes().length;
    await this.waitForIo(
      () => {
        const availability = offerOf(this, key)?.availability;
        return availability?.state === state && availability.size === size;
      },
      `"${key}" to be ${state} with ${size} bytes, not ${JSON.stringify(offerOf(this, key)?.availability)}`,
    );
  },
);

Then(
  'the route offer {string} credits {string} and {string}',
  async function (this: RidrsWorld, key: string, first: string, second: string) {
    await this.waitForIo(() => {
      const credits = offerOf(this, key)?.attribution ?? '';
      return credits.includes(first) && credits.includes(second);
    }, `"${key}" to credit ${first} and ${second}`);
  },
);

Then(
  'the route folder {string} holds the terrain ridrs Scenic serves',
  function (this: RidrsWorld, key: string) {
    const file = join(routeFolderOf(key), 'terrain.pmtiles');
    assert.ok(existsSync(file), `${file} is there`);
    assert.deepEqual(new Uint8Array(readFileSync(file)), terrainBytes());
  },
);

Then('the route folder {string} holds no terrain', async function (this: RidrsWorld, key: string) {
  await this.waitForIo(
    () => !existsSync(join(routeFolderOf(key), 'terrain.pmtiles')),
    `no terrain.pmtiles in the folder of "${key}"`,
  );
});

Then(
  'the route offer {string} is ridden by its GPX',
  async function (this: RidrsWorld, key: string) {
    await this.waitForIo(
      () => offerOf(this, key)?.kind === 'route',
      `"${key}" to be a route ridden by its GPX`,
    );
  },
);

Then(
  /^the route offer "([^"]+)" has (\d+) videos? along (\d+) % of it$/,
  async function (this: RidrsWorld, key: string, count: string, share: string) {
    await this.waitForIo(
      () => {
        const videos = offerOf(this, key)?.videos;
        return videos?.count === Number(count) && Math.round(videos.share * 100) === Number(share);
      },
      `"${key}" to have ${count} videos along ${share} %, not ${JSON.stringify(offerOf(this, key)?.videos)}`,
    );
  },
);

Then(
  'the route folder {string} holds the GPX ridrs Scenic serves',
  function (this: RidrsWorld, key: string) {
    const file = join(routeFolderOf(key), 'route.gpx');
    assert.ok(existsSync(file), `${file} is there`);
    assert.deepEqual(new Uint8Array(readFileSync(file)), gpxRouteBytes());
  },
);

Then('the route folder {string} holds no GPX', async function (this: RidrsWorld, key: string) {
  await this.waitForIo(
    () => !existsSync(join(routeFolderOf(key), 'route.gpx')),
    `no route.gpx in the folder of "${key}"`,
  );
});

Then(
  'the stretches of the route folder {string} are {string}',
  function (this: RidrsWorld, key: string, wanted: string) {
    const file = JSON.parse(readFileSync(join(routeFolderOf(key), 'segments.json'), 'utf8')) as {
      format: string;
      segments: {
        from_m: number;
        to_m: number;
        video: string | null;
        t_from_s?: number;
        t_to_s?: number;
      }[];
    };
    assert.equal(file.format, 'ridrs-route-segments');
    const read = file.segments
      .map(
        (s) =>
          `${s.from_m}-${s.to_m} ${s.video ? `${s.video} ${s.t_from_s}-${s.t_to_s} s` : 'none'}`,
      )
      .join(', ');
    assert.equal(read, wanted);
  },
);
