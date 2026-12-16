// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Given, Then } from '@cucumber/cucumber';
import {
  physicsStateBatchEvent,
  type RouteOffer,
  type WorldPosition,
  worldPositionEvent,
} from '@ridrs/contracts';
import { waitFor, within } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';

/*
 * The route world (plans/routen-mit-videos.md, phase 2): a ride along a route's GPX, drawn as a
 * road in 3D. Without WebGL the scenarios read what it would draw from its element's attributes.
 */

Given(
  '{string} reported the odometer at {float} m in an earlier ride',
  async function (this: RidrsWorld, probeId: string, distance: number) {
    const ctx = this.ensureHost().getPluginContext(probeId);
    assert.ok(ctx, `Expected plugin "${probeId}" to be running`);
    ctx.inputs.accept(physicsStateBatchEvent, {
      sessionId: 'an-earlier-ride',
      samples: [
        { step: 1, at: ctx.clock.now() - 1000, speed: 0, distance, acceleration: 0, gradient: 0 },
      ],
    });
    await this.settle();
  },
);

Given(
  'a probe plugin {string} that reads the spatial series {string} as well',
  async function (this: RidrsWorld, probeId: string, series: string) {
    this.getBehavior(probeId).spatialReads.push(series);
    await this.writeTemporalProbe(probeId);
  },
);

Then(
  'eventually the route world shows the road of {string}, {int} m long, at {float} m',
  async function (this: RidrsWorld, title: string, length: number, distance: number) {
    const root = this.uiViews[0]?.root;
    assert.ok(root, 'Expected the app to be shown');
    await waitFor(
      () => {
        // The world's element while it loads is another one than once it rides.
        const view = within(root).getByTestId('route-world');
        const shown = {
          title: view.getAttribute('data-route-title'),
          length: Math.round(Number(view.getAttribute('data-route-length'))),
          distance: Number(view.getAttribute('data-distance')),
          status: view.getAttribute('data-status') ?? 'ready',
          showing: view.getAttribute('data-showing'),
          says: view.textContent,
        };
        assert.equal(shown.title, title, JSON.stringify(shown));
        assert.ok(Math.abs(shown.length - length) <= 5, JSON.stringify(shown));
        // Set by the world once it rides, not by its first render.
        assert.ok(view.hasAttribute('data-distance'), JSON.stringify(shown));
        assert.ok(Math.abs(shown.distance - distance) < 0.5, JSON.stringify(shown));
        // The road, not a video at this place (phase 3).
        assert.equal(shown.showing, 'road', JSON.stringify(shown));
      },
      { timeout: 5000 },
    );
  },
);

Then(
  'eventually {string} accepted the position at {float} m on {float}° N, {float}° E, {float} m above sea level',
  async function (
    this: RidrsWorld,
    pluginId: string,
    distance: number,
    latitude: number,
    longitude: number,
    altitude: number,
  ) {
    await waitFor(
      () => {
        const latest = this.hostObserved
          .filter((e) => e.type === worldPositionEvent.id && e.source === pluginId)
          .at(-1)?.payload as WorldPosition | undefined;
        assert.ok(latest, `"${pluginId}" accepted no "world.position"`);
        // 1e-6° is about 0.1 m; a GPX's elevations come rounded to 0.1 m.
        assert.ok(
          Math.abs(latest.distance - distance) < 0.01 &&
            Math.abs(latest.latitude - latitude) < 1e-6 &&
            Math.abs(latest.longitude - longitude) < 1e-6 &&
            Math.abs((latest.altitude ?? Number.NaN) - altitude) <= 0.1,
          JSON.stringify(latest),
        );
      },
      { timeout: 5000 },
    );
  },
);

/*
 * The videos along a route (plans/routen-mit-videos.md, phase 3): which video the route world
 * shows at which second, what it says ahead of one, and what the briefing counts.
 */

const routeWorld = (world: RidrsWorld) => {
  const root = world.uiViews[0]?.root;
  assert.ok(root, 'Expected the app to be shown');
  return within(root).getByTestId('route-world');
};

Then(
  'eventually the route world shows the video {string} at {int} s',
  async function (this: RidrsWorld, video: string, second: number) {
    await waitFor(
      () => {
        const view = routeWorld(this);
        const shown = {
          showing: view.getAttribute('data-showing'),
          video: view.getAttribute('data-video'),
          time: Number(view.getAttribute('data-video-time')),
        };
        assert.equal(shown.showing, 'video', JSON.stringify(shown));
        assert.equal(shown.video, video, JSON.stringify(shown));
        // The mapping is smoothed: a second either way.
        assert.ok(Math.abs(shown.time - second) <= 1, JSON.stringify(shown));
      },
      { timeout: 5000 },
    );
  },
);

Then('the route world reads {string}', async function (this: RidrsWorld, text: string) {
  await waitFor(
    () =>
      assert.ok(routeWorld(this).textContent?.includes(text), routeWorld(this).textContent ?? ''),
    {
      timeout: 5000,
    },
  );
});

Then('the route world does not read {string}', function (this: RidrsWorld, text: string) {
  const says = routeWorld(this).textContent ?? '';
  assert.ok(!says.includes(text), says);
});

Then("the briefing's route reads {string}", async function (this: RidrsWorld, text: string) {
  const root = this.uiViews[0]?.root;
  assert.ok(root, 'Expected the app to be shown');
  await waitFor(
    () => {
      const route = within(root).queryByTestId('briefing-route');
      const says =
        route?.textContent ??
        `no route in the briefing: ${within(root).queryByTestId('briefing')?.textContent}`;
      assert.ok(says.includes(text), says);
    },
    { timeout: 5000 },
  );
});

Then(
  'eventually the route offer {string} is on the device',
  async function (this: RidrsWorld, key: string) {
    // The device writes real files. Counting event-loop turns can expire before I/O completes.
    await waitFor(() => {
      const offer = this.ensureHost().getState('route.offer').get(key) as RouteOffer | undefined;
      assert.equal(offer?.availability.state, 'ready', `Expected "${key}" on the device`);
    });
  },
);

Then('there is a finished download job {string}', async function (this: RidrsWorld, name: string) {
  await this.waitForIo(
    () =>
      [...this.ensureHost().getState('job.entry').values()].some((job) => {
        const entry = job as { kind?: string; name?: string; status?: string };
        return entry.kind === 'download' && entry.name === name && entry.status === 'done';
      }),
    `a finished download job "${name}"`,
  );
});
