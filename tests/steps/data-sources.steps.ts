// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { type DataTable, Given, Then, When } from '@cucumber/cucumber';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';
import { splitCsv } from './devices-and-metrics.steps.ts';

const DATA_SOURCE_PLUGINS = resolve(import.meta.dirname, '../fixtures/plugins/data-source');
const ME_PREVIEW_PATH = 'config/user/ui-area-me/preview.json';

function ui(world: RidrsWorld): HTMLElement {
  const view = world.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  return view.root;
}

/** The innermost screen shown, as a screen in a dialog or in the content area sits in another. */
function shownScreen(world: RidrsWorld): HTMLElement {
  const screen = [...ui(world).querySelectorAll<HTMLElement>('[data-screen]')].at(-1);
  assert.ok(screen, 'No screen is shown');
  return screen;
}

/**
 * A row of the data matrix in Data & connections (ADR 0150): a group (a radiogroup for a source)
 * named like the data type. The tab is opened when the settings show another one.
 */
async function row(world: RidrsWorld, name: string): Promise<HTMLElement> {
  const find = () =>
    within(shownScreen(world)).queryByRole('radiogroup', { name }) ??
    within(shownScreen(world)).queryByRole('group', { name });
  const found = await waitFor(() => {
    const here =
      find() ?? shownScreen(world).querySelector<HTMLElement>('#settings-tab-connections');
    assert.ok(here, `No row "${name}" and no tab Data & connections`);
    return here;
  });
  if (found.getAttribute('role') === 'tab') {
    fireEvent.click(found);
    await world.settle();
    return await waitFor(() => {
      const here = find();
      assert.ok(here, `No row "${name}" in Data & connections`);
      return here;
    });
  }
  return found;
}

/** The radios and switches of a row, by their provider: their name without the row's. */
function choicesOf(
  group: HTMLElement,
  name: string,
  role: 'radio' | 'switch' | 'any' = 'any',
): HTMLElement[] {
  const roles = role === 'any' ? (['radio', 'switch'] as const) : ([role] as const);
  return roles
    .flatMap((each) => within(group).queryAllByRole(each))
    .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
    .filter((element) => element.getAttribute('aria-label')?.startsWith(`${name}: `));
}

export function providerOf(element: HTMLElement, name: string): string {
  return (element.getAttribute('aria-label') ?? '').slice(name.length + 2);
}

const isDisabled = (element: HTMLElement): boolean =>
  (element as HTMLButtonElement).disabled || element.getAttribute('aria-disabled') === 'true';

export { choicesOf, isDisabled, row as settingsRow };

Given('the test data source plugin is removed', function (this: RidrsWorld) {
  this.extraPluginDirs = this.extraPluginDirs.filter((dir) => dir !== DATA_SOURCE_PLUGINS);
});

Then('the page shows the section {string}', async function (this: RidrsWorld, section: string) {
  await waitFor(() => {
    const headings = within(shownScreen(this))
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent);
    assert.ok(headings.includes(section), `Sections: ${headings.join(', ')}`);
  });
});

Then('the page says {string}', async function (this: RidrsWorld, text: string) {
  await waitFor(() =>
    assert.ok(
      shownScreen(this).textContent?.includes(text),
      `The page reads "${shownScreen(this).textContent}"`,
    ),
  );
});

When(
  'I choose {string} in the row {string}',
  async function (this: RidrsWorld, provider: string, name: string) {
    const group = await row(this, name);
    const radio = await waitFor(() => {
      const found = choicesOf(group, name, 'radio').find(
        (each) => providerOf(each, name) === provider,
      );
      assert.ok(found, `The row "${name}" offers no "${provider}"`);
      return found;
    });
    fireEvent.click(radio);
    await this.settle();
  },
);

When(
  'I switch {string} {word} in the row {string}',
  async function (this: RidrsWorld, provider: string, onOff: string, name: string) {
    const group = await row(this, name);
    const toggle = await waitFor(() => {
      const found = choicesOf(group, name, 'switch').find(
        (each) => providerOf(each, name) === provider,
      );
      assert.ok(found, `The row "${name}" has no switch "${provider}"`);
      return found;
    });
    if ((toggle.getAttribute('aria-checked') === 'true') !== (onOff === 'on')) {
      fireEvent.click(toggle);
      await this.settle();
    }
    await waitFor(() => assert.equal(toggle.getAttribute('aria-checked'), String(onOff === 'on')));
  },
);

Then(
  'the row {string} has the switches {string} on',
  async function (this: RidrsWorld, name: string, providersCsv: string) {
    const group = await row(this, name);
    await waitFor(() =>
      assert.deepEqual(
        choicesOf(group, name, 'switch')
          .filter((each) => each.getAttribute('aria-checked') === 'true')
          .map((each) => providerOf(each, name)),
        splitCsv(providersCsv),
      ),
    );
  },
);

Then(
  'the switch {string} of the row {string} is disabled',
  async function (this: RidrsWorld, provider: string, name: string) {
    const group = await row(this, name);
    await waitFor(() => {
      const found = choicesOf(group, name, 'switch').find(
        (each) => providerOf(each, name) === provider,
      );
      assert.ok(
        found && isDisabled(found),
        `The switch "${provider}" of "${name}" is not disabled`,
      );
    });
  },
);

Then(
  'the row {string} says {string}',
  async function (this: RidrsWorld, name: string, text: string) {
    const group = await row(this, name);
    await waitFor(() =>
      assert.ok(group.textContent?.includes(text), `The row reads "${group.textContent}"`),
    );
  },
);

Then(
  'the row {string} offers {string}',
  async function (this: RidrsWorld, name: string, providersCsv: string) {
    const group = await row(this, name);
    await waitFor(() =>
      assert.deepEqual(
        choicesOf(group, name)
          .filter((each) => !isDisabled(each))
          .map((each) => providerOf(each, name)),
        splitCsv(providersCsv),
      ),
    );
  },
);

Then(
  'the row {string} lists {string}',
  async function (this: RidrsWorld, name: string, providersCsv: string) {
    const group = await row(this, name);
    await waitFor(() =>
      assert.deepEqual(
        choicesOf(group, name).map((each) => providerOf(each, name)),
        splitCsv(providersCsv),
      ),
    );
  },
);

/** The library section of the Training area: a block per provider. */
function libraryOf(world: RidrsWorld, provider: string): HTMLElement | null {
  return shownScreen(world).querySelector<HTMLElement>(
    `[data-testid="library"] [data-provider="${provider}"]`,
  );
}

Then(
  'the library lists the workout {string} of {string}',
  async function (this: RidrsWorld, name: string, provider: string) {
    await waitFor(() => {
      const block = libraryOf(this, provider);
      assert.ok(block, `The library shows nothing of ${provider}`);
      const names = [...block.querySelectorAll('article h4')].map((card) => card.textContent);
      assert.ok(names.includes(name), `The library of ${provider} lists ${names.join(', ')}`);
    });
  },
);

Then(
  'the library lists these workouts of {string}:',
  async function (this: RidrsWorld, provider: string, table: DataTable) {
    await waitFor(() => {
      const block = libraryOf(this, provider);
      assert.ok(block, `The library shows nothing of ${provider}`);
      const listed = [...block.querySelectorAll('article')].map((card) => ({
        name: card.querySelector('h4')?.textContent ?? '',
        details: card.querySelector('span')?.textContent ?? '',
      }));
      assert.deepEqual(listed, table.hashes());
    });
  },
);

Then(
  'the library lists no workouts of {string}',
  async function (this: RidrsWorld, provider: string) {
    // The library is there: its heading names the section.
    await within(shownScreen(this)).findByRole('heading', {
      level: 2,
      name: /library|Bibliothek/i,
    });
    await waitFor(() => assert.equal(libraryOf(this, provider), null));
  },
);

Then(
  'the row {string} has {string} chosen',
  async function (this: RidrsWorld, name: string, provider: string) {
    const group = await row(this, name);
    await waitFor(() =>
      assert.deepEqual(
        choicesOf(group, name, 'radio')
          .filter((each) => each.getAttribute('aria-checked') === 'true')
          .map((each) => providerOf(each, name)),
        [provider],
      ),
    );
  },
);

Then(
  'the row {string} shows the status {string}',
  async function (this: RidrsWorld, name: string, status: string) {
    const group = await row(this, name);
    await waitFor(() => assert.equal(within(group).getByRole('status').textContent, status));
  },
);

Then(
  'the row {string} shows a status starting with {string}',
  async function (this: RidrsWorld, name: string, start: string) {
    const group = await row(this, name);
    await waitFor(() => {
      const status = within(group).getByRole('status').textContent ?? '';
      assert.ok(status.startsWith(start), `The status reads "${status}"`);
    });
  },
);

Then('the button {string} is disabled', async function (this: RidrsWorld, name: string) {
  await waitFor(() =>
    assert.equal(
      (within(shownScreen(this)).getByRole('button', { name }) as HTMLButtonElement).disabled,
      true,
    ),
  );
});

Then(
  'the Training area offers the button {string}',
  async function (this: RidrsWorld, name: string) {
    await within(shownScreen(this)).findByRole('button', { name });
  },
);

Then('the button {string} is enabled', async function (this: RidrsWorld, name: string) {
  await waitFor(() =>
    assert.equal(
      (within(shownScreen(this)).getByRole('button', { name }) as HTMLButtonElement).disabled,
      false,
    ),
  );
});

Given(
  'the Me area kept an FTP of {int} W and a weight of {float} kg before the athlete profile existed',
  async function (this: RidrsWorld, ftp: number, weight: number) {
    // As written then: `showOnToday` was dropped with ADR 0118, the weekly goal with ADR 0121.
    const value = { ftp, weight, weeklyHours: 5, showOnToday: true };
    const text = `${JSON.stringify({ version: 1, value })}\n`;
    await this.settingsFiles.write(ME_PREVIEW_PATH, new TextEncoder().encode(text));
  },
);

Then(
  'the Me area keeps no FTP and no weight of its own any more',
  async function (this: RidrsWorld) {
    await waitFor(() => {
      const file = this.settingsFiles.files.get(ME_PREVIEW_PATH);
      assert.ok(file, 'The Me area keeps no preview document');
      const { value } = JSON.parse(new TextDecoder().decode(file)) as {
        value: Record<string, unknown>;
      };
      assert.deepEqual(Object.keys(value), []);
    });
  },
);
