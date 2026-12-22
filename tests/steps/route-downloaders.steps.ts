// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';
import type {
  RouteDownload,
  RouteDownloader,
  RouteDownloadOption,
  RouteOffer,
} from '@ridrs/contracts';
import { waitFor, within } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';
import { splitCsv } from './devices-and-metrics.steps.ts';

type Availability = RouteOffer['availability'];

/** What a test downloader was asked for: the route and the quality, or to stream it, in order. */
const asked = new WeakMap<RidrsWorld, { id: string; option?: string; stream?: true }[]>();
/** How the test downloader reads its qualities: held until released, or failing first. */
const readings = new WeakMap<
  RidrsWorld,
  { failures: string[]; held?: Promise<void>; release?: () => void }
>();
const readingOf = (world: RidrsWorld) => {
  let reading = readings.get(world);
  if (!reading) {
    reading = { failures: [] };
    readings.set(world, reading);
  }
  return reading;
};

Given('the test downloader takes its time to read the qualities', function (this: RidrsWorld) {
  const reading = readingOf(this);
  reading.held = new Promise<void>((release) => {
    reading.release = release;
  });
});

When('the test downloader has read the qualities', async function (this: RidrsWorld) {
  readingOf(this).release?.();
  await this.settle();
});

Given(
  'the test downloader cannot read the qualities once: {string}',
  function (this: RidrsWorld, reason: string) {
    readingOf(this).failures.push(reason);
  },
);

const saveable = new WeakSet<RidrsWorld>();
When('the test downloader can keep its stream offline', function (this: RidrsWorld) {
  saveable.add(this);
});

const reconnect = new WeakMap<RidrsWorld, (id: string) => void>();
/** The routes a source handed the test downloader last. */
const handed = new WeakMap<RidrsWorld, readonly RouteDownload[]>();

/**
 * A downloader of the downloads of `kind` that offers `qualities` (`1080p (recommended)` marks the
 * recommended one) and starts every download without ever finishing it.
 */
function testDownloader(
  world: RidrsWorld,
  qualities: readonly string[],
  kind: string,
  /** Streams every route at once, and fails every download (ADR 0178). */
  streams = false,
): RouteDownloader {
  const options: RouteDownloadOption[] = qualities.map((quality) => {
    const label = quality.replace(/\s*\(recommended\)$/, '');
    // `2160p60 HDR`: a resolution, a frame rate and HDR the dialog shows.
    const facts = /^(\d+)p(\d+)( HDR)?$/.exec(label);
    return {
      id: label,
      label,
      ...(facts
        ? { height: Number(facts[1]), fps: Number(facts[2]), hdr: facts[3] !== undefined }
        : {}),
      ...(label === quality ? {} : { recommended: true }),
    };
  });
  const calls: { id: string; option?: string; stream?: true }[] = [];
  asked.set(world, calls);
  return {
    kinds: [kind],
    open(changed) {
      let routes: readonly RouteDownload[] = [];
      const states = new Map<string, Availability>();
      const saving = new Set<string>();
      reconnect.set(world, (id) => {
        states.set(id, { state: 'importing' });
        changed(id);
        states.set(id, { state: 'failed', reason: 'Connection lost', size: 10 });
        changed(id);
      });
      return {
        async setRoutes(next) {
          routes = next;
          handed.set(world, next);
        },
        availability: (id) =>
          states.get(id) ?? {
            state: 'fetchable',
            size: routes.find((route) => route.id === id)?.size ?? 1,
          },
        pictures: () => ({}),
        refusal: () => undefined,
        async options() {
          const reading = readings.get(world);
          const failure = reading?.failures.shift();
          if (failure) throw new Error(failure);
          if (reading?.held) await reading.held;
          return options;
        },
        ...(streams
          ? {
              streams: () => true,
              streamStatus: (id: string) => {
                const state = states.get(id);
                return state?.state === 'ready' && state.streamed
                  ? {
                      height: 720,
                      status: 'slow' as const,
                      ...(saving.has(id) ? { saving: 0.5 } : {}),
                    }
                  : undefined;
              },
            }
          : {}),
        async fetch(id, option, stream) {
          calls.push({
            id,
            ...(option ? { option } : {}),
            ...(stream ? { stream: true as const } : {}),
          });
          if (streams && !stream && saveable.has(world)) {
            saving.add(id);
            changed(id);
            await new Promise((resolve) => setImmediate(resolve));
            saving.delete(id);
            states.set(id, { state: 'ready', removable: true, files: {} });
            changed(id);
            return;
          }
          if (streams) {
            if (stream && readings.get(world)?.held) await readings.get(world)?.held;
            const size = routes.find((route) => route.id === id)?.size ?? 1;
            states.set(
              id,
              stream
                ? { state: 'ready', files: {}, removable: true, streamed: true }
                : { state: 'failed', reason: 'The server is busy', size },
            );
            changed(id);
            return;
          }
          states.set(id, {
            state: 'fetching',
            received: 0,
            size: routes.find((route) => route.id === id)?.size ?? 1,
          });
          changed(id);
        },
        cancel: () => undefined,
        remove: async () => undefined,
      };
    },
  };
}

for (const [kinds, kind] of [
  ['ride packages', 'ride-package'],
  ['YouTube videos', 'youtube'],
] as const) {
  Given(
    `a test downloader offers the qualities {string} for ${kinds}`,
    async function (this: RidrsWorld, qualities: string) {
      this.getBehavior('test-downloader').providedImplementations.set(
        'route.downloader',
        testDownloader(this, splitCsv(qualities), kind),
      );
      await this.writeProbePluginFolder({
        folder: 'test-downloader',
        id: 'test-downloader',
        types: ['test'],
        provides: ['route.downloader'],
      });
    },
  );
}

Given(
  'a test downloader streams ride packages but cannot download them',
  async function (this: RidrsWorld) {
    this.getBehavior('test-downloader').providedImplementations.set(
      'route.downloader',
      testDownloader(this, [], 'ride-package', true),
    );
    await this.writeProbePluginFolder({
      folder: 'test-downloader',
      id: 'test-downloader',
      types: ['test'],
      provides: ['route.downloader'],
    });
  },
);

Then(
  'the test downloader was asked to stream the route {string}',
  async function (this: RidrsWorld, id: string) {
    await this.waitForIo(
      () => (asked.get(this) ?? []).some((call) => call.id === id && call.stream),
      `the test downloader to be asked to stream "${id}"`,
    );
  },
);

const offerOf = (world: RidrsWorld, key: string) =>
  world.ensureHost().getState('route.offer').get(key) as RouteOffer | undefined;

Then('the route offer {string} can be streamed', async function (this: RidrsWorld, key: string) {
  await this.waitForIo(() => offerOf(this, key)?.streamable === true, `"${key}" to be streamable`);
});

Then('the route offer {string} cannot be streamed', async function (this: RidrsWorld, key: string) {
  await this.waitForIo(() => offerOf(this, key) !== undefined, `"${key}" to be offered`);
  assert.equal(offerOf(this, key)?.streamable, undefined);
});

Then(
  'eventually the route offer {string} is streamed',
  async function (this: RidrsWorld, key: string) {
    await this.waitForIo(() => {
      const availability = offerOf(this, key)?.availability;
      return availability?.state === 'ready' && availability.streamed === true;
    }, `"${key}" to be streamed`);
  },
);

Then(
  'the test downloader was handed the route {string} with the details {string}',
  async function (this: RidrsWorld, id: string, json: string) {
    await this.waitForIo(
      () => (handed.get(this) ?? []).some((route) => route.id === id),
      `the test downloader to be handed "${id}"`,
    );
    const route = handed.get(this)?.find((each) => each.id === id);
    assert.deepEqual(route?.details, JSON.parse(json));
  },
);

Then(
  'the test downloader was asked for the route {string} in {string}',
  async function (this: RidrsWorld, id: string, option: string) {
    await this.waitForIo(
      () => (asked.get(this) ?? []).some((call) => call.id === id && call.option === option),
      `the test downloader to be asked for "${id}" in "${option}"`,
    );
    assert.deepEqual(asked.get(this), [{ id, option }]);
  },
);

Then('the test downloader was asked for no route', async function (this: RidrsWorld) {
  await this.settle();
  assert.deepEqual(asked.get(this), []);
});

function ui(world: RidrsWorld): HTMLElement {
  const view = world.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  return view.root;
}

/** The names of the qualities a choice offers, in order. */
function qualitiesIn(container: HTMLElement): string[] {
  const group = within(container).getByRole('group', { name: (name) => /qualit/i.test(name) });
  return within(group)
    .getAllByRole('button')
    .map((button) => button.textContent?.trim() ?? '');
}

Then(
  'the route details offer the qualities {string}',
  async function (this: RidrsWorld, list: string) {
    await waitFor(() => {
      const details = within(ui(this)).getByRole('region', {
        name: (name) => name.endsWith(' details'),
      });
      assert.deepEqual(qualitiesIn(details), splitCsv(list));
    });
  },
);

Then('the briefing offers the qualities {string}', async function (this: RidrsWorld, list: string) {
  await waitFor(() =>
    assert.deepEqual(qualitiesIn(within(ui(this)).getByTestId('briefing')), splitCsv(list)),
  );
});

Then(
  'the route offer {string} is downloading {int} bytes',
  async function (this: RidrsWorld, key: string, size: number) {
    await this.waitForIo(() => {
      const availability = (
        this.ensureHost().getState('route.offer').get(key) as RouteOffer | undefined
      )?.availability;
      return availability?.state === 'fetching' && availability.size === size;
    }, `"${key}" to be downloading ${size} bytes`);
  },
);

Then('the quality dialog reads {string}', async function (this: RidrsWorld, text: string) {
  const view = this.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  await waitFor(() => {
    const dialog = within(view.root).getByRole('dialog', { name: (name) => /quality/i.test(name) });
    assert.ok(dialog.textContent?.includes(text), dialog.textContent ?? '');
  });
});

When('a saved stream of {string} cannot reconnect', function (this: RidrsWorld, id: string) {
  reconnect.get(this)?.(id);
});

Then('there is no download job for the stream {string}', function (this: RidrsWorld, id: string) {
  assert.equal(this.ensureHost().getState('job.entry').has(`route-download-jobs:${id}`), false);
});

Then(
  'the test downloader was asked to save {string} offline',
  async function (this: RidrsWorld, id: string) {
    await this.waitForIo(
      () => asked.get(this)?.some((call) => call.id === id && !call.stream) === true,
      id,
    );
  },
);

Then(
  'the route {string} first uses {string} at second {int}',
  async function (this: RidrsWorld, id: string, key: string, time: number) {
    await this.waitForIo(() => offerOf(this, id)?.videos?.starts?.[key] === time, key);
  },
);

Then('the test downloader received only one stream request', function (this: RidrsWorld) {
  assert.equal(asked.get(this)?.filter((call) => call.stream).length, 1);
});

Then('the test downloader received no stream request', function (this: RidrsWorld) {
  assert.equal((asked.get(this) ?? []).filter((call) => call.stream).length, 0);
});
