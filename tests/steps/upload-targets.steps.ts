// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { After, Given, Then } from '@cucumber/cucumber';
import { waitFor } from '@testing-library/dom';
import {
  getUploadFixtureState,
  UPLOAD_FIXTURE_SYMBOL,
} from '../fixtures/plugins/upload-target/fixture-transport-upload/index.ts';
import type { RidrsWorld } from '../support/world.ts';
import { choicesOf, isDisabled, providerOf, settingsRow } from './data-sources.steps.ts';
import { splitCsv } from './devices-and-metrics.steps.ts';
import { simulatedIntervalsIcu } from './training.steps.ts';

const UPLOAD_TARGET_PLUGINS = resolve(import.meta.dirname, '../fixtures/plugins/upload-target');

After(() => {
  delete (globalThis as Record<symbol, unknown>)[UPLOAD_FIXTURE_SYMBOL];
});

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
    const group = await settingsRow(this, name);
    await waitFor(() =>
      assert.deepEqual(
        choicesOf(group, name, 'switch')
          .filter((each) => !isDisabled(each) && each.getAttribute('aria-checked') === 'true')
          .map((each) => providerOf(each, name)),
        splitCsv(providersCsv),
      ),
    );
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
