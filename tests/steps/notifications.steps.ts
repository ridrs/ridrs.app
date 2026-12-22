// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Given, Then } from '@cucumber/cucumber';
import {
  type PluginContext,
  recordingFinishService,
  recordingRecoverableState,
} from '@ridrs/contracts';
import { waitFor, within } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';
import { splitCsv, useRealPlugins } from './devices-and-metrics.steps.ts';

const RECORDER = 'test-recorder';

/** What the stand-in for `recording-session` was asked, and whether it can do it. */
interface TestRecorder {
  finishes: number;
  broken: boolean;
}
const recorders = new WeakMap<RidrsWorld, TestRecorder>();

function recorder(world: RidrsWorld): TestRecorder {
  const found = recorders.get(world);
  assert.ok(found, 'Expected a test recorder');
  return found;
}

/** Unique over all scenarios: the client remembers what was put off for as long as the page lives. */
let sessions = 0;

Given(
  'the ridrs plugins {string} together with a test recorder',
  async function (this: RidrsWorld, pluginsCsv: string) {
    await useRealPlugins(this, splitCsv(pluginsCsv));
    const state: TestRecorder = { finishes: 0, broken: false };
    recorders.set(this, state);
    await this.writeProbePluginFolder({
      folder: RECORDER,
      id: RECORDER,
      types: ['recording'],
      state: { owns: [recordingRecoverableState.id] },
      services: { provides: [recordingFinishService.id] },
    });
    this.getBehavior(RECORDER).onStart.push((ctx: PluginContext) => {
      ctx.services.provide(recordingFinishService, ({ key }) => {
        state.finishes += 1;
        if (state.broken) throw new Error('The disk is full');
        ctx.state.remove(recordingRecoverableState, key);
        return {};
      });
    });
  },
);

for (const verb of ['found', 'finds']) {
  Given(
    `the test recorder ${verb} an interrupted ride of {int} min and {float} km`,
    async function (this: RidrsWorld, minutes: number, km: number) {
      const ctx = this.ensureHost().getPluginContext(RECORDER);
      assert.ok(ctx, 'Expected the test recorder to run');
      for (const key of ctx.state.entries(recordingRecoverableState).keys()) {
        ctx.state.remove(recordingRecoverableState, key);
      }
      sessions += 1;
      const sessionId = `interrupted-${sessions}`;
      ctx.state.set(recordingRecoverableState, sessionId, {
        sessionId,
        file: `recordings/${sessionId}.ridrs.jsonl`,
        startedAt: 0,
        lastRecordAt: minutes * 60_000,
        distance: km * 1000,
      });
      await this.settle();
    },
  );
}

Given('the test recorder cannot finish a ride', function (this: RidrsWorld) {
  recorder(this).broken = true;
});

Then('the test recorder was not asked to finish a ride', function (this: RidrsWorld) {
  assert.equal(recorder(this).finishes, 0);
});

async function region(world: RidrsWorld): Promise<HTMLElement> {
  const view = world.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  return within(view.root).findByTestId('slot-main-notification');
}

const NOTICE = '[data-testid="notice"]';

Then(
  'the notification {string} is shown with {string}',
  async function (this: RidrsWorld, title: string, detail: string) {
    const place = await region(this);
    await waitFor(() => {
      const shown = [...place.querySelectorAll(NOTICE)];
      assert.equal(shown.length, 1);
      // Read aloud when it appears.
      const said = shown[0]?.querySelector('[role="status"]')?.textContent ?? '';
      assert.ok(said.includes(title) && said.includes(detail), `It says "${said}"`);
    });
  },
);

Then('no notification is shown', async function (this: RidrsWorld) {
  const place = await region(this);
  await this.settle();
  await waitFor(() => assert.equal(place.querySelectorAll(NOTICE).length, 0));
});

Then("the notification's {string} can be pressed", async function (this: RidrsWorld, name: string) {
  const place = await region(this);
  await waitFor(() => {
    const button = within(place).getByRole<HTMLButtonElement>('button', { name });
    assert.equal(button.disabled, false);
  });
});

for (const [where, inert] of [
  ['out of', true],
  ['in', false],
] as const) {
  Then(`the notifications are ${where} reach`, async function (this: RidrsWorld) {
    const place = await region(this);
    await waitFor(() => assert.equal(place.closest('[inert]') !== null, inert));
  });
}
