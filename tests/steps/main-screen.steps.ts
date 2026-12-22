// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { type DataTable, Given, Then } from '@cucumber/cucumber';
import { waitFor, within } from '@testing-library/dom';
import { messages as menuMessages } from '../../plugins/ui-main-menu/client/i18n/index.ts';
import configured from '../../plugins/ui-main-screen/layout.json' with { type: 'json' };
import type { RidrsWorld } from '../support/world.ts';
import { splitCsv } from './devices-and-metrics.steps.ts';

/** The main menu's name in every language (ADR 0072). */
const MAIN_MENU = (name: string) => Object.values(menuMessages).some((text) => text.menu === name);

function ui(world: RidrsWorld): HTMLElement {
  const view = world.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  return view.root;
}

async function layout(world: RidrsWorld): Promise<HTMLElement> {
  return within(ui(world)).findByTestId('main-layout');
}

/** The cells of the tile grid that are shown, in order, with the columns they span. */
function shownTiles(grid: HTMLElement) {
  return [...grid.querySelectorAll<HTMLElement>(':scope > [data-tile]')]
    .filter((cell) => !cell.hidden)
    .map((cell) => ({ tile: cell.dataset.tile ?? '', columns: cell.dataset.columns ?? '' }));
}

function happyDom(): { setViewport(viewport: { width: number; height: number }): void } {
  return (globalThis as unknown as { happyDOM: ReturnType<typeof happyDom> }).happyDOM;
}

Given('the main screen is {int} px wide', async function (this: RidrsWorld, width: number) {
  // The layout follows the viewport through media queries, as in the app's window.
  happyDom().setViewport({ width, height: 900 });
  await this.settle();
});

Then("the main screen's breakpoint is {string}", async function (this: RidrsWorld, name: string) {
  const root = await layout(this);
  await waitFor(() => assert.equal(root.dataset.breakpoint, name));
});

Then('the main screen shows the tiles:', async function (this: RidrsWorld, table: DataTable) {
  const grid = await within(ui(this)).findByTestId('slot-main-tile');
  await waitFor(() => assert.deepEqual(shownTiles(grid), table.hashes()));
});

Then('the main screen shows no tiles', async function (this: RidrsWorld) {
  await waitFor(() =>
    assert.equal(within(ui(this)).queryByTestId('slot-main-tile'), null, 'The tiles are shown'),
  );
});

Then(
  'the tile {string} is mounted but hidden',
  async function (this: RidrsWorld, contribution: string) {
    const grid = await within(ui(this)).findByTestId('slot-main-tile');
    await waitFor(() => {
      const cell = grid.querySelector<HTMLElement>(`:scope > [data-tile="${contribution}"]`);
      assert.ok(cell, `No cell for "${contribution}"`);
      assert.ok(
        cell.querySelector(`[data-contribution="${contribution}"]`),
        `"${contribution}" is not mounted`,
      );
      assert.equal(cell.hidden, true, `"${contribution}" is shown`);
    });
  },
);

/** Every export of the client becomes a component that is mounted and shows nothing. */
Given('the client of {string} draws nothing', function (this: RidrsWorld, id: string) {
  const bridge = this.uiBridge;
  assert.ok(bridge, 'Expected the UI bridge');
  const load = bridge.loadModule.bind(bridge);
  bridge.loadModule = async (pluginId) => {
    const module = await load(pluginId);
    if (pluginId !== id) return module;
    return Object.fromEntries(Object.keys(module).map((name) => [name, () => () => {}]));
  };
});

Then(
  'no contribution {string} is mounted',
  async function (this: RidrsWorld, contribution: string) {
    await this.settle();
    assert.equal(ui(this).querySelector(`[data-contribution="${contribution}"]`), null);
  },
);

Then('the top bar is shown', async function (this: RidrsWorld) {
  const bar = await within(ui(this)).findByTestId('slot-main-top-bar');
  await waitFor(() => assert.equal(bar.hidden, false));
});

Then('the top bar is not shown', async function (this: RidrsWorld) {
  const bar = await within(ui(this)).findByTestId('slot-main-top-bar');
  await waitFor(() => assert.equal(bar.hidden, true));
});

Then('the top bar greets the rider for the time of day', async function (this: RidrsWorld) {
  const bar = await within(ui(this)).findByTestId('slot-main-top-bar');
  const hour = new Date().getHours();
  const expected =
    hour >= 5 && hour < 12
      ? 'Good morning'
      : hour >= 12 && hour < 18
        ? 'Good afternoon'
        : 'Good evening';
  await waitFor(() =>
    assert.equal(within(bar).getByRole('heading', { level: 1 }).textContent, expected),
  );
});

Then(
  'the menu offers {string} in this order',
  async function (this: RidrsWorld, entriesCsv: string) {
    const menu = await within(ui(this)).findByRole('navigation', { name: MAIN_MENU });
    await waitFor(() =>
      assert.deepEqual(
        within(menu)
          .getAllByRole('button')
          .map((entry) => entry.textContent),
        splitCsv(entriesCsv),
      ),
    );
  },
);

Then('the menu offers no entries', async function (this: RidrsWorld) {
  const menu = await within(ui(this)).findByRole('navigation', { name: MAIN_MENU });
  await this.settle();
  assert.deepEqual(
    within(menu)
      .queryAllByRole('button')
      .map((entry) => entry.textContent),
    [],
  );
});

/** An entry's name as read aloud: without its styles and what it hides from assistive technology, such as a count badge. */
function entryName(entry: Element): string {
  const copy = entry.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll('style, [aria-hidden="true"]')) hidden.remove();
  return copy.textContent?.trim() ?? '';
}

Then(
  'the menu entry {string} is the current page',
  async function (this: RidrsWorld, name: string) {
    // Beneath a dialog the menu is hidden from assistive technology, yet still marks the page.
    const menu = await within(ui(this)).findByRole('navigation', { name: MAIN_MENU, hidden: true });
    await waitFor(() => {
      const current = menu.querySelectorAll('[aria-current="page"]');
      assert.deepEqual([...current].map(entryName), [name]);
    });
  },
);

/** The rules of every style sheet of the page with `selector`, as one text each. */
const rulesOf = (selector: RegExp): string[] =>
  [...document.querySelectorAll('style')]
    .map((sheet) => sheet.textContent ?? '')
    .flatMap((css) =>
      [...css.matchAll(new RegExp(`${selector.source}\\s*\\{([^}]*)\\}`, 'g'))].map(
        (rule) => rule[1] ?? '',
      ),
    );

Then('the current area has a soft glow along the divider without a frame', () => {
  // The headless DOM cannot paint pseudo-elements. Check the rules that draw the selection.
  const active = rulesOf(/\.mm-list \[data-menu-item\]\[aria-current="page"\]/).join(' ');
  assert.doesNotMatch(active, /--ridrs-card|--ridrs-edge/);
  assert.match(active, /color:\s*var\(--ridrs-text\)/);
  const indicator = rulesOf(/\.mm-list \[data-menu-item\]\[aria-current="page"\]::after/).join(' ');
  assert.match(indicator, /bottom:[^;]*--ridrs-menu-inset/);
  assert.match(indicator, /linear-gradient\(/);
  assert.match(indicator, /radial-gradient\(/);
});

Then(
  'the menu and the global actions are in one bar across the top of the main screen',
  async function (this: RidrsWorld) {
    const root = await layout(this);
    const [menu, actions, column] = await waitFor(() => {
      const found = [
        root.querySelector('[data-testid="slot-main-menu"]'),
        root.querySelector('[data-testid="slot-main-action"]'),
        root.querySelector('.ms-column'),
      ];
      assert.ok(found.every(Boolean), 'The menu, the actions or the page is missing');
      return found as [Element, Element, Element];
    });
    const bar = menu.closest('[data-testid="main-header"]');
    assert.ok(bar, 'The menu is not in the bar across the top');
    assert.equal(
      actions.closest('[data-testid="main-header"]'),
      bar,
      'The actions are not in the bar of the menu',
    );
    assert.ok(
      bar.compareDocumentPosition(column) & Node.DOCUMENT_POSITION_FOLLOWING,
      'The bar is not above the page',
    );
    // The headless DOM has no layout: the rules say where the window shows the bar, at every breakpoint.
    const areas = rulesOf(/\.ms-root(?:\[data-breakpoint="\w+"\])?/)
      .map((rule) => /grid-template-areas:\s*([^;]+)/.exec(rule)?.[1]?.trim())
      .filter((value): value is string => value !== undefined);
    assert.ok(areas.length > 0, 'The main screen places nothing');
    for (const value of areas) {
      assert.match(value, /^"header"\s+"main"$/, `The main screen places ${value}`);
    }
    assert.ok(
      rulesOf(/\.ms-header/).some((rule) => /grid-area:\s*header/.test(rule)),
      'The bar is not in the row across the top',
    );
  },
);

Then(
  'the tile {string} is shown on the main screen',
  async function (this: RidrsWorld, contribution: string) {
    const grid = await within(ui(this)).findByTestId('slot-main-tile');
    await waitFor(() =>
      assert.ok(
        shownTiles(grid).some(({ tile }) => tile === contribution),
        `"${contribution}" is not shown`,
      ),
    );
  },
);

Then(
  "the main screen's layout places none of the tiles {string}",
  function (this: RidrsWorld, contributions: string) {
    const placed = configured.tiles.map((tile) => tile.contribution);
    for (const contribution of splitCsv(contributions)) {
      assert.ok(!placed.includes(contribution), `The layout places "${contribution}"`);
    }
  },
);

Then('ridrs has no plugin {string}', function (this: RidrsWorld, id: string) {
  const dir = resolve(import.meta.dirname, '../../plugins', id);
  assert.ok(!existsSync(resolve(dir, 'manifest.json')), `The plugin "${id}" still exists`);
});

Then(
  'the manifest of {string} contributes no {string}',
  async function (this: RidrsWorld, id: string, contribution: string) {
    const { readFile } = await import('node:fs/promises');
    const manifest = JSON.parse(
      await readFile(resolve(import.meta.dirname, '../../plugins', id, 'manifest.json'), 'utf8'),
    ) as { ui?: { contributions?: { id: string }[] } };
    const ids = (manifest.ui?.contributions ?? []).map((c) => c.id);
    assert.ok(!ids.includes(contribution), `"${id}" still contributes "${contribution}"`);
  },
);

Then('the bottom navigation offers {string}', async function (this: RidrsWorld, names: string) {
  const bar = await within(ui(this)).findByTestId('mobile-tabs');
  await waitFor(() =>
    assert.deepEqual(within(bar).getAllByRole('button').map(entryName), splitCsv(names)),
  );
});

Then('the mobile actions are closed', async function (this: RidrsWorld) {
  const toggle = await within(ui(this)).findByRole('button', { name: 'Menu' });
  await waitFor(() => assert.equal(toggle.getAttribute('aria-expanded'), 'false'));
});

Then('the mobile actions offer {string}', async function (this: RidrsWorld, names: string) {
  const panel = await within(ui(this)).findByRole('group', { name: 'Menu' });
  await waitFor(() =>
    assert.deepEqual(
      within(panel)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label') ?? entryName(button)),
      splitCsv(names),
    ),
  );
});
