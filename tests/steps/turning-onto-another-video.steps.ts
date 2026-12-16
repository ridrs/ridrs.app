// SPDX-License-Identifier: AGPL-3.0-or-later

// ADR 0169: the junction card of the video world (turning-onto-another-video.feature).

import assert from 'node:assert/strict';
import { After, Given, Then, When } from '@cucumber/cucumber';
import {
  activityStateChangedEvent,
  activityWorldRequestedEvent,
  type RouteJunction,
} from '@ridrs/contracts';
import {
  type Choice,
  type JunctionCard,
  JunctionChoice,
  STAY,
  type TurnOption,
} from '../../plugins/ui-world-video/client/junction-choice.ts';
import type { RidrsWorld } from '../support/world.ts';

interface Turning {
  view?: { element: HTMLElement; close(): void };
  readonly choice: JunctionChoice;
  readonly options: Map<string, TurnOption>;
  readonly titles: Map<string, string>;
  readonly notReady: Set<string>;
  junctions: RouteJunction[];
  card: JunctionCard;
  /** Where the rider was last, and how fast. */
  last: [number, number];
  turns: (TurnOption & { entry: number })[];
}

const turnings = new WeakMap<RidrsWorld, Turning>();

function turning(world: RidrsWorld): Turning {
  const found = turnings.get(world);
  assert.ok(found, 'Expected a video route with a junction');
  return found;
}

const keyOf = (title: string) => `probe/${title.toLowerCase().replaceAll(/[^a-z]+/g, '-')}`;
const titleOf = (t: Turning, choice: Choice) =>
  choice === STAY ? 'Straight on' : (t.titles.get(choice) ?? choice);
const choiceOf = (title: string): Choice => (title === 'Straight on' ? STAY : keyOf(title));

function refresh(t: Turning): void {
  t.choice.set(t.junctions, (offer) => (t.notReady.has(offer) ? undefined : t.options.get(offer)));
}

function ride(t: Turning, distance: number, speed: number): void {
  t.last = [distance, speed];
  refresh(t);
  const { card, turn } = t.choice.update(distance, speed);
  t.card = card;
  if (turn) t.turns.push(turn);
}

Given(
  'the video route has a junction at {int} m with {string} to the left joined at {int} m and {string} to the right joined at {int} m',
  function (
    this: RidrsWorld,
    at: number,
    left: string,
    leftEntry: number,
    right: string,
    rightEntry: number,
  ) {
    const t: Turning = {
      choice: new JunctionChoice(),
      options: new Map(),
      titles: new Map(),
      notReady: new Set(),
      junctions: [],
      card: { phase: 'none' },
      last: [0, 0],
      turns: [],
    };
    const options: RouteJunction['options'] = [];
    for (const [title, side, entry] of [
      [left, 'left', leftEntry],
      [right, 'right', rightEntry],
    ] as const) {
      const offer = keyOf(title);
      t.titles.set(offer, title);
      t.options.set(offer, {
        offer,
        title,
        side,
        remaining: 10_000,
        world: { landscape: 'ui-world-video/landscape', route: offer.split('/')[1] as string },
      });
      options.push({ offer, entry, side, remaining: 10_000 });
    }
    t.junctions = [{ at, staySide: 'straight', options }];
    turnings.set(this, t);
  },
);

Given(
  'the video of {string} is not ready to be joined in the middle',
  function (this: RidrsWorld, title: string) {
    turning(this).notReady.add(keyOf(title));
  },
);

Given(
  'the rider is at {float} m at {float} m\\/s',
  function (this: RidrsWorld, distance: number, speed: number) {
    ride(turning(this), distance, speed);
  },
);
Given('the rider chooses {string}', function (this: RidrsWorld, title: string) {
  const t = turning(this);
  t.choice.choose(choiceOf(title));
  ride(t, ...t.last);
});

When('the rider leaves the card with Back', function (this: RidrsWorld) {
  const t = turning(this);
  t.choice.dismiss();
  ride(t, ...t.last);
});

Then('no junction card shows', function (this: RidrsWorld) {
  assert.equal(turning(this).card.phase, 'none');
});

Then('the junction card offers {string}', function (this: RidrsWorld, list: string) {
  const t = turning(this);
  assert.notEqual(t.card.phase, 'none', 'Expected a junction card');
  if (t.card.phase === 'none') return;
  assert.equal(t.card.choices.map((c) => titleOf(t, c)).join(', '), list);
});

Then('{string} is chosen', function (this: RidrsWorld, title: string) {
  const t = turning(this);
  assert.ok(t.card.phase !== 'none', 'Expected a junction card');
  assert.equal(titleOf(t, t.card.chosen), title);
});

Then(
  'the ride turns onto {string} joined at {int} m',
  function (this: RidrsWorld, title: string, entry: number) {
    const t = turning(this);
    assert.deepEqual(
      t.turns.map((turn) => [turn.title, turn.entry, turn.world.route]),
      [[title, entry, keyOf(title).split('/')[1]]],
    );
  },
);

Then(
  'the ride turns onto {string} joined at {int} m once the rider is at {float} m',
  function (this: RidrsWorld, title: string, entry: number, distance: number) {
    const t = turning(this);
    ride(t, distance, 5);
    assert.deepEqual(
      t.turns.map((turn) => [turn.title, turn.entry]),
      [[title, entry]],
    );
  },
);

Then('the ride does not turn', function (this: RidrsWorld) {
  assert.deepEqual(turning(this).turns, []);
});

Then(
  'the ride does not turn once the rider is at {float} m',
  function (this: RidrsWorld, distance: number) {
    const t = turning(this);
    ride(t, distance, 5);
    assert.deepEqual(t.turns, []);
  },
);

When(
  '{string} asks to turn the ride onto the landscape {string} along the route {string} joined at {int} m',
  async function (
    this: RidrsWorld,
    pluginId: string,
    landscape: string,
    route: string,
    entry: number,
  ) {
    const ctx = this.ensureHost().getPluginContext(pluginId);
    assert.ok(ctx, `Expected plugin "${pluginId}" to be running`);
    ctx.inputs.accept(activityWorldRequestedEvent, { world: { landscape, route, entry } });
    await this.settle();
  },
);

Then(
  'the ride takes place on the landscape {string} along the route {string} joined at {int} m',
  function (this: RidrsWorld, landscape: string, route: string, entry: number) {
    const state = this.hostObserved
      .filter((event) => event.type === activityStateChangedEvent.id)
      .at(-1)?.payload as { world?: unknown } | undefined;
    assert.deepEqual(state?.world, { landscape, route, entry });
  },
);

Given(
  'an earlier junction at {int} m has only an unavailable way',
  function (this: RidrsWorld, at: number) {
    turning(this).junctions.unshift({
      at,
      staySide: 'straight',
      options: [{ offer: 'probe/unavailable', entry: 0, remaining: 1200, side: 'left' }],
    });
  },
);

Given(
  'the current video continues right and {string} goes straight',
  function (this: RidrsWorld, title: string) {
    const t = turning(this);
    const junction = t.junctions[0];
    assert.ok(junction);
    junction.staySide = 'right';
    const option = junction.options.find((o) => o.offer === keyOf(title));
    assert.ok(option);
    option.side = 'straight';
  },
);

Then(
  'the lower left junction buttons show {string} pointing {string}',
  async function (this: RidrsWorld, names: string, sides: string) {
    const t = turning(this);
    assert.ok(t.card.phase === 'choosing');
    const { createElement } = await import('react');
    const { createRoot } = await import('react-dom/client');
    const { waitFor } = await import('@testing-library/dom');
    const { VideoTurnControls } = await import(
      '../../plugins/ui-world-video/client/junction-buttons.tsx'
    );
    const { en } = await import('../../plugins/ui-world-video/client/i18n/en.ts');
    const element = document.body.appendChild(document.createElement('div'));
    const root = createRoot(element);
    t.view = {
      element,
      close: () => {
        root.unmount();
        element.remove();
      },
    };
    root.render(
      createElement(VideoTurnControls, {
        card: t.card,
        choice: t.choice,
        title: 'Grimone',
        text: en,
        onBack: () => () => {},
        roundTitle: 'Return road',
        onTurn: () => assert.fail('Only activation turns the ride round'),
      }),
    );
    await waitFor(() =>
      assert.ok(element.querySelector('[data-ride-controls="bottom-left"] button:focus')),
    );
    const controls = element.querySelector<HTMLElement>('[data-ride-controls="bottom-left"]');
    assert.ok(controls);
    const style = getComputedStyle(controls);
    assert.equal(style.position, 'absolute');
    assert.equal(style.left, '16px');
    assert.equal(style.bottom, '22px');
    const buttons = [
      ...element.querySelectorAll<HTMLButtonElement>('[data-testid="junction-card"] button'),
    ];
    assert.ok(element.querySelector('[data-testid="turn-round"]'));
    assert.deepEqual(
      buttons.map((b) => b.dataset.side),
      sides.split(', '),
    );
    assert.deepEqual(
      buttons.map((b) => b.dataset.route),
      names.split(', '),
    );
    for (const button of buttons) {
      assert.ok(button.getAttribute('aria-label')?.includes(button.dataset.route ?? ''));
      assert.equal(getComputedStyle(button).borderRadius, '50%');
      assert.equal(getComputedStyle(button).width, '44px');
      assert.equal(getComputedStyle(button).height, '44px');
    }
  },
);

Then('the focused junction button is {string}', function (this: RidrsWorld, title: string) {
  assert.equal(
    turning(this).view?.element.querySelector<HTMLElement>('button:focus')?.dataset.route,
    title,
  );
});

When(
  'the rider focuses the junction button for {string}',
  function (this: RidrsWorld, title: string) {
    const button = turning(this).view?.element.querySelector<HTMLButtonElement>(
      `button[data-route="${title}"]`,
    );
    assert.ok(button);
    button.focus();
  },
);

function controlsOf(world: RidrsWorld) {
  const element = turning(world).view?.element;
  assert.ok(element);
  return element;
}

Then('the turn controls show only arrows', async function (this: RidrsWorld) {
  const { waitFor } = await import('@testing-library/dom');
  const controls = controlsOf(this);
  await waitFor(() => {
    assert.ok(!controls.querySelector('[role="tooltip"]'));
    const content = controls.cloneNode(true) as HTMLElement;
    for (const style of content.querySelectorAll('style')) style.remove();
    assert.equal(content.textContent.trim(), '');
    for (const button of controls.querySelectorAll('button'))
      assert.ok(button.querySelector('svg'));
  });
});

Then(
  'the only turn tooltip shows {string} and {string}',
  async function (this: RidrsWorld, name: string, detail: string) {
    const { waitFor } = await import('@testing-library/dom');
    const controls = controlsOf(this);
    await waitFor(() => {
      const tips = controls.querySelectorAll('[role="tooltip"]');
      assert.equal(tips.length, 1);
      assert.ok(tips[0]);
      assert.ok(tips[0].textContent.includes(name));
      assert.equal(tips[0].querySelector('small')?.textContent, detail);
      assert.equal(getComputedStyle(tips[0]).position, 'absolute');
    });
  },
);

When('the rider clicks the current video arrow', function (this: RidrsWorld) {
  controlsOf(this).querySelector<HTMLButtonElement>('[data-testid="junction-stay"]')?.click();
});

When('the rider focuses the U-turn arrow', function (this: RidrsWorld) {
  controlsOf(this).querySelector<HTMLButtonElement>('[data-testid="turn-round"]')?.focus();
});

When('the rider leaves the turn controls', function (this: RidrsWorld) {
  controlsOf(this).querySelector<HTMLButtonElement>('button:focus')?.blur();
});

After({ tags: '@ui' }, function (this: RidrsWorld) {
  turnings.get(this)?.view?.close();
});
