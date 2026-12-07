// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Given, Then, When } from '@cucumber/cucumber';
import { waitFor, within } from '@testing-library/dom';
import { PICTURE_BYTES, SimulatedDrop } from '../support/simulated-drop.ts';
import type { RidrsWorld } from '../support/world.ts';
import { splitCsv, useRealPlugins } from './devices-and-metrics.steps.ts';

/** Where `storage-media-node` keeps the media (`docs/ideas/video-sources.md`). */
const MEDIA_DIR_ENV = 'RIDRS_MEDIA_DIR';

/** The workout files of the import scenarios. */
const WORKOUT_FILES = resolve(import.meta.dirname, '../fixtures/workout-import/files');

/** The start of a PNG picture: a file ridrs cannot import. */
const PICTURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

const drops = new WeakMap<RidrsWorld, SimulatedDrop>();

/** The layer over the main screen while files are dragged, if the UI shows it. */
function layer(world: RidrsWorld): HTMLElement | null {
  return (
    world.uiViews[0]?.root.querySelector<HTMLElement>('[data-testid="file-drop-layer"]') ?? null
  );
}

async function shownLayer(world: RidrsWorld): Promise<HTMLElement> {
  return waitFor(() => {
    const shown = layer(world);
    assert.ok(shown, 'Expected the drop layer to be shown');
    return shown;
  });
}

export function drop(world: RidrsWorld): SimulatedDrop {
  const simulation = drops.get(world);
  assert.ok(simulation, 'Expected the simulated drop');
  return simulation;
}

Given(
  'the ridrs plugins {string} together with the simulated drop',
  async function (this: RidrsWorld, pluginsCsv: string) {
    await useRealPlugins(this, splitCsv(pluginsCsv));
    const media = mkdtempSync(join(tmpdir(), 'ridrs-media-'));
    process.env[MEDIA_DIR_ENV] = media;
    const simulation = new SimulatedDrop(media);
    drops.set(this, simulation);
    this.getBehavior('simulated-drop').providedImplementations.set(
      'data.drop',
      simulation.provider,
    );
    await this.writeProbePluginFolder({
      folder: 'simulated-drop',
      id: 'simulated-drop',
      types: ['test'],
      provides: ['data.drop'],
    });
    this.useMemoryStorage();
  },
);

Given(
  'the rider drags the Incyclist package {string} onto the window',
  async function (this: RidrsWorld, name: string) {
    await drop(this).drag(name, 'incyclist');
  },
);

Given(
  'the rider drags the Incyclist package {string} with a stored video onto the window',
  async function (this: RidrsWorld, name: string) {
    await drop(this).drag(name, 'incyclist-stored');
  },
);

Given(
  'the rider drags the Incyclist package {string} with a preview picture onto the window',
  async function (this: RidrsWorld, name: string) {
    await drop(this).drag(name, 'pictured');
  },
);

Given(
  'the rider drags the video2gpx package {string} onto the window',
  async function (this: RidrsWorld, name: string) {
    await drop(this).drag(name, 'video2gpx');
  },
);

Given(
  'the rider drags a ZIP {string} without a control file onto the window',
  async function (this: RidrsWorld, name: string) {
    await drop(this).drag(name, 'no-control-file');
  },
);

Given(
  'the rider drags the workout file {string} onto the window',
  function (this: RidrsWorld, name: string) {
    drop(this).dragBytes(name, new Uint8Array(readFileSync(resolve(WORKOUT_FILES, name))));
  },
);

/** The invented Testpass of the Scenic fixtures: a route's GPX, 3 km due north, 150 m up. */
const GPX_ROUTE = resolve(import.meta.dirname, '../fixtures/scenic/gpx-route.gpx');

Given(
  'the rider drags the GPX {string} of the Testpass onto the window',
  function (this: RidrsWorld, name: string) {
    drop(this).dragBytes(name, new Uint8Array(readFileSync(GPX_ROUTE)));
  },
);

Given(
  'the rider drags the GPX {string} without a track onto the window',
  function (this: RidrsWorld, name: string) {
    drop(this).dragBytes(
      name,
      new TextEncoder().encode(
        '<?xml version="1.0"?><gpx version="1.1"><metadata><name>Leer</name></metadata></gpx>',
      ),
    );
  },
);

Given(
  'the rider drags the file {string} onto the window',
  function (this: RidrsWorld, name: string) {
    drop(this).dragBytes(name, PICTURE);
  },
);

/**
 * Waits until `file-drop` has read every dragged file: no verdict is `reading` any more. A drag
 * that was cancelled (Escape) is gone with its files: nothing is left to read.
 */
async function filesRead(world: RidrsWorld): Promise<void> {
  await world.waitForIo(() => {
    const drag = world.ensureHost().getState('file.drop').get('window') as
      | { files: { verdict: { kind: string } }[] }
      | undefined;
    return drag === undefined || drag.files.every((file) => file.verdict.kind !== 'reading');
  }, 'the dragged files to be read');
}

When('the dragged files are read', async function (this: RidrsWorld) {
  await filesRead(this);
});

/** A drag event as WebKit gives it while files hover; with the move key, ⌘ and Shift are held. */
function dragEvent(type: string, transfer: object, move: boolean): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: transfer });
  for (const key of ['metaKey', 'shiftKey']) Object.defineProperty(event, key, { value: move });
  return event;
}

async function letGo(world: RidrsWorld, move: boolean): Promise<void> {
  drop(world).drop();
  // Where the UI is shown, the files are let go over the layer that shows them, if it shows them.
  if (world.uiViews[0]) {
    await filesRead(world);
    // Files ridrs cannot import have no layer; anything else is shown on it.
    const drag = world.ensureHost().getState('file.drop').get('window') as
      | { files: { verdict: { kind: string } }[] }
      | undefined;
    if (!drag?.files.some((file) => ['workouts', 'route', 'plugin'].includes(file.verdict.kind))) {
      await world.settle();
      return;
    }
    const target = await shownLayer(world);
    const takes = target.dataset.takes !== undefined;
    target.dispatchEvent(
      dragEvent('drop', { types: ['Files'], dropEffect: move ? 'move' : 'copy' }, move),
    );
    // What the layer takes is added once its import is done; the layer then says what it did.
    if (takes) {
      await waitFor(
        () => assert.ok(layer(world)?.dataset.phase === 'done', 'The files are still being added'),
        {
          timeout: 5000,
        },
      );
    }
  }
  await world.settle();
}

When('the rider lets go of it', async function (this: RidrsWorld) {
  await letGo(this, false);
});

When('the rider lets go of it holding the move key', async function (this: RidrsWorld) {
  await letGo(this, true);
});

When('the rider holds the move key', async function (this: RidrsWorld) {
  await pointerOver(this, true);
});

When('the rider presses Escape', async function (this: RidrsWorld) {
  const shown = await shownLayer(this);
  shown.ownerDocument.body.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  );
  await this.settle();
});

Then(
  'the dragged file {string} is removed from where it lay',
  async function (this: RidrsWorld, name: string) {
    await this.waitForIo(() => drop(this).removed.has(name), `"${name}" to be removed`);
  },
);

Then(
  'the dragged file {string} is still where it lay',
  async function (this: RidrsWorld, name: string) {
    await this.settle();
    assert.ok(!drop(this).removed.has(name), `"${name}" was removed from where it lay`);
  },
);

Then('the route import {string} failed', async function (this: RidrsWorld, key: string) {
  await this.waitForIo(
    () =>
      (this.ensureHost().getState('route.import').get(key) as { state?: string } | undefined)
        ?.state === 'failed',
    `the import of "${key}" to fail`,
  );
});

When('the rider drags it out of the window again', function (this: RidrsWorld) {
  drop(this).leave();
});

Then('the call resolved with the preview {string}', function (this: RidrsWorld, expected: string) {
  const call = this.lastCall;
  assert.ok(call, 'No call was made');
  assert.ok(call.resolved, `The call was rejected: ${String(!call.resolved && call.error)}`);
  const answer = call.value as
    | {
        ok: true;
        preview: {
          kind: string;
          title: string;
          distance: number;
          ascent: number;
          sparkline?: number[];
        };
      }
    | { ok: false; reason: string };
  assert.ok(answer.ok, `No preview: ${answer.ok ? '' : answer.reason}`);
  const { kind, title, distance, ascent, sparkline } = answer.preview;
  assert.ok((sparkline?.length ?? 0) >= 2, 'The preview has no profile');
  assert.equal(
    `${title}: ${kind}, ${(distance / 1000).toFixed(1)} km, ${Math.round(ascent)} m`,
    expected,
  );
});

Then("the preview shows the package's picture", function (this: RidrsWorld) {
  const answer = this.lastCall?.resolved
    ? (this.lastCall.value as { preview?: { thumbnail?: string } })
    : undefined;
  const url = answer?.preview?.thumbnail ?? '';
  assert.ok(url.startsWith('data:image/jpeg;base64,'), `The preview shows "${url}"`);
  assert.deepEqual(new Uint8Array(Buffer.from(url.split(',')[1] ?? '', 'base64')), PICTURE_BYTES);
});

Then(
  'the route offer {string} shows the picture {string}',
  async function (this: RidrsWorld, key: string, file: string) {
    await this.waitForIo(() => {
      const offer = this.ensureHost().getState('route.offer').get(key) as
        | { thumbnail?: string }
        | undefined;
      return offer?.thumbnail?.endsWith(`/${key}/${file}`) === true;
    }, `"${key}" to show ${file}`);
  },
);

Then('the drop layer shows the tile {string}', async function (this: RidrsWorld, title: string) {
  const shown = await shownLayer(this);
  await waitFor(() => within(shown).getByRole('article', { name: title }));
});

Then('the drop layer shows {int} tiles', async function (this: RidrsWorld, count: number) {
  const shown = await shownLayer(this);
  await waitFor(() => assert.equal(within(shown).queryAllByRole('article').length, count));
});

Then('the drop layer says {string}', async function (this: RidrsWorld, text: string) {
  const shown = await shownLayer(this);
  await waitFor(() => assert.equal(within(shown).getByRole('status').textContent?.trim(), text));
});

Then(
  'the drop layer marks {string} as {string}',
  async function (this: RidrsWorld, title: string, mark: string) {
    const shown = await shownLayer(this);
    await waitFor(() => {
      const tile = within(shown).getByRole('article', { name: title });
      assert.ok(tile.textContent?.includes(mark), `"${title}" reads "${tile.textContent}"`);
    });
  },
);

Then(
  'the tile {string} reads {string}',
  async function (this: RidrsWorld, title: string, text: string) {
    const shown = await shownLayer(this);
    await waitFor(() => {
      const tile = within(shown).getByRole('article', { name: title });
      assert.ok(tile.textContent?.includes(text), `"${title}" reads "${tile.textContent}"`);
    });
  },
);

Then('the drop layer is not shown', async function (this: RidrsWorld) {
  // Not the element into the message: inspecting a DOM node costs gigabytes.
  const hidden = () =>
    assert.ok(layer(this) === null, `The drop layer is shown: ${layer(this)?.textContent}`);
  await waitFor(hidden);
  // And it stays away once the UI caught up with the state.
  await this.settle();
  await new Promise((resolve) => setTimeout(resolve, 150));
  hidden();
});

Given('storing the dropped file waits', function (this: RidrsWorld) {
  drop(this).holding.hold();
});

When('storing the dropped file goes on', function (this: RidrsWorld) {
  drop(this).holding.goOn();
});

Then(
  'the route offer {string} is titled {string}',
  async function (this: RidrsWorld, key: string, title: string) {
    await this.waitForIo(
      () =>
        (this.ensureHost().getState('route.offer').get(key) as { title?: string } | undefined)
          ?.title === title,
      `"${key}" to be titled ${title}`,
    );
  },
);

Then(
  'the route offer {string} reads {string}',
  async function (this: RidrsWorld, key: string, distance: string) {
    await this.waitForIo(() => {
      const offer = this.ensureHost().getState('route.offer').get(key) as
        | { distance?: number }
        | undefined;
      return (
        offer?.distance !== undefined && `${(offer.distance / 1000).toFixed(1)} km` === distance
      );
    }, `"${key}" to read ${distance}`);
  },
);

/** What the layer tells the pointer while the files hover over it: `copy` (a plus), `move` or `none`. */
async function pointerOver(world: RidrsWorld, move = false): Promise<string> {
  const target = await shownLayer(world);
  const transfer = { types: ['Files'], dropEffect: 'none' };
  target.dispatchEvent(dragEvent('dragover', transfer, move));
  return transfer.dropEffect;
}

Then('the pointer shows that letting go adds them', async function (this: RidrsWorld) {
  await waitFor(async () => assert.equal(await pointerOver(this), 'copy'));
});

Then('the pointer shows that letting go moves them', async function (this: RidrsWorld) {
  await waitFor(async () => assert.equal(await pointerOver(this, true), 'move'));
});

Then('the pointer shows that letting go adds nothing', async function (this: RidrsWorld) {
  await waitFor(async () => assert.equal(await pointerOver(this), 'none'));
});
