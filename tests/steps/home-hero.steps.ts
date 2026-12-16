// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { Given, Then, When } from '@cucumber/cucumber';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';

const FIXTURES = resolve(import.meta.dirname, '../fixtures/plugins/home-hero');

function hero(world: RidrsWorld): HTMLElement {
  const view = world.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  return within(view.root).getByTestId('main-hero');
}

/** Sets the next ride as the menu does after a drop: through `ride.next-set`, as a UI client. */
/** Changes the next ride as its tile does (ADR 0123): what the rider did, the owner the rest. */
async function setNextRide(world: RidrsWorld, change: object): Promise<void> {
  await world
    .ensureHost()
    .callService('ride.next-set', { key: 'next', change }, { pluginId: 'ui-bridge' });
  await world.flushState();
  await world.settle();
}

Given('the hero fixture routes are installed', function (this: RidrsWorld) {
  this.extraPluginDirs.push(FIXTURES);
});

When("the next ride's route is {string}", async function (this: RidrsWorld, title: string) {
  // The fixture's route ids are their titles in lower case, words joined by dashes.
  const route = title.toLowerCase().replaceAll(' ', '-');
  await setNextRide(this, {
    action: 'set',
    route: {
      offer: `fixture-hero/${route}`,
      world: { landscape: 'fixture-hero/landscape', route },
      title,
    },
  });
});

When('the next ride holds no route any more', async function (this: RidrsWorld) {
  await setNextRide(this, { action: 'remove', part: 'route' });
});

const remembered = new WeakMap<RidrsWorld, string>();

async function landscape(world: RidrsWorld): Promise<string> {
  return waitFor(() => {
    const src = hero(world).querySelector('img')?.getAttribute('src') ?? '';
    assert.match(
      src,
      /\/assets\/pictures\/(alpensee|mittelmeer|toskana|dolomiten|atlantik)\.webp$/,
    );
    return src;
  });
}

Then("the hero shows ridrs' own picture", async function (this: RidrsWorld) {
  await landscape(this);
});

Then('I remember the hero landscape', async function (this: RidrsWorld) {
  remembered.set(this, await landscape(this));
});

Then('the hero still shows the remembered landscape', async function (this: RidrsWorld) {
  assert.equal(await landscape(this), remembered.get(this));
});

Then('the hero shows a different landscape', async function (this: RidrsWorld) {
  assert.ok(remembered.has(this));
  await this.waitForIo(() => {
    const src = hero(this).querySelector('img')?.getAttribute('src');
    return !!src && src !== remembered.get(this);
  }, 'the next day’s hero');
  assert.notEqual(await landscape(this), remembered.get(this));
});

Then(
  "the hero shows the route's picture {string}",
  async function (this: RidrsWorld, file: string) {
    await waitFor(() => {
      const src = hero(this).querySelector('img')?.getAttribute('src') ?? '';
      assert.ok(src.endsWith(`/fixture-hero-routes/${file}`), `The hero shows ${src}`);
    });
  },
);

// happy-dom has no layout and loads no picture: the declared place, and the browser's own event.
Then(
  /^the hero keeps the (right side|middle) of its picture$/,
  async function (this: RidrsWorld, part: string) {
    await waitFor(() =>
      assert.equal(
        hero(this).querySelector('img')?.dataset.keep,
        part === 'middle' ? 'middle' : 'right',
      ),
    );
  },
);

When("the hero's picture {string} does not load", async function (this: RidrsWorld, file: string) {
  const picture = await waitFor(() => {
    const shown = hero(this).querySelector('img');
    assert.ok(shown, 'The hero shows no picture');
    assert.ok(shown.src.endsWith(`/${file}`), `The hero shows ${shown.src}`);
    return shown;
  });
  fireEvent.error(picture);
  await this.settle();
});

Then("the hero's credits read {string}", async function (this: RidrsWorld, credits: string) {
  await waitFor(() =>
    assert.equal(hero(this).querySelector('[data-credits]')?.textContent?.trim(), credits),
  );
});

Then('the hero shows no credits', async function (this: RidrsWorld) {
  await this.settle();
  assert.equal(hero(this).querySelector('[data-credits]'), null, 'The hero shows credits');
});

Then('the hero is not shown', async function (this: RidrsWorld) {
  const view = this.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  // A boolean, not the element: a failure must not print the whole headless DOM.
  await waitFor(() =>
    assert.ok(view.root.querySelector('[data-testid="main-hero"]') === null, 'The hero is shown'),
  );
});
