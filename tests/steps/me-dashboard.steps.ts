// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Then } from '@cucumber/cucumber';
import { waitFor, within } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';

function shownScreen(world: RidrsWorld): HTMLElement {
  const view = world.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  const screen = [...view.root.querySelectorAll<HTMLElement>('[data-screen]')].at(-1);
  assert.ok(screen, 'No screen is shown');
  return screen;
}

Then(
  'the Me dialog uses the wide frame and shows no avatar or personal name in the profile header',
  async function (this: RidrsWorld) {
    await waitFor(() => {
      const screen = shownScreen(this);
      assert.ok(
        screen.querySelector('[data-dialog-wide]'),
        'Expected data-dialog-wide on the Me page',
      );
      assert.equal(
        screen.querySelector('img'),
        null,
        'Expected no avatar or picture on the Me page',
      );
      const header = screen.querySelector('[data-testid="me-header"]');
      assert.ok(header, 'Expected the Me profile header');
      assert.ok(
        !header.textContent?.includes('Alex Rider'),
        'Personal name must not appear in header',
      );
    });
  },
);

Then(
  'the Me ride statistics show {string} rides and {string} riding time',
  async function (this: RidrsWorld, rides: string, time: string) {
    await waitFor(() => {
      const screen = shownScreen(this);
      assert.deepEqual(
        [
          within(screen).getByTestId('stat-rides').textContent,
          within(screen).getByTestId('stat-time').textContent,
        ],
        [rides, time],
      );
    });
  },
);

Then('the Me ride statistics show no distance', async function (this: RidrsWorld) {
  await waitFor(() => {
    const screen = shownScreen(this);
    within(screen).getByTestId('stat-rides');
    assert.equal(
      within(screen).queryByTestId('stat-distance') === null,
      true,
      'Expected no distance statistic',
    );
  });
});

Then('the W\\/kg ratio reads {string}', async function (this: RidrsWorld, expected: string) {
  await waitFor(() => {
    assert.equal(within(shownScreen(this)).getByTestId('watts-per-kg').textContent, expected);
  });
});

Then('the Me zone overview shows no text inputs', async function (this: RidrsWorld) {
  await waitFor(() => {
    assert.equal(shownScreen(this).querySelectorAll('input').length, 0);
  });
});

Then(
  'the {word} zone overview row {int} reads {string}, {string} and {string} with a zone colour',
  async function (
    this: RidrsWorld,
    kindWord: string,
    n: number,
    num: string,
    name: string,
    limit: string,
  ) {
    const kind = kindWord === 'power' ? 'power' : 'heartRate';
    await waitFor(() => {
      const row = within(shownScreen(this)).getByTestId(`${kind}-overview-zone-${n}`);
      assert.equal(row.querySelector('[data-zone-num]')?.textContent, num);
      assert.equal(row.querySelector('[data-zone-name]')?.textContent, name);
      assert.equal(row.querySelector('[data-zone-limit]')?.textContent, limit);
      const swatch = row.querySelector<HTMLElement>('[data-zone-swatch]');
      assert.ok(swatch?.getAttribute('style')?.includes('--zone-color'), 'Expected a zone colour');
    });
  },
);

Then(
  'the heart rate zone overview row {int} reads {string}, {string} and {string} with a zone colour',
  async function (this: RidrsWorld, n: number, num: string, name: string, limit: string) {
    await waitFor(() => {
      const row = within(shownScreen(this)).getByTestId(`heartRate-overview-zone-${n}`);
      assert.equal(row.querySelector('[data-zone-num]')?.textContent, num);
      assert.equal(row.querySelector('[data-zone-name]')?.textContent, name);
      assert.equal(row.querySelector('[data-zone-limit]')?.textContent, limit);
      const swatch = row.querySelector<HTMLElement>('[data-zone-swatch]');
      assert.ok(swatch?.getAttribute('style')?.includes('--zone-color'), 'Expected a zone colour');
    });
  },
);

Then(
  'the Me header shows the data source {string} as {string}',
  async function (this: RidrsWorld, provider: string, state: string) {
    await waitFor(() => {
      const header = shownScreen(this).querySelector<HTMLElement>('[data-testid="me-header"]');
      assert.ok(header, 'Expected the Me profile header');
      const source = within(header).getByRole('group', { name: /^(Data source|Datenquelle)$/ });
      assert.equal(within(source).getByTestId('me-source-provider').textContent, provider);
      assert.equal(within(source).getByTestId('me-source-state').textContent, state);
    });
  },
);

Then('the tab {string} is selected', async function (this: RidrsWorld, name: string) {
  await waitFor(() => {
    const tab = within(shownScreen(this)).getByRole('tab', { name });
    assert.equal(tab.getAttribute('aria-selected'), 'true');
  });
});
