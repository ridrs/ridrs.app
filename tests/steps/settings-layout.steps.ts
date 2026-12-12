// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Then } from '@cucumber/cucumber';
import { waitFor, within } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';
import { splitCsv } from './devices-and-metrics.steps.ts';

// ---- The settings in one size, with a side menu and a data matrix (ADR 0150) --------------------

function ui(world: RidrsWorld): HTMLElement {
  const view = world.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  return view.root;
}

/** The innermost screen shown, as a screen in a dialog sits in another. */
function shownScreen(world: RidrsWorld): HTMLElement {
  const screen = [...ui(world).querySelectorAll<HTMLElement>('[data-screen]')].at(-1);
  assert.ok(screen, 'No screen is shown');
  return screen;
}

function matrix(world: RidrsWorld): HTMLElement {
  const found = shownScreen(world).querySelector<HTMLElement>('[data-testid="data-matrix"]');
  assert.ok(found, 'No data matrix is shown');
  return found;
}

function column(world: RidrsWorld, label: string): HTMLElement {
  const found = [...matrix(world).querySelectorAll<HTMLElement>('[data-column]')].find(
    (each) => each.dataset.columnName === label,
  );
  assert.ok(found, `No column "${label}"`);
  return found;
}

Then(
  'the settings show the menu {string} on the left',
  async function (this: RidrsWorld, names: string) {
    await waitFor(() => {
      const menu = within(shownScreen(this)).getByRole('tablist');
      assert.equal(menu.getAttribute('aria-orientation'), 'vertical');
      assert.ok(menu.closest('[data-settings-menu]'), 'The tabs are not in the menu on the left');
      assert.deepEqual(
        within(menu)
          .getAllByRole('tab')
          .map((tab) => tab.textContent),
        splitCsv(names),
      );
    });
  },
);

Then('the settings ask for the fixed dialog size', async function (this: RidrsWorld) {
  await waitFor(() =>
    assert.ok(
      shownScreen(this).querySelector('[data-dialog-fixed]'),
      'The settings do not ask for the fixed dialog size',
    ),
  );
});

Then(
  'the menu of the settings ends with the section {string}',
  async function (this: RidrsWorld, name: string) {
    await waitFor(() => {
      const menu = shownScreen(this).querySelector<HTMLElement>('[data-settings-menu]');
      assert.ok(menu, 'No menu on the left');
      const headings = within(menu).getAllByRole('heading', { level: 2 });
      assert.equal(headings.at(-1)?.textContent, name);
    });
  },
);

Then('the data matrix has the columns {string}', async function (this: RidrsWorld, labels: string) {
  await waitFor(() =>
    assert.deepEqual(
      [...matrix(this).querySelectorAll<HTMLElement>('[data-column]')].map(
        (each) => each.dataset.columnName,
      ),
      splitCsv(labels),
    ),
  );
});

Then(
  'the column {string} is headed by its account card',
  async function (this: RidrsWorld, label: string) {
    await waitFor(() =>
      assert.ok(
        column(this, label).querySelector('[data-contribution] [data-testid$="-connection"]'),
        `The column "${label}" shows no account card`,
      ),
    );
  },
);

Then(
  'the column {string} is headed by {string}',
  async function (this: RidrsWorld, label: string, text: string) {
    await waitFor(() => {
      const head = column(this, label);
      assert.equal(head.querySelector('[data-contribution] > *'), null, 'A card heads the column');
      assert.ok(head.textContent?.includes(text), `The column reads "${head.textContent}"`);
    });
  },
);

Then('the data matrix has the rows {string}', async function (this: RidrsWorld, names: string) {
  await waitFor(() =>
    assert.deepEqual(
      [...matrix(this).querySelectorAll<HTMLElement>('[data-row]')].map((each) =>
        each.getAttribute('aria-label'),
      ),
      splitCsv(names),
    ),
  );
});

Then(
  'the settings region {string} contains the choice {string}',
  async function (this: RidrsWorld, name: string, choice: string) {
    await waitFor(() => {
      const section = within(shownScreen(this)).getByRole('region', { name });
      within(section).getByRole('group', { name: choice });
    });
  },
);

Then(
  'the choice {string} is described by its shifting status',
  function (this: RidrsWorld, name: string) {
    const panel = within(shownScreen(this));
    const status = panel.getByTestId('shifting-status');
    assert.ok(status.id && status.textContent);
    assert.equal(panel.getByRole('group', { name }).getAttribute('aria-describedby'), status.id);
  },
);
