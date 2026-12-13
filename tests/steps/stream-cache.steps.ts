// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import type { StreamCache, StreamCacheUsage } from '@ridrs/contracts';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';

/** A cache of streamed videos in memory (ADR 0178): what it holds and its limit, in bytes. */
const caches = new WeakMap<RidrsWorld, StreamCacheUsage>();
const PROBE = 'test-stream-cache';
const GB = 1_000_000_000;

function usage(world: RidrsWorld): StreamCacheUsage {
  const found = caches.get(world);
  assert.ok(found, 'Expected a test stream cache');
  return found;
}

Given(
  'a test stream cache holding {float} GB of {int} GB',
  async function (this: RidrsWorld, bytes: number, limit: number) {
    caches.set(this, { bytes: Math.round(bytes * GB), limit: limit * GB });
    const cache: StreamCache = {
      read: async () => usage(this),
      setLimit: async (next) => void caches.set(this, { ...usage(this), limit: next }),
      clear: async () => void caches.set(this, { ...usage(this), bytes: 0 }),
    };
    this.getBehavior(PROBE).providedImplementations.set('storage.stream-cache', cache);
    await this.writeProbePluginFolder({
      folder: PROBE,
      id: PROBE,
      types: ['test'],
      provides: ['storage.stream-cache'],
    });
  },
);

function ui(world: RidrsWorld): HTMLElement {
  const view = world.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  return view.root;
}

const section = (world: RidrsWorld) => ui(world).querySelector<HTMLElement>('[data-stream-cache]');

Then(
  'the stream cache in the settings reads {string}',
  async function (this: RidrsWorld, text: string) {
    await waitFor(() =>
      assert.equal(section(this)?.querySelector('[data-stream-cache-usage]')?.textContent, text),
    );
  },
);

When('I set the stream cache limit to {int} GB', async function (this: RidrsWorld, limit: number) {
  const field = await waitFor(() => {
    const found = section(this);
    assert.ok(found, 'No stream cache in the settings');
    return within(found).getByRole('spinbutton');
  });
  fireEvent.change(field, { target: { value: String(limit) } });
  // Confirmed with Enter, after the value typed has shown.
  await this.settle();
  fireEvent.keyDown(field, { key: 'Enter' });
  await this.settle();
});

Then(
  'the test stream cache has a limit of {int} GB',
  async function (this: RidrsWorld, limit: number) {
    await waitFor(() => assert.equal(usage(this).limit, limit * GB));
  },
);

Then('the settings show no stream cache', async function (this: RidrsWorld) {
  await within(ui(this)).findByRole('heading', { name: 'Settings' });
  await this.settle();
  assert.equal(section(this), null);
});
