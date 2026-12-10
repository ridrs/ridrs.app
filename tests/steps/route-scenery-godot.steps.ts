// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { Given, Then, When } from '@cucumber/cucumber';
import { waitFor, within } from '@testing-library/dom';
import { fixtureGodotView } from '../fixtures/plugins/godot-view/fixture-godot-view/index.ts';
import type { RidrsWorld } from '../support/world.ts';

/*
 * The route's scenery drawn by Godot under the page (brief 22, ADR 0166). A stand-in for
 * `world-godot-tauri` records what the route world asks of it and reports Godot's state.
 */

const FIXTURES = resolve(import.meta.dirname, '../fixtures/plugins/godot-view');

function routeWorld(world: RidrsWorld): HTMLElement {
  const view = world.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  return within(view.root).getByTestId('route-world');
}

/** The URL of a file of a downloaded route, as its offer lists it. */
function fileOf(world: RidrsWorld, key: string, name: string): string {
  const offer = world.ensureHost().getState('route.offer').get(key) as
    | { availability?: { files?: Record<string, string> } }
    | undefined;
  const url = offer?.availability?.files?.[name];
  assert.ok(url, `"${key}" has the file ${name}`);
  return url;
}

/** What the route world says about its road in the corner where Godot is not there yet. */
function says(world: RidrsWorld): string {
  return within(routeWorld(world)).queryByTestId('route-world-road-note')?.textContent ?? '';
}

Given('a stand-in draws with Godot', function (this: RidrsWorld) {
  this.extraPluginDirs.push(FIXTURES);
  const record = fixtureGodotView();
  record.started.length = 0;
  record.timetables.length = 0;
  record.stopped = 0;
  record.report = undefined;
});

When('Godot shows its picture', async function (this: RidrsWorld) {
  const record = fixtureGodotView();
  await waitFor(() => assert.equal(record.started.length, 1, 'Godot was not started'));
  record.report?.({ state: 'shown', scene: 'route' });
  await this.settle();
});

When('Godot fails with {string}', async function (this: RidrsWorld, reason: string) {
  const record = fixtureGodotView();
  await waitFor(() => assert.equal(record.started.length, 1, 'Godot was not started'));
  record.report?.({ state: 'failed', scene: 'route', reason });
  await this.settle();
});

Then(
  'Godot was started once with the scene {string} and the GPX of the route {string}',
  async function (this: RidrsWorld, scene: string, key: string) {
    await waitFor(() => assert.equal(fixtureGodotView().started.length, 1));
    const [started] = fixtureGodotView().started;
    assert.equal(started?.scene, scene);
    assert.equal(started?.files.route, fileOf(this, key, 'route.gpx'));
  },
);

Then('Godot was given no terrain', function (this: RidrsWorld) {
  assert.equal(fixtureGodotView().started[0]?.files.terrain, undefined);
});

Then('Godot was given the terrain of the route {string}', function (this: RidrsWorld, key: string) {
  assert.equal(fixtureGodotView().started[0]?.files.terrain, fileOf(this, key, 'terrain.pmtiles'));
});

Then(
  'Godot was given the world beside the GPX of the route {string}',
  function (this: RidrsWorld, key: string) {
    const gpx = fileOf(this, key, 'route.gpx');
    assert.equal(
      fixtureGodotView().started[0]?.files.world,
      `${gpx.slice(0, -'route.gpx'.length)}world.pmtiles`,
    );
  },
);

Then('the route world says that the road is loading', async function (this: RidrsWorld) {
  await waitFor(() => {
    assert.equal(routeWorld(this).getAttribute('data-godot'), 'starting');
    assert.match(says(this), /loading/i);
  });
});

Then('the route world no longer says that the road is loading', async function (this: RidrsWorld) {
  await waitFor(() => assert.doesNotMatch(says(this), /loading/i));
});

Then('eventually the route world leaves the road to Godot', async function (this: RidrsWorld) {
  await waitFor(() => assert.equal(routeWorld(this).getAttribute('data-godot'), 'shown'));
});

Then('the route world says that the 3D road needs Godot', async function (this: RidrsWorld) {
  await waitFor(() => {
    assert.equal(routeWorld(this).getAttribute('data-godot'), 'missing');
    assert.match(says(this), /needs Godot/);
  });
});

Then(
  'eventually the route world says that the 3D road failed: {string}',
  async function (this: RidrsWorld, reason: string) {
    await waitFor(() => {
      assert.equal(routeWorld(this).getAttribute('data-godot'), 'failed');
      assert.ok(says(this).includes(reason), says(this));
    });
  },
);

Then(
  "eventually Godot's latest timetable ends at {float} m of the route",
  async function (this: RidrsWorld, distance: number) {
    await waitFor(() => {
      const table = fixtureGodotView().timetables.at(-1);
      assert.ok(table, 'Godot got no timetable');
      const last = table.segments.at(-1);
      assert.ok(last, 'an empty timetable');
      const end = last.distance + (last.rate * (table.to - last.from)) / 1000;
      assert.ok(Math.abs(end - distance) < 0.01, `the timetable ends at ${end} m`);
    });
  },
);

Then("Godot's latest timetable places it on the route world's area", function (this: RidrsWorld) {
  const table = fixtureGodotView().timetables.at(-1);
  assert.ok(table, 'Godot got no timetable');
  const box = routeWorld(this).getBoundingClientRect();
  assert.deepEqual(table.frame, { x: box.left, y: box.top, width: box.width, height: box.height });
});

Then('Godot was stopped once', async function (this: RidrsWorld) {
  await waitFor(() => assert.equal(fixtureGodotView().stopped, 1));
});
