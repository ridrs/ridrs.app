// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { type DataTable, Given, Then, When } from '@cucumber/cucumber';
import {
  activityAthleteEvent,
  activityStateChangedEvent,
  type Workout,
  workoutFinishedEvent,
  workoutHaltChangedEvent,
  workoutIntensityChangedEvent,
  workoutStepChangedEvent,
} from '@ridrs/contracts';
import { mountShell } from '@ridrs/ui-shell';
import { workoutTimeline } from '@ridrs/workout';
import { waitFor, within } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';
import { useRealPlugins } from './devices-and-metrics.steps.ts';

const SESSION = 'ride-1';
const PLAIN = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };

const steady = (id: string, seconds: number, watts: number) =>
  ({
    kind: 'interval',
    id,
    duration: { kind: 'time', seconds },
    effort: { kind: 'target', primary: { unit: 'watts', start: { low: watts, high: watts } } },
  }) as const;

/** The workout with a warm-up of 10 minutes at 150 W before and a cool-down of 10 minutes at 100 W after. */
function framed(workout: Workout): Workout {
  return {
    ...workout,
    steps: [steady('warm-up', 600, 150), ...workout.steps, steady('cool-down', 600, 100)],
  };
}

/** 5 times (4 minutes at 288 W with 95–105 rpm and a cue, 4 minutes at 125 W): the ride's workout, in watts. */
function vo2max(name: string): Workout {
  return {
    format: 'ridrs-workout',
    version: 1,
    id: 'vo2max-5x4',
    name,
    sport: 'virtual-ride',
    source: { kind: 'builtin' },
    steps: [
      {
        kind: 'repeat',
        id: 'sets',
        until: { kind: 'count', reps: 5 },
        steps: [
          {
            kind: 'interval',
            id: 'work',
            name: 'Work',
            intensity: 'interval',
            duration: { kind: 'time', seconds: 240 },
            effort: {
              kind: 'target',
              primary: { unit: 'watts', start: { low: 288, high: 288 } },
              secondary: [{ unit: 'rpm', start: { low: 95, high: 105 } }],
            },
            cues: [{ offsetSeconds: 30, durationSeconds: 15, text: 'Stay seated, spin it out' }],
          },
          {
            kind: 'interval',
            id: 'rest',
            name: 'Rest',
            intensity: 'rest',
            duration: { kind: 'time', seconds: 240 },
            effort: { kind: 'target', primary: { unit: 'watts', start: { low: 125, high: 125 } } },
          },
        ],
      },
    ],
  };
}

/** An outer 2× repeat wrapping a 2 min step, a 4× micro-burst repeat (skipping last rest) and a 2 min rest, then 4 min cool-down. */
function nestedWorkout(name: string): Workout {
  return {
    format: 'ridrs-workout',
    version: 1,
    id: 'nested-ou-bursts',
    name,
    sport: 'virtual-ride',
    source: { kind: 'builtin' },
    steps: [
      {
        kind: 'repeat',
        id: 'main',
        until: { kind: 'count', reps: 2 },
        steps: [
          steady('over', 120, 238),
          {
            kind: 'repeat',
            id: 'bursts',
            until: { kind: 'count', reps: 4 },
            skipLastRest: true,
            steps: [steady('burst-on', 20, 350), steady('burst-off', 10, 125)],
          },
          steady('set-rest', 120, 138),
        ],
      },
      steady('cool-down', 240, 110),
    ],
  };
}

/** What the scenario's ride has seen so far: the clock is the host's, moved by the steps. */
interface Ride {
  readonly start: number;
  readonly workout: Workout;
  pausedAt?: number;
}
const rides = new WeakMap<RidrsWorld, Ride>();

function ride(world: RidrsWorld): Ride {
  const found = rides.get(world);
  assert.ok(found, 'No ride has started');
  return found;
}

function ui(world: RidrsWorld): HTMLElement {
  const view = world.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  return view.root;
}

const hud = (world: RidrsWorld) =>
  ui(world).querySelector<HTMLElement>('[data-testid="widget-workout"]');
const plain = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
const part = (world: RidrsWorld, testId: string) =>
  plain(hud(world)?.querySelector(`[data-testid="${testId}"]`)?.textContent);

async function shown(world: RidrsWorld): Promise<HTMLElement> {
  let found: HTMLElement | null = null;
  await waitFor(() => {
    found = hud(world);
    assert.ok(found, 'The workout HUD is not shown');
  });
  return found as unknown as HTMLElement;
}

async function sees(world: RidrsWorld, testId: string, expected: string): Promise<void> {
  await shown(world);
  await waitFor(() => assert.equal(part(world, testId), expected));
}

Given(
  'the ridrs plugins {string} for the workout HUD',
  async function (this: RidrsWorld, pluginsCsv: string) {
    await useRealPlugins(
      this,
      pluginsCsv.split(',').map((id) => id.trim()),
    );
  },
);

/** The UI over a started host: the World's bridge knows the player's events. */
Given('the workout HUD is shown', async function (this: RidrsWorld) {
  const host = this.ensureHost();
  await host.start();
  await this.settle();
  assert.ok(this.uiBridge);
  const root = document.createElement('div');
  root.style.position = 'relative';
  document.body.appendChild(root);
  const dispose = mountShell(root, this.uiBridge, { logger: PLAIN });
  this.uiViews.push({ root, dispose });
});

function publishStep(world: RidrsWorld, number: number, at: number): void {
  const workout = rides.get(world)?.workout ?? vo2max('x');
  const segment = workoutTimeline(workout).segments[number - 1];
  assert.ok(segment, `The workout has no step ${number}`);
  world.ensureHost().publishEvent('ui-bridge', workoutStepChangedEvent, {
    stepId: segment.stepId,
    index: segment.index,
    startedAt: at,
  });
}

function startRide(world: RidrsWorld, workout: Workout | undefined, ftp: number | undefined) {
  const host = world.ensureHost();
  const start = world.fixedTime;
  rides.set(world, { start, workout: workout ?? vo2max('x') });
  if (ftp !== undefined) {
    host.publishEvent('ui-bridge', activityAthleteEvent, {
      sessionId: SESSION,
      athlete: { provider: 'local', ftp },
    });
  }
  host.publishEvent('ui-bridge', activityStateChangedEvent, {
    state: 'running',
    sessionId: SESSION,
    startedAt: start,
    ...(workout ? { workout: { workout } } : {}),
  });
}

Given(
  'a ride with the workout {string} starts for an athlete with an FTP of {int} W',
  async function (this: RidrsWorld, name: string, ftp: number) {
    startRide(this, vo2max(name), ftp);
    await this.settle();
  },
);

Given(
  'a ride with the workout {string} with a warm-up and a cool-down starts for an athlete with an FTP of {int} W',
  async function (this: RidrsWorld, name: string, ftp: number) {
    startRide(this, framed(vo2max(name)), ftp);
    await this.settle();
  },
);

Given(
  'a ride with the nested workout {string} starts for an athlete with an FTP of {int} W',
  async function (this: RidrsWorld, name: string, ftp: number) {
    startRide(this, nestedWorkout(name), ftp);
    await this.settle();
  },
);

Given(
  'a ride with the workout {string} starts for an athlete without an FTP',
  async function (this: RidrsWorld, name: string) {
    startRide(this, vo2max(name), undefined);
    await this.settle();
  },
);

Given('a ride without a workout starts', async function (this: RidrsWorld) {
  startRide(this, undefined, 250);
  await this.settle();
});

Given(
  'the workout player reported step {int} of the workout in an earlier ride',
  async function (this: RidrsWorld, number: number) {
    publishStep(this, number, this.fixedTime - 3_600_000);
    await this.settle();
  },
);

When(
  'the workout player reports step {int} of the workout',
  async function (this: RidrsWorld, number: number) {
    publishStep(this, number, this.fixedTime);
    await this.settle();
  },
);

/** "halted", "countdown 3", "countdown 5 waiting", "running": the player's halt (ADR 0113). */
When(
  'the workout player reports the workout {string}',
  async function (this: RidrsWorld, text: string) {
    const [state, seconds, waiting] = text.split(' ');
    this.ensureHost().publishEvent('ui-bridge', workoutHaltChangedEvent, {
      state: state as 'running' | 'halted' | 'countdown',
      ...(seconds ? { secondsLeft: Number(seconds) } : {}),
      ...(waiting === 'waiting' ? { waiting: true } : {}),
    });
    await this.settle();
  },
);

When('the workout player reports the workout finished', async function (this: RidrsWorld) {
  this.ensureHost().publishEvent('ui-bridge', workoutFinishedEvent, { at: this.fixedTime });
  await this.settle();
});

/** The ride's clock is the host's: moving it is time going by, and the frames read it. */
When('{int} second(s) go(es) by', async function (this: RidrsWorld, seconds: number) {
  this.fixedTime += seconds * 1000;
  await this.settle();
});

When('the workout ride is paused', async function (this: RidrsWorld) {
  const current = ride(this);
  current.pausedAt = this.fixedTime;
  this.ensureHost().publishEvent('ui-bridge', activityStateChangedEvent, {
    state: 'paused',
    sessionId: SESSION,
    startedAt: current.start,
    pausedAt: this.fixedTime,
    reason: 'rider',
    workout: { workout: current.workout },
  });
  await this.settle();
});

When('the workout ride goes on', async function (this: RidrsWorld) {
  const current = ride(this);
  assert.ok(current.pausedAt !== undefined, 'The ride is not paused');
  this.ensureHost().publishEvent('ui-bridge', activityStateChangedEvent, {
    state: 'running',
    sessionId: SESSION,
    startedAt: current.start,
    resumedAt: this.fixedTime,
    workout: { workout: current.workout },
  });
  current.pausedAt = undefined;
  await this.settle();
});

Then('the workout HUD shows the name {string}', async function (this: RidrsWorld, name: string) {
  await sees(this, 'workout-name', name);
});

Then('the workout HUD shows the step {string}', async function (this: RidrsWorld, at: string) {
  await sees(this, 'workout-position', at);
  assert.ok(hud(this)?.querySelector('[data-testid="workout-position"]')?.closest('footer'));
});

Then(
  'the workout HUD shows the name {string} alone as its header',
  async function (this: RidrsWorld, name: string) {
    const widget = await shown(this);
    await waitFor(() => {
      const header = widget.querySelector<HTMLElement>('header');
      assert.ok(header, 'No header');
      assert.equal(plain(header.textContent), name);
      assert.equal(header.querySelector('[data-testid="workout-name"]')?.textContent, name);
    });
  },
);

Then(
  'the workout HUD shows the active block header {string}',
  async function (this: RidrsWorld, expected: string) {
    await shown(this);
    await waitFor(() => {
      const head = hud(this)?.querySelector<HTMLElement>(
        '[data-entry="repeat"][data-state="active"]',
      );
      assert.ok(head, 'No active repeat block header');
      const parts = [...head.querySelectorAll<HTMLElement>('[data-part]')];
      assert.deepEqual(
        parts.map((element) => element.dataset.part),
        ['time', 'repeat'],
      );
      assert.equal(plain(parts.map((element) => element.textContent).join(' ')), expected);
    });
  },
);

// happy-dom has no layout: the middle is the footer's declared three-column grid.
Then(
  'the workout HUD shows the time left in the workout in the middle of its footer',
  async function (this: RidrsWorld) {
    const widget = await shown(this);
    const footer = widget.querySelector<HTMLElement>('footer');
    assert.ok(footer, 'No footer');
    assert.deepEqual(
      [...footer.children].map((child) => child.getAttribute('data-testid')),
      ['workout-position', 'workout-total-left', 'workout-intensity-value'],
    );
    const css = [...ui(this).querySelectorAll('style')]
      .map((style) => style.textContent ?? '')
      .join('\n');
    assert.match(css, /\.wk-foot \{[^}]*display: grid; grid-template-columns: 1fr auto 1fr;/);
    assert.match(css, /\.wk-int-val \{[^}]*justify-self: end;/);
  },
);

/** The step being ridden: its time left on the left and its target on the right. */
Then(
  'the workout HUD shows the current step {string} on one line',
  async function (this: RidrsWorld, expected: string) {
    await shown(this);
    await waitFor(() => {
      const row = hud(this)?.querySelector<HTMLElement>('[data-testid="workout-step"]');
      assert.ok(row, 'No current step');
      const parts = [...row.querySelectorAll<HTMLElement>('[data-part]')];
      assert.deepEqual(
        parts.map((element) => element.dataset.part),
        ['time', 'target'],
      );
      assert.equal(plain(parts.map((element) => element.textContent).join(' ')), expected);
      assert.equal(row.querySelector('.wk-layer')?.children.length, 2);
    });
  },
);

Then(
  'the workout HUD shows the time left {string}',
  async function (this: RidrsWorld, text: string) {
    await sees(this, 'workout-time-left', text);
  },
);

Then(
  'the workout HUD reads the time left as {string}',
  async function (this: RidrsWorld, text: string) {
    await shown(this);
    await waitFor(() => {
      const bar = hud(this)?.querySelector<HTMLElement>('[role="progressbar"]');
      assert.equal(bar?.getAttribute('aria-valuetext'), text);
    });
  },
);

Then(
  'the workout HUD shows the bar at {int} %',
  async function (this: RidrsWorld, percent: number) {
    await shown(this);
    await waitFor(() => {
      const bar = hud(this)?.querySelector<HTMLElement>('[role="progressbar"]');
      assert.equal(bar?.getAttribute('aria-valuenow'), String(percent));
    });
  },
);

/** The cue lies beside the panel, in the middle of the screen. */
const note = (world: RidrsWorld) =>
  ui(world).querySelector<HTMLElement>('[data-testid="workout-note"]');

Then('the workout HUD shows no note', async function (this: RidrsWorld) {
  await shown(this);
  await waitFor(() => assert.equal(plain(note(this)?.textContent), ''));
});

Then('the workout HUD shows the note {string}', async function (this: RidrsWorld, text: string) {
  await shown(this);
  await waitFor(() => assert.equal(plain(note(this)?.textContent), text));
});

// happy-dom has no layout: the place is the declared one, where the card of a pause lies too.
Then(
  'the note shows in the middle of the screen, outside the workout HUD',
  async function (this: RidrsWorld) {
    const widget = await shown(this);
    const found = note(this);
    assert.ok(found, 'No note');
    assert.equal(widget.contains(found), false);
    assert.match(found.className, /\bwk-cue\b/);
    const css = [...ui(this).querySelectorAll('style')]
      .map((style) => style.textContent ?? '')
      .join('\n');
    assert.match(
      css,
      /\.wk-cue \{[^}]*position: absolute; top: 40%; left: 50%; transform: translateX\(-50%\)/,
    );
  },
);

Then('the workout note has an even frame in the zone colour', async function (this: RidrsWorld) {
  const card = note(this)?.querySelector('.wk-cue-card');
  assert.ok(card);
  const css = [...ui(this).querySelectorAll('style')].map((style) => style.textContent).join('\n');
  const shadow = /\.wk-cue-card\s*\{[^}]*box-shadow:\s*([^;}]*)/.exec(css)?.[1];
  assert.match(shadow ?? '', /^inset 0 0 0 1px .*var\(--lit\)/);
});

Then('the workout HUD counts nothing down', async function (this: RidrsWorld) {
  await shown(this);
  await waitFor(() => assert.equal(part(this, 'workout-countdown'), ''));
});

Then('the workout HUD counts down {string}', async function (this: RidrsWorld, text: string) {
  await sees(this, 'workout-countdown', text);
});

Then('the workout HUD says {string}', async function (this: RidrsWorld, text: string) {
  await sees(this, 'workout-done', text);
});

Then('the workout HUD is not shown', async function (this: RidrsWorld) {
  // The activity screen is up: the ride's HUD is there, the widget is not.
  await within(ui(this)).findByTestId('hud');
  await this.settle();
  assert.equal(hud(this), null);
});

// happy-dom has no layout: the place is asserted on the declared position.
Then(
  "the workout HUD sits at the top left, below the window's own buttons",
  async function (this: RidrsWorld) {
    const widget = await shown(this);
    assert.equal(widget.style.position, 'absolute');
    assert.equal(widget.style.left, '16px');
    // At the HUD's top inset: below the window's title bar, at the top edge in fullscreen.
    assert.equal(widget.style.top, 'var(--ridrs-hud-inset-top)');
    assert.equal(widget.style.right, '');
    assert.equal(widget.style.bottom, '');
  },
);

const entries = (world: RidrsWorld) => [
  ...(hud(world)?.querySelectorAll<HTMLElement>('[data-testid="workout-segments"] [data-entry]') ??
    []),
];

Then('the workout HUD lists the entries', async function (this: RidrsWorld, table: DataTable) {
  await shown(this);
  const read = (row: HTMLElement | null | undefined, selector: string) =>
    plain(row?.querySelector(selector)?.textContent);
  await waitFor(() =>
    assert.deepEqual(
      entries(this).map((entry) => ({
        kind: entry.dataset.entry ?? '',
        state: entry.dataset.state ?? '',
        left: read(entry, '[data-part="length"], [data-part="time"]'),
        right: read(entry, '[data-part="target"], [data-part="repeat"]'),
      })),
      table.hashes(),
    ),
  );
});

Then(
  'each active or upcoming repeat block groups its header and steps along a left spine bar',
  async function (this: RidrsWorld) {
    const widget = await shown(this);
    await waitFor(() => {
      const blocks = [...widget.querySelectorAll<HTMLElement>('.wk-block')];
      assert.ok(blocks.length > 0, 'Expected at least one repeat block');
      for (const block of blocks) {
        assert.ok(block.querySelector('.wk-block-spine'), 'Missing left spine bar on repeat block');
        assert.ok(
          block.querySelector('[data-entry="repeat"]'),
          'Missing block header in repeat block',
        );
        assert.ok(block.querySelector('[data-entry="step"]'), 'Missing steps in repeat block');
      }
    });
  },
);

Then('the workout HUD has no nested repeat blocks', async function (this: RidrsWorld) {
  const widget = await shown(this);
  await waitFor(() => {
    assert.equal(widget.querySelector('.wk-block .wk-block'), null);
  });
});

Then('the workout HUD shows no zones', async function (this: RidrsWorld) {
  const widget = await shown(this);
  await waitFor(() => assert.ok(entries(this).length > 0));
  assert.equal(widget.querySelector('[data-part="zone"]'), null);
  assert.doesNotMatch(plain(widget.textContent), /\bZ\d/);
});

Then(
  "each step of the workout HUD carries a left zone cap in its zone's colour",
  async function (this: RidrsWorld) {
    const widget = await shown(this);
    await waitFor(() => {
      const steps = [...widget.querySelectorAll<HTMLElement>('[data-entry="step"]')];
      assert.ok(steps.length > 0);
      for (const step of steps) {
        assert.ok(step.style.getPropertyValue('--lit'), 'A step without its zone colour');
        assert.ok(step.querySelector('.wk-zone-cap'), 'A step without its left zone cap');
      }
    });
  },
);

Then(
  'the workout HUD shows the current step in zone {int}',
  async function (this: RidrsWorld, zone: number) {
    await shown(this);
    await waitFor(() =>
      assert.equal(
        hud(this)?.querySelector<HTMLElement>('[data-testid="workout-step"]')?.dataset.zone,
        String(zone),
      ),
    );
  },
);

Then('the workout HUD shows the current step in no zone', async function (this: RidrsWorld) {
  await shown(this);
  await waitFor(() => {
    const step = hud(this)?.querySelector<HTMLElement>('[data-testid="workout-step"]');
    assert.ok(step, 'No current step');
    assert.equal(step.dataset.zone, undefined);
  });
});

Then('the workout HUD offers nothing to focus', async function (this: RidrsWorld) {
  const widget = await shown(this);
  const focusable = widget.querySelectorAll(
    'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]), [contenteditable]',
  );
  assert.equal(focusable.length, 0);
});

// ---- The intensity -----------------------------------------------------------------------------

When(
  "the workout's intensity changes to {int} %",
  async function (this: RidrsWorld, percent: number) {
    this.ensureHost().publishEvent('ui-bridge', workoutIntensityChangedEvent, { percent });
    await this.settle();
  },
);

Given(
  "the workout's intensity changed to {int} % in an earlier ride",
  async function (this: RidrsWorld, percent: number) {
    // The host's clock only goes forward: the earlier ride was an hour before this one.
    this.ensureHost().publishEvent('ui-bridge', workoutIntensityChangedEvent, { percent });
    await this.settle();
    this.fixedTime += 3_600_000;
  },
);

Then(
  'the workout HUD shows {string} as its footer, below the last step',
  async function (this: RidrsWorld, text: string) {
    const widget = await shown(this);
    await waitFor(() => {
      const footer = widget.querySelector<HTMLElement>('[data-testid="workout-intensity"]');
      assert.ok(footer, 'No intensity footer');
      assert.equal(footer.tagName, 'FOOTER');
      assert.equal(plain(footer.textContent), text);
      // The last part of the panel, right after the list of segments.
      assert.equal(widget.lastElementChild, footer);
      assert.equal(footer.previousElementSibling?.getAttribute('data-testid'), 'workout-segments');
    });
  },
);
