// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Then } from '@cucumber/cucumber';
import { waitFor, within } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';

function ui(world: RidrsWorld): HTMLElement {
  const view = world.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  return view.root;
}

Then("the window's title bar is {int} px high", async function (this: RidrsWorld, height: number) {
  await waitFor(() =>
    assert.equal(ui(this).style.getPropertyValue('--ridrs-title-bar'), `${height}px`),
  );
});

Then(
  "the activity screen draws a title bar as high as the window's title bar",
  async function (this: RidrsWorld) {
    const bar = await within(ui(this)).findByTestId('activity-title-bar');
    assert.equal(bar.style.height, 'var(--ridrs-title-bar, 0px)');
    assert.equal(bar.getAttribute('aria-hidden'), 'true');
    assert.equal(bar.style.pointerEvents, 'none');
  },
);

Then(
  "the HUD panels at the top keep {int} px below the window's title bar",
  async function (this: RidrsWorld, gap: number) {
    const hud = await within(ui(this)).findByTestId('slot-activity-hud');
    assert.equal(
      hud.style.getPropertyValue('--ridrs-hud-inset-top'),
      `calc(var(--ridrs-title-bar, 0px) + ${gap}px)`,
    );
  },
);

Then(
  'the upper HUD panel {string} stands at the top inset of the HUD',
  async function (this: RidrsWorld, panel: string) {
    const element = await within(ui(this)).findByTestId(panel);
    assert.equal(element.style.top, 'var(--ridrs-hud-inset-top)');
  },
);

Then('no screen draws a title bar', function (this: RidrsWorld) {
  assert.equal(within(ui(this)).queryByTestId('activity-title-bar'), null);
});
