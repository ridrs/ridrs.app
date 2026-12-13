// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { Given, Then, When } from '@cucumber/cucumber';
import {
  activityTeleportRequestedEvent,
  activityWorldRequestedEvent,
  type PhysicsState,
  physicsStateEvent,
  worldPositionEvent,
} from '@ridrs/contracts';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';

const FIXTURES = resolve(import.meta.dirname, '../fixtures/plugins/route-box');

function ui(world: RidrsWorld): HTMLElement {
  const view = world.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  return view.root;
}

async function box(world: RidrsWorld): Promise<HTMLElement> {
  return within(ui(world)).findByTestId('route-box');
}

function testDevice(world: RidrsWorld) {
  const ctx = world.ensureHost().getPluginContext('test-device');
  assert.ok(ctx, 'Expected the test device');
  return ctx;
}

Given('the route box fixture route is installed', function (this: RidrsWorld) {
  this.extraPluginDirs.push(FIXTURES);
});

When(
  'the world reports the rider at {float}, {float} after {int} m',
  async function (this: RidrsWorld, latitude: number, longitude: number, distance: number) {
    testDevice(this).inputs.accept(worldPositionEvent, { distance, latitude, longitude });
    await this.settle();
  },
);

When(
  'the physics reports a road gradient of {float} % after {int} m',
  async function (this: RidrsWorld, percent: number, distance: number) {
    const state: PhysicsState = {
      sessionId: 'session-1',
      step: 1000,
      at: 10_000,
      speed: 6,
      distance,
      acceleration: 0,
      mass: 85,
      riderPower: { status: 'unavailable', at: 0, reason: 'no-source' },
      wheelPower: 0,
      driveForce: 0,
      resistance: { total: 0, contributions: [] },
      road: { gradient: percent / 100, surface: 'asphalt', origin: 'default' },
    };
    // A stand-in for the physics: no physics plugin runs in these scenarios.
    testDevice(this).inputs.accept(physicsStateEvent, state);
    await this.settle();
  },
);

When(
  'the rider clicks the route profile at {int} % of its width',
  async function (this: RidrsWorld, percent: number) {
    const profile = await within(await box(this)).findByTestId('route-profile');
    // happy-dom has no layout: the profile gets the box's width, 344 px, at the window's left.
    const width = 344;
    profile.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: width,
        bottom: 94,
        width,
        height: 94,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    fireEvent.click(profile, { button: 0, clientX: (width * percent) / 100, clientY: 40 });
    await this.settle();
  },
);

Then(
  'the route box asked to teleport the ride to {int} m',
  async function (this: RidrsWorld, distance: number) {
    await waitFor(() => {
      const asked = this.hostObserved.filter((e) => e.type === activityTeleportRequestedEvent.id);
      assert.equal(asked.length, 1, 'Expected one teleport request');
      const payload = asked[0]?.payload as { distance: number };
      assert.equal(Math.round(payload.distance), distance);
    });
  },
);

// happy-dom has no layout: the place is asserted on the declared position.
Then('the route box sits at the top right', async function (this: RidrsWorld) {
  const element = await box(this);
  assert.equal(element.style.position, 'absolute');
  // At the HUD's top inset: below the window's title bar, at the top edge in fullscreen.
  assert.equal(element.style.top, 'var(--ridrs-hud-inset-top)');
  assert.equal(element.style.right, '16px');
});

Then(
  'the route box shows, in this order, {string}',
  async function (this: RidrsWorld, csv: string) {
    const element = await box(this);
    const expected = csv.split(',').map((part) => `route-${part.trim()}`);
    await waitFor(() =>
      assert.deepEqual(
        [...element.children].map((child) => child.getAttribute('data-testid')),
        expected,
      ),
    );
  },
);

// happy-dom has no layout: the overlap is asserted on the declared heights and the margin.
Then('the route map continues behind the route profile', async function (this: RidrsWorld) {
  const element = await box(this);
  await waitFor(() => {
    const map = within(element).getByTestId('route-map');
    const profile = within(element).getByTestId('route-profile');
    const height = Number.parseFloat(profile.style.height);
    assert.ok(height > 0, 'Expected the profile to declare its height');
    assert.equal(
      map.dataset.under,
      String(height),
      'Expected the map to reach under the whole profile',
    );
    assert.equal(
      profile.style.marginTop,
      `-${height}px`,
      'Expected the profile to lie over the map',
    );
  });
});

Then('the route profile has no dividing line to the map', async function (this: RidrsWorld) {
  const profile = await within(await box(this)).findByTestId('route-profile');
  assert.equal(
    profile.style.borderTop,
    '',
    `Expected no line above the profile, got "${profile.style.borderTop}"`,
  );
});

Then('the route box is not shown', async function (this: RidrsWorld) {
  await this.settle();
  await waitFor(() =>
    assert.ok(within(ui(this)).queryByTestId('route-box') === null, 'Expected no route box'),
  );
});

Then(
  'the route map shows the single-line title {string} at its top',
  async function (this: RidrsWorld, expected: string) {
    const map = await within(await box(this)).findByTestId('route-map');
    await waitFor(() => {
      const title = within(map).getByTestId('route-title');
      assert.equal(title.textContent, expected);
      assert.equal(title.style.whiteSpace, 'nowrap');
      assert.equal(title.style.textOverflow, 'ellipsis');
    });
  },
);

Then('the route map shows the title without a label', async function (this: RidrsWorld) {
  const map = await within(await box(this)).findByTestId('route-map');
  await waitFor(() => {
    const title = within(map).getByTestId('route-title');
    assert.equal(within(map).queryByTestId('label'), null);
    assert.equal(title.parentElement?.children.length, 1);
  });
});

Then(
  'the route profile shows the remaining distance {string} larger than the total distance',
  async function (this: RidrsWorld, expected: string) {
    const profile = await within(await box(this)).findByTestId('route-profile');
    await waitFor(() => {
      const [remaining, total] = [
        ...within(profile).getByTestId('route-distance').children,
      ] as HTMLElement[];
      assert.ok(remaining && total, 'Expected the remaining and the total distance');
      assert.equal(remaining.textContent, expected);
      assert.ok(
        Number.parseFloat(remaining.style.fontSize) > Number.parseFloat(total.style.fontSize),
        `Expected the remaining distance larger than the total, got ${remaining.style.fontSize} and ${total.style.fontSize}`,
      );
    });
  },
);

Then(
  'the route profile shows the distance {string}',
  async function (this: RidrsWorld, expected: string) {
    const profile = await within(await box(this)).findByTestId('route-profile');
    await waitFor(() => {
      const dist = within(profile).getByTestId('route-distance');
      assert.equal(dist.textContent, expected);
    });
  },
);

Then(
  'the route profile places its distance at the {string}',
  async function (this: RidrsWorld, corner: string) {
    const profile = await within(await box(this)).findByTestId('route-profile');
    await waitFor(() => {
      const dist = within(profile).getByTestId('route-distance');
      assert.equal(dist.dataset.corner, corner);
    });
  },
);

function ys(points: string | null): number[] {
  return (points ?? '')
    .trim()
    .split(/\s+/)
    .map((pair) => Number(pair.split(',')[1]));
}

async function profileDrawing(world: RidrsWorld) {
  const profile = await within(await box(world)).findByTestId('route-profile');
  const line = within(profile).getByTestId('route-profile-line');
  return { profile, lowest: Math.max(...ys(line.getAttribute('points'))) };
}

Then(
  'the route profile keeps its elevation line at least {int} px above its foot',
  async function (this: RidrsWorld, strip: number) {
    const { profile, lowest } = await profileDrawing(this);
    const foot = Number.parseFloat(profile.style.height);
    assert.ok(
      foot - lowest >= strip,
      `Expected at least ${strip} px below the elevation line, got ${foot - lowest} (foot ${foot}, line down to ${lowest})`,
    );
  },
);

Then(
  "the route profile's ground reaches at least {int} px below the lowest point of its elevation line",
  async function (this: RidrsWorld, below: number) {
    const { profile, lowest } = await profileDrawing(this);
    const ground = Math.max(
      ...[...profile.querySelectorAll('polygon')].flatMap((p) => ys(p.getAttribute('points'))),
    );
    assert.ok(
      ground - lowest >= below,
      `Expected the ground ${below} px below the elevation line, got ${ground - lowest} (ground ${ground}, line ${lowest})`,
    );
  },
);

async function riderLine(world: RidrsWorld) {
  const profile = await within(await box(world)).findByTestId('route-profile');
  return waitFor(() => {
    const line = within(profile).getByTestId('route-profile-rider-line');
    const dot = within(profile).getByTestId('route-profile-rider');
    const drawing = profile.querySelector('svg');
    assert.ok(drawing, 'Expected the elevation drawing');
    return { line, dot, drawing };
  });
}

Then(
  "the route profile's rider line ends at the elevation line",
  async function (this: RidrsWorld) {
    const { line, dot } = await riderLine(this);
    const top = Math.min(Number(line.getAttribute('y1')), Number(line.getAttribute('y2')));
    assert.ok(
      Math.abs(top - Number(dot.getAttribute('cy'))) < 0.01,
      `Expected the line to end at the elevation line (${dot.getAttribute('cy')}), got ${top}`,
    );
  },
);

Then(
  "the route profile's rider line starts at the foot of the elevation drawing",
  async function (this: RidrsWorld) {
    const { line, drawing } = await riderLine(this);
    const foot = Math.max(Number(line.getAttribute('y1')), Number(line.getAttribute('y2')));
    assert.equal(foot, Number(drawing.getAttribute('height')));
  },
);
Then(
  'the route map draws a track of {int} points',
  async function (this: RidrsWorld, count: number) {
    const element = await box(this);
    await waitFor(() => {
      const track = element.querySelector('[data-testid="route-track"]');
      assert.ok(track, 'No track on the map');
      assert.equal(track.getAttribute('points')?.trim().split(/\s+/).length, count);
    });
  },
);

Then('the route map is the track alone', async function (this: RidrsWorld) {
  const map = await within(await box(this)).findByTestId('route-map');
  assert.equal(map.getAttribute('data-map'), 'track');
});

Then('the route map is tilted', async function (this: RidrsWorld) {
  const map = await within(await box(this)).findByTestId('route-map');
  const tilted = map.querySelector<HTMLElement>('[data-tilt]');
  assert.ok(tilted, 'No tilted plane in the map');
  assert.match(tilted.style.transform, /perspective\(\d+px\) rotateX\(\d+deg\)/);
});

Then('the route map marks the rider', async function (this: RidrsWorld) {
  const element = await box(this);
  await waitFor(() =>
    assert.ok(element.querySelector('[data-testid="route-rider"]'), 'No rider on the map'),
  );
});

Then(
  'the route map shows {int} points of the track as ridden',
  async function (this: RidrsWorld, count: number) {
    const element = await box(this);
    await waitFor(() => {
      const ridden = element.querySelector('[data-testid="route-ridden"]');
      assert.ok(ridden, 'No ridden part on the map');
      assert.equal(ridden.getAttribute('points')?.trim().split(/\s+/).length, count);
    });
  },
);

Then(
  'the route profile marks the rider at {int} % of the route',
  async function (this: RidrsWorld, percent: number) {
    const profile = await within(await box(this)).findByTestId('route-profile');
    await waitFor(() => assert.equal(profile.getAttribute('data-at'), String(percent / 100)));
  },
);
Then(
  'the route profile marks the rider at about {int} % of the route',
  async function (this: RidrsWorld, percent: number) {
    const profile = await within(await box(this)).findByTestId('route-profile');
    await waitFor(() =>
      assert.equal(Math.round(Number(profile.getAttribute('data-at')) * 100), percent),
    );
  },
);

const METRES_PER_DEGREE = (Math.PI / 180) * 6_371_000;

const FIXTURE_TRACKS: Readonly<Record<string, readonly (readonly [number, number])[]>> = {
  Hill: [
    [46.0, 7.0],
    [46.002, 7.0],
    [46.004, 7.0],
    [46.006, 7.0],
    [46.008, 7.003],
  ],
  Cut: [
    [46.0, 7.0],
    [46.002, 7.0],
    [46.004, 7.0],
    [46.02, 7.0],
    [46.022, 7.0],
    [46.024, 7.0],
  ],
  'Valley Branch': [
    [46.004, 7.0],
    [46.004, 6.996],
    [46.004, 6.992],
  ],
};

function projectBigMap(
  points: readonly (readonly [number, number])[],
  width: number,
  height: number,
  pad: number,
  latitude: number,
  longitude: number,
): { x: number; y: number } {
  const [originLat, originLon] = points[0] ?? [0, 0];
  const east = Math.cos((originLat * Math.PI) / 180) * METRES_PER_DEGREE;
  const toMetres = (lat: number, lon: number) => ({
    x: (lon - originLon) * east,
    y: (lat - originLat) * METRES_PER_DEGREE,
  });
  const projected = points.map(([lat, lon]) => toMetres(lat, lon));
  const xs = projected.map((p) => p.x);
  const ys = projected.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const scale = Math.min(
    (width - 2 * pad) / Math.max(maxX - minX, 1),
    (height - 2 * pad) / Math.max(maxY - minY, 1),
  );
  const offsetX = (width - (maxX - minX) * scale) / 2;
  const offsetY = (height - (maxY - minY) * scale) / 2;
  const { x, y } = toMetres(latitude, longitude);
  return { x: offsetX + (x - minX) * scale, y: height - (offsetY + (y - minY) * scale) };
}

async function bigMap(world: RidrsWorld): Promise<HTMLElement> {
  return within(ui(world)).findByTestId('route-big-map');
}

When('the rider clicks the mini route map', async function (this: RidrsWorld) {
  const map = await within(await box(this)).findByTestId('route-map');
  fireEvent.click(map, { button: 0 });
  await this.settle();
});

When("the rider clicks the big map's close button", async function (this: RidrsWorld) {
  const close = await within(await bigMap(this)).findByTestId('route-map-close');
  fireEvent.click(close, { button: 0 });
  await this.settle();
});

When(
  'the rider clicks the big map at {float}, {float}',
  async function (this: RidrsWorld, latitude: number, longitude: number) {
    const panel = await bigMap(this);
    const canvas = await within(panel).findByTestId('route-big-map-canvas');
    // Wait until the track and the other video tracks have loaded into the SVG.
    await waitFor(() => {
      assert.ok(canvas.querySelector('[data-testid="route-track"]'));
      assert.ok(canvas.querySelector('[data-testid="route-other-video"]'));
    });
    const title = within(panel).getByTestId('route-title').textContent ?? '';
    const basis = FIXTURE_TRACKS[title];
    assert.ok(basis, `Unknown fixture track "${title}"`);
    const width = 800;
    const height = 500;
    const pad = 36;
    canvas.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: width,
        bottom: height,
        width,
        height,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    const { x, y } = projectBigMap(basis, width, height, pad, latitude, longitude);
    fireEvent.click(canvas, { button: 0, clientX: x, clientY: y });
    await this.settle();
  },
);

Then('the big route map is shown', async function (this: RidrsWorld) {
  const panel = await bigMap(this);
  assert.ok(panel, 'Expected the big route map');
});

Then('the big route map is not shown', async function (this: RidrsWorld) {
  await this.settle();
  await waitFor(() =>
    assert.ok(
      within(ui(this)).queryByTestId('route-big-map') === null,
      'Expected no big route map',
    ),
  );
});

Then('the big route map is not tilted', async function (this: RidrsWorld) {
  const panel = await bigMap(this);
  await waitFor(() => assert.ok(panel.querySelector('[data-testid="route-track"]')));
  assert.ok(panel.querySelector('[data-tilt]') === null, 'Expected no tilted plane in the big map');
});

Then(
  'the big route map shows the title {string}',
  async function (this: RidrsWorld, expected: string) {
    const panel = await bigMap(this);
    await waitFor(() =>
      assert.equal(within(panel).getByTestId('route-title').textContent, expected),
    );
  },
);

Then('the big route map marks the rider', async function (this: RidrsWorld) {
  const panel = await bigMap(this);
  await waitFor(() =>
    assert.ok(panel.querySelector('[data-testid="route-rider"]'), 'No rider on the big map'),
  );
});

Then(
  'the big route map draws the other video routes {string}',
  async function (this: RidrsWorld, csv: string) {
    const expected = csv
      .split(',')
      .map((s) => s.trim())
      .sort();
    const panel = await bigMap(this);
    await waitFor(() => {
      const drawn = [...panel.querySelectorAll('[data-testid="route-other-video"]')]
        .map((el) => el.getAttribute('data-route') ?? '')
        .sort();
      assert.deepEqual(drawn, expected);
    });
  },
);

Then(
  'the big route map asked to switch the ride to the route {string} on {string} at {int} m',
  async function (this: RidrsWorld, route: string, landscape: string, entry: number) {
    await waitFor(() => {
      const asked = this.hostObserved.filter((e) => e.type === activityWorldRequestedEvent.id);
      assert.ok(asked.length >= 1, 'Expected a world change request');
      const last = asked.at(-1)?.payload as {
        world?: { landscape: string; route?: string; entry?: number };
      };
      assert.equal(last.world?.landscape, landscape);
      assert.equal(last.world?.route, route);
      assert.equal(Math.round(last.world?.entry ?? -1), entry);
    });
  },
);

Then(
  'the route map marks the rider {int} m along the first stretch',
  async function (this: RidrsWorld, meters: number) {
    const map = await within(await box(this)).findByTestId('route-map');
    await waitFor(() => {
      const [start, end] = ys(within(map).getByTestId('route-track').getAttribute('points'));
      assert.ok(start && end);
      const y = Number(
        within(map).getByTestId('route-rider').querySelector('circle')?.getAttribute('cy'),
      );
      const expected = start + ((end - start) * meters) / (0.002 * METRES_PER_DEGREE);
      assert.ok(Math.abs(y - expected) < 0.1, `Expected rider at ${expected}, got ${y}`);
      const tail = within(map).getByTestId('route-ridden-tip');
      assert.equal(Number(tail.getAttribute('y2')), y);
    });
  },
);

Then(
  'the highlighted profile reaches the rider at {int} m of {int} m',
  async function (this: RidrsWorld, meters: number, total: number) {
    const profile = await within(await box(this)).findByTestId('route-profile');
    await waitFor(() => {
      const x = Number(within(profile).getByTestId('route-profile-rider').getAttribute('cx'));
      const width = Number(
        within(profile).getByTestId('route-profile-progress').getAttribute('width'),
      );
      assert.equal(x, 344 * (meters / total));
      assert.equal(width, x);
    });
  },
);
