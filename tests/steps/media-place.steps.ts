// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { Given, Then, When } from '@cucumber/cucumber';
import type { MediaPlace } from '@ridrs/contracts';
import { waitFor } from '@testing-library/dom';
import { TestMediaPlaces } from '../support/test-media-places.ts';
import type { RidrsWorld } from '../support/world.ts';

/* The place of downloaded media (ADR 0131), with a test place in place of the native storage. */

const PROBE = 'test-media-places';

const tests = new WeakMap<RidrsWorld, TestMediaPlaces>();

function testPlaces(world: RidrsWorld): TestMediaPlaces {
  const found = tests.get(world);
  assert.ok(found, 'Expected the test media place');
  return found;
}

Given(
  'a test media place whose folder dialog answers {string}',
  async function (this: RidrsWorld, folder: string) {
    const test = new TestMediaPlaces();
    test.folder = folder;
    tests.set(this, test);
    this.getBehavior(PROBE).providedImplementations.set('storage.media-places', test.places);
    await this.writeProbePluginFolder({
      folder: PROBE,
      id: PROBE,
      types: ['test'],
      provides: ['storage.media-places'],
    });
  },
);

Given('the folder dialog of the test media place is cancelled', function (this: RidrsWorld) {
  testPlaces(this).folder = undefined;
});

Given(
  'the test media place refuses the folder with {string}',
  function (this: RidrsWorld, reason: string) {
    testPlaces(this).refusal = reason;
  },
);

Given('the test media place lies on a drive that is not connected', function (this: RidrsWorld) {
  testPlaces(this).place = { path: '/Volumes/SSD/ridrs-media', external: true, connected: false };
});

Given('the test media place has media left to move', function (this: RidrsWorld) {
  testPlaces(this).place = { ...testPlaces(this).place, rest: 'waiting' };
});

Given(
  'the test media place has media left to move after the rider cancelled',
  function (this: RidrsWorld) {
    testPlaces(this).place = { ...testPlaces(this).place, rest: 'stopped' };
  },
);

Given('the test move of media stops halfway', function (this: RidrsWorld) {
  testPlaces(this).stopHalfway = true;
});

Given('the test move of media fails with {string}', function (this: RidrsWorld, reason: string) {
  testPlaces(this).failure = reason;
});

When('the test move of media goes on', async function (this: RidrsWorld) {
  testPlaces(this).goOn();
  await this.settle();
});

Then('the test move of media is paused', async function (this: RidrsWorld) {
  await this.waitForIo(() => testPlaces(this).paused, 'the move held');
});

Then('the test move of media is not paused', async function (this: RidrsWorld) {
  await this.waitForIo(() => !testPlaces(this).paused, 'the move going on');
});

const placeOf = (world: RidrsWorld) =>
  world.ensureHost().getState('storage.media-place').get('media') as
    | (MediaPlace & { moving: boolean })
    | undefined;

Then('the media place is {string}', async function (this: RidrsWorld, json: string) {
  const expected = Object.entries(JSON.parse(json) as Record<string, unknown>);
  const holds = () => {
    const place = placeOf(this) as Record<string, unknown> | undefined;
    return (
      place !== undefined &&
      expected.every(([field, value]) => isDeepStrictEqual(place[field], value))
    );
  };
  await this.waitForIo(holds, json).catch(() =>
    assert.fail(`The media place is ${JSON.stringify(placeOf(this))}, not ${json}`),
  );
});

Then('the media place has nothing left to move', async function (this: RidrsWorld) {
  await this.waitForIo(() => {
    const place = placeOf(this);
    return place !== undefined && place.rest === undefined;
  }, 'nothing left to move');
});

const section = (world: RidrsWorld) =>
  world.uiViews.at(-1)?.root.querySelector<HTMLElement>('[data-media-place]') ?? null;

Then(
  'the media place in the settings reads {string}',
  async function (this: RidrsWorld, path: string) {
    await waitFor(() =>
      assert.equal(section(this)?.querySelector('[data-media-place-path]')?.textContent, path),
    );
  },
);

Then(
  'the media place in the settings says {string}',
  async function (this: RidrsWorld, line: string) {
    await waitFor(() => {
      const lines = [...(section(this)?.querySelectorAll('p') ?? [])].map((p) => p.textContent);
      assert.ok(lines.includes(line), `The section says ${JSON.stringify(lines)}`);
    });
  },
);

Then('the settings show no media place', async function (this: RidrsWorld) {
  await this.settle();
  assert.equal(section(this), null);
});
