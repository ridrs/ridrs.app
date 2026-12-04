// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Then, When } from '@cucumber/cucumber';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';

/**
 * The performance values of Me (ADR 0142): read on the overview, where each is a figure, and in the
 * editor, where each is a plain field with its unit beside it that the arrow keys step.
 */

const TEST_IDS: Record<string, string> = {
  FTP: 'ftp',
  weight: 'weight',
  LTHR: 'lthr',
  'maximum heart rate': 'max-heart-rate',
};

function shownScreen(world: RidrsWorld): HTMLElement {
  const view = world.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  const screen = [...view.root.querySelectorAll<HTMLElement>('[data-screen]')].at(-1);
  assert.ok(screen, 'No screen is shown');
  return screen;
}

/** What a value shows: the figure on Me, or the field's value with its unit in the editor. */
function shown(element: HTMLElement): string {
  if (element instanceof HTMLInputElement) {
    return element.value === '' ? '–' : `${element.value} ${element.dataset.unit ?? ''}`.trim();
  }
  return element.textContent ?? '';
}

function meValue(world: RidrsWorld, name: string): HTMLElement {
  const id = TEST_IDS[name];
  assert.ok(id, `No value "${name}"`);
  return within(shownScreen(world)).getByTestId(id);
}

Then(
  /^the (FTP|weight|LTHR|maximum heart rate) reads "([^"]*)"$/,
  async function (this: RidrsWorld, name: string, value: string) {
    await waitFor(() => assert.equal(shown(meValue(this, name)), value));
  },
);

When(
  /^I step the (FTP|weight|LTHR|maximum heart rate) (up|down)(?: (\d+) times)?$/,
  async function (this: RidrsWorld, name: string, direction: string, times: string | undefined) {
    const field = await waitFor(() => {
      const element = meValue(this, name);
      assert.ok(element instanceof HTMLInputElement, `The ${name} is no field here`);
      return element;
    });
    field.focus();
    for (let step = 0; step < Number(times ?? 1); step += 1) {
      fireEvent.keyDown(field, { key: direction === 'up' ? 'ArrowUp' : 'ArrowDown' });
      await this.settle();
    }
  },
);

Then(
  /^the (FTP|weight|LTHR|maximum heart rate) field is (disabled|enabled)$/,
  async function (this: RidrsWorld, name: string, state: string) {
    await waitFor(() => {
      const field = meValue(this, name);
      assert.ok(field instanceof HTMLInputElement, `The ${name} is no field here`);
      assert.equal(field.disabled, state === 'disabled');
    });
  },
);

Then(
  /^the page offers (the|no) (FTP|weight|LTHR|maximum heart rate) field$/,
  async function (this: RidrsWorld, offered: string, name: string) {
    await waitFor(() => {
      const element = within(shownScreen(this)).queryByTestId(TEST_IDS[name] ?? '');
      assert.equal(element instanceof HTMLInputElement, offered === 'the');
    });
  },
);
