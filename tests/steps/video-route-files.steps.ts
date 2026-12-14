// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Given, Then } from '@cucumber/cucumber';
import type { RouteOffer } from '@ridrs/contracts';
import { de } from '../../plugins/ui-world-video/client/i18n/de.ts';
import { en } from '../../plugins/ui-world-video/client/i18n/en.ts';
import { routeFilesOf } from '../../plugins/ui-world-video/client/route-files.ts';
import type { RidrsWorld } from '../support/world.ts';

type Availability = RouteOffer['availability'];

const KEY = Symbol('ridden route availability');

function availability(world: RidrsWorld): Availability {
  const found = (world as unknown as Record<symbol, Availability | undefined>)[KEY];
  assert.ok(found, 'No offer of the ridden route was given');
  return found;
}

function give(world: RidrsWorld, value: Availability): void {
  (world as unknown as Record<symbol, Availability>)[KEY] = value;
}

const names = (list: string) => list.split(',').map((name) => name.trim());

Given(
  'the offer of the ridden route is ready with the files {string}',
  function (this: RidrsWorld, list: string) {
    give(this, {
      state: 'ready',
      files: Object.fromEntries(names(list).map((name) => [name, `media:${name}`])),
    });
  },
);

Given(
  'the offer of the ridden route failed with {string}',
  function (this: RidrsWorld, reason: string) {
    give(this, { state: 'failed', reason, size: 1 });
  },
);

Given('the offer of the ridden route is fetchable', function (this: RidrsWorld) {
  give(this, { state: 'fetchable', size: 1 });
});

Given('the offer of the ridden route is fetching', function (this: RidrsWorld) {
  give(this, { state: 'fetching', received: 0, size: 1 });
});

Then('the video world loads the files {string}', function (this: RidrsWorld, list: string) {
  const found = routeFilesOf(availability(this), en);
  assert.ok('files' in found, `No files: ${'problem' in found ? found.problem : ''}`);
  assert.deepEqual(Object.keys(found.files).sort(), names(list).sort());
});

Then('the video world says {string}', function (this: RidrsWorld, message: string) {
  const found = routeFilesOf(availability(this), en);
  assert.ok('problem' in found, 'The route has files');
  assert.equal(en.cannotShow(found.problem), message);
});

Then('in German the video world says {string}', function (this: RidrsWorld, message: string) {
  const found = routeFilesOf(availability(this), de);
  assert.ok('problem' in found, 'The route has files');
  assert.equal(de.cannotShow(found.problem), message);
});
