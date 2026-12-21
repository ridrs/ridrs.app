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
  'the Me dialog uses the narrow frame and shows no avatar or personal name in the profile header',
  async function (this: RidrsWorld) {
    await waitFor(() => {
      const screen = shownScreen(this);
      assert.ok(
        screen.querySelector('[data-dialog-narrow]'),
        'Expected data-dialog-narrow on the Me overview',
      );
      assert.equal(
        screen.querySelector('[data-dialog-wide]'),
        null,
        'The Me overview asks for no wide dialog',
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

Then('the W\\/kg ratio reads {string}', async function (this: RidrsWorld, expected: string) {
  await waitFor(() => {
    assert.equal(within(shownScreen(this)).getByTestId('watts-per-kg').textContent, expected);
  });
});

Then('the editor shows no W\\/kg', async function (this: RidrsWorld) {
  await this.settle();
  const editor = shownScreen(this).querySelector<HTMLElement>('.me-editor-body');
  assert.ok(editor, 'Expected the editor of Me');
  assert.equal(editor.querySelector('[data-testid="watts-per-kg"]'), null, 'The editor shows W/kg');
  assert.ok(!editor.textContent?.includes('W/kg'), 'The editor names W/kg');
});

Then('the zone models in the editor name no FTP or LTHR', async function (this: RidrsWorld) {
  await this.settle();
  const rows = [...shownScreen(this).querySelectorAll<HTMLElement>('.me-ed-model')];
  assert.equal(rows.length, 2, 'Expected the power and the heart rate zone model in the editor');
  for (const row of rows) {
    assert.ok(
      !/FTP|LTHR/.test(row.textContent ?? ''),
      `The zone model names a reference: ${row.textContent}`,
    );
  }
});

Then(
  'the Me header shows the data source {string} as {string}',
  async function (this: RidrsWorld, provider: string, state: string) {
    await waitFor(() => {
      const header = shownScreen(this).querySelector<HTMLElement>('[data-testid="me-header"]');
      assert.ok(header, 'Expected the Me profile header');
      const source = within(header).getByTestId('me-source');
      assert.equal(within(source).getByTestId('me-source-provider').textContent, provider);
      assert.equal(within(source).getByTestId('me-source-state').textContent, state);
    });
  },
);

Then(
  'the data source in the Me header is one button with no mark and one dot',
  async function (this: RidrsWorld) {
    await waitFor(() => {
      const header = shownScreen(this).querySelector<HTMLElement>('[data-testid="me-header"]');
      assert.ok(header, 'Expected the Me profile header');
      const source = within(header).getByTestId('me-source');
      assert.equal(source.tagName, 'BUTTON', 'The whole oval is not the button');
      assert.equal(source.querySelectorAll('button').length, 0, 'A second button sits in the oval');
      assert.equal(source.querySelector('.me-source-mark'), null, 'The oval still shows a mark');
      // The state's dot only: no separator dot between the name and the state.
      assert.ok(
        !(source.textContent ?? '').includes('·'),
        'A separator dot stands before the state',
      );
      assert.equal(source.querySelectorAll('.me-source-dot').length, 1);
    });
  },
);

Then('the tab {string} is selected', async function (this: RidrsWorld, name: string) {
  await waitFor(() => {
    const tab = within(shownScreen(this)).getByRole('tab', { name });
    assert.equal(tab.getAttribute('aria-selected'), 'true');
  });
});
