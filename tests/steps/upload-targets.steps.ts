// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { After, Given, Then } from '@cucumber/cucumber';
import { waitFor, within } from '@testing-library/dom';
import {
  getUploadFixtureState,
  UPLOAD_FIXTURE_SYMBOL,
} from '../fixtures/plugins/upload-target/fixture-transport-upload/index.ts';
import type { RidrsWorld } from '../support/world.ts';
import { splitCsv } from './devices-and-metrics.steps.ts';
import { simulatedIntervalsIcu } from './training.steps.ts';

const UPLOAD_TARGET_PLUGINS = resolve(import.meta.dirname, '../fixtures/plugins/upload-target');

After(() => {
  delete (globalThis as Record<symbol, unknown>)[UPLOAD_FIXTURE_SYMBOL];
});

function shownScreen(world: RidrsWorld): HTMLElement {
  const root = world.uiViews[0]?.root;
  assert.ok(root, 'Expected the ridrs UI to be shown');
  const screen = [...root.querySelectorAll<HTMLElement>('[data-screen]')].at(-1);
  assert.ok(screen, 'No screen is shown');
  return screen;
}

Given('the second upload target plugin is installed', function (this: RidrsWorld) {
  getUploadFixtureState();
  this.extraPluginDirs.push(UPLOAD_TARGET_PLUGINS);
});

Given('the second upload target cannot be reached', function (this: RidrsWorld) {
  getUploadFixtureState().reachable = false;
});

Given('the second upload target can be reached again', function (this: RidrsWorld) {
  getUploadFixtureState().reachable = true;
});

Then(
  'the row {string} has {string} enabled',
  async function (this: RidrsWorld, name: string, providersCsv: string) {
    await waitFor(() => {
      const group = within(shownScreen(this)).getByRole('group', { name });
      assert.deepEqual(
        within(group)
          .queryAllByRole('button', { pressed: true })
          .map((button) => button.textContent),
        splitCsv(providersCsv),
      );
    });
  },
);

Then(
  'the second upload target received {int} upload(s)',
  async function (this: RidrsWorld, expected: number) {
    await waitFor(() => assert.equal(getUploadFixtureState().uploads.length, expected));
  },
);

Then('intervals.icu received {int} upload(s)', async function (this: RidrsWorld, expected: number) {
  await waitFor(() => assert.equal(simulatedIntervalsIcu(this).uploads.length, expected));
});
