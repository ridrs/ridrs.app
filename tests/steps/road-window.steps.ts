// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { Given, Then, When } from '@cucumber/cucumber';
import { activityFinishRequestedEvent, roadWindowState } from '@ridrs/contracts';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import { fixtureRoadWindow } from '../fixtures/plugins/road-window/fixture-road-window/index.ts';
import { untilQuiet } from '../support/dom-quiet.ts';
import type { RidrsWorld } from '../support/world.ts';

/*
 * The road window (ADR 0162): G in the route world opens a second window with the road in 3D.
 * A stand-in for `world-road-window-tauri` records what the route world asks of it.
 */

const FIXTURES = resolve(import.meta.dirname, '../fixtures/plugins/road-window');

function ui(world: RidrsWorld): HTMLElement {
  const view = world.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  return view.root;
}

Given('a stand-in opens the road window', function (this: RidrsWorld) {
  this.extraPluginDirs.push(FIXTURES);
  const record = fixtureRoadWindow();
  record.opened.length = 0;
  record.timetables.length = 0;
  record.closed = 0;
});

When('I press the key {string} with Command', async function (this: RidrsWorld, key: string) {
  await untilQuiet(ui(this));
  fireEvent.keyDown(document.activeElement ?? document.body, { key, metaKey: true });
  await this.settle();
});

When('the rider finishes the ride', async function (this: RidrsWorld) {
  const ctx = this.ensureHost().getPluginContext('test-physics');
  assert.ok(ctx, 'Expected the probe "test-physics" to be running');
  ctx.inputs.accept(activityFinishRequestedEvent, {});
  await this.settle();
});

Then(
  'the road window was opened once, with the route {string} and the GPX of the route {string}',
  async function (this: RidrsWorld, title: string, key: string) {
    await waitFor(() => assert.equal(fixtureRoadWindow().opened.length, 1));
    const [opened] = fixtureRoadWindow().opened;
    assert.equal(opened?.title, title);
    const offer = this.ensureHost().getState('route.offer').get(key) as
      | { availability?: { files?: Record<string, string> } }
      | undefined;
    const url = offer?.availability?.files?.['route.gpx'];
    assert.ok(url, `"${key}" has a GPX file`);
    assert.equal(opened?.route, url);
  },
);

Then('the road window was given no terrain', function (this: RidrsWorld) {
  assert.equal(fixtureRoadWindow().opened[0]?.terrain, undefined);
});

Then(
  'the road window was given the terrain of the route {string}',
  function (this: RidrsWorld, key: string) {
    const offer = this.ensureHost().getState('route.offer').get(key) as
      | { availability?: { files?: Record<string, string> } }
      | undefined;
    const url = offer?.availability?.files?.['terrain.pmtiles'];
    assert.ok(url, `"${key}" has a terrain file`);
    assert.equal(fixtureRoadWindow().opened[0]?.terrain, url);
  },
);

Then('the road window was given no world', function (this: RidrsWorld) {
  assert.equal(fixtureRoadWindow().opened[0]?.world, undefined);
});

Then(
  'the road window was given the world beside the GPX of the route {string}',
  function (this: RidrsWorld, key: string) {
    const offer = this.ensureHost().getState('route.offer').get(key) as
      | { availability?: { files?: Record<string, string> } }
      | undefined;
    const gpx = offer?.availability?.files?.['route.gpx'];
    assert.ok(gpx, `"${key}" has a GPX file`);
    assert.equal(
      fixtureRoadWindow().opened[0]?.world,
      `${gpx.slice(0, -'route.gpx'.length)}world.pmtiles`,
    );
  },
);

Then('the road window was never opened', function (this: RidrsWorld) {
  assert.equal(fixtureRoadWindow().opened.length, 0);
});

Then('the road window was closed once', async function (this: RidrsWorld) {
  await waitFor(() => assert.equal(fixtureRoadWindow().closed, 1));
});

Then('the road window is {word}', async function (this: RidrsWorld, status: string) {
  const ctx = this.ensureHost().getPluginContext('fixture-road-window');
  assert.ok(ctx, 'Expected the stand-in to be running');
  await waitFor(() => assert.equal(ctx.state.get(roadWindowState, 'window')?.status, status));
});

Then(
  "the road window's latest timetable ends at {float} m of the route",
  async function (this: RidrsWorld, distance: number) {
    await waitFor(() => {
      const table = fixtureRoadWindow().timetables.at(-1);
      assert.ok(table, 'the road window got no timetable');
      const last = table.segments.at(-1);
      assert.ok(last, 'an empty timetable');
      const end = last.distance + (last.rate * (table.to - last.from)) / 1000;
      assert.ok(Math.abs(end - distance) < 0.01, `the timetable ends at ${end} m`);
    });
  },
);

Then(
  'the route world still shows the road of {string}, {int} m long, at {float} m',
  function (this: RidrsWorld, title: string, length: number, distance: number) {
    const view = within(ui(this)).getByTestId('route-world');
    assert.equal(view.getAttribute('data-route-title'), title);
    assert.ok(Math.abs(Number(view.getAttribute('data-route-length')) - length) <= 5);
    assert.ok(Math.abs(Number(view.getAttribute('data-distance')) - distance) < 0.5);
  },
);
