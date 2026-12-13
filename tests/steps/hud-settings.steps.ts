// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';

function ui(world: RidrsWorld) {
  const view = world.uiViews[0];
  assert.ok(view);
  return within(view.root);
}

When(
  'I choose {string} for the HUD field {string}',
  async function (this: RidrsWorld, metric: string, name: string) {
    fireEvent.change(ui(this).getByRole('combobox', { name }), { target: { value: metric } });
    await this.settle();
  },
);

When(
  'I set the HUD scale {string} from {int} to {int}',
  async function (this: RidrsWorld, name: string, min: number, max: number) {
    const group = within(ui(this).getByRole('group', { name }));
    for (const [label, value] of Object.entries({ Min: min, Max: max })) {
      const input = group.getByRole('spinbutton', { name: label });
      fireEvent.focusIn(input);
      fireEvent.input(input, { target: { value: String(value) } });
      await this.settle();
      fireEvent.focusOut(input);
      await this.settle();
    }
  },
);

Then(
  'the HUD dial {string} spans {int} to {int}',
  async function (this: RidrsWorld, kind: string, min: number, max: number) {
    const dial = await ui(this).findByTestId(`gauge-${kind}`);
    await waitFor(() => {
      const ticks = [...dial.querySelectorAll('svg text:not([data-testid])')].map(
        (t) => t.textContent,
      );
      assert.ok(ticks.includes(String(min)) && ticks.includes(String(max)), ticks.join(', '));
      assert.equal(dial.dataset.min, String(min));
      assert.equal(dial.dataset.max, String(max));
    });
  },
);

Then('the HUD explains the invalid scale', async function (this: RidrsWorld) {
  assert.match((await ui(this).findByRole('alert')).textContent ?? '', /at least 10 apart/);
});

Then('the HUD fields read {string} in order', async function (this: RidrsWorld, expected: string) {
  const facts = await ui(this).findByTestId('ride-facts');
  await waitFor(() => {
    const values = [...facts.querySelectorAll('[data-testid^="ride-"]')].map((field) =>
      [...field.querySelectorAll('[data-testid="value"], [data-testid="unit"]')]
        .map((el) => el.textContent)
        .join(' '),
    );
    assert.deepEqual(values, expected.split(', '));
  });
});

Then(
  'the HUD shows ten individual steps without a progress ring',
  async function (this: RidrsWorld) {
    const list = await ui(this).findByTestId('workout-segments');
    await waitFor(() => {
      assert.equal(list.querySelectorAll('[data-entry="step"]').length, 10);
      assert.equal(list.querySelectorAll('[data-entry="repeat"]').length, 0);
      assert.ok(!ui(this).queryByTestId('workout-progress-ring'));
    });
  },
);

Then(
  'the HUD has active repeat headers {string} in order',
  async function (this: RidrsWorld, expected: string) {
    const list = await ui(this).findByTestId('workout-segments');
    await waitFor(() => {
      const headers = [...list.querySelectorAll('[data-entry="repeat"][data-state="active"]')];
      assert.deepEqual(
        headers.map((head) => head.textContent?.trim().replace(/\s+/g, ' ')),
        expected.split(', '),
      );
      assert.ok(list.querySelector('.wk-block .wk-block [data-testid="workout-step"]'));
    });
  },
);
