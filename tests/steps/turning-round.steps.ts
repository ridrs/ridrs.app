// SPDX-License-Identifier: AGPL-3.0-or-later

// ADR 0170: turning round onto a video of the same road the other way (turning-round.feature).

import assert from 'node:assert/strict';
import { Given, Then } from '@cucumber/cucumber';
import type { RouteReversal } from '@ridrs/contracts';
import {
  JunctionChoice,
  type RoundOption,
  type TurnOption,
} from '../../plugins/ui-world-video/client/junction-choice.ts';
import { isTurnRoundKey } from '../../plugins/ui-world-video/client/turn-round-key.ts';
import type { RidrsWorld } from '../support/world.ts';

interface Round {
  readonly choice: JunctionChoice;
  readonly reversals: RouteReversal[];
  readonly options: Map<string, TurnOption>;
  readonly notReady: Set<string>;
  found: RoundOption | undefined;
  key: boolean | undefined;
}

const rounds = new WeakMap<RidrsWorld, Round>();

function round(world: RidrsWorld): Round {
  let found = rounds.get(world);
  if (!found) {
    found = {
      choice: new JunctionChoice(),
      reversals: [],
      options: new Map(),
      notReady: new Set(),
      found: undefined,
      key: undefined,
    };
    rounds.set(world, found);
  }
  return found;
}

const keyOf = (title: string) => `probe/${title.toLowerCase().replaceAll(/[^a-z]+/g, '-')}`;

Given(
  'the video route runs the road of {string} the other way from {int} m to {int} m, where it is joined at {int} m to {int} m',
  function (
    this: RidrsWorld,
    title: string,
    from: number,
    to: number,
    entryFrom: number,
    entryTo: number,
  ) {
    const r = round(this);
    const offer = keyOf(title);
    r.options.set(offer, {
      offer,
      title,
      side: 'straight',
      remaining: entryFrom,
      length: 10_000,
      world: { landscape: 'ui-world-video/landscape', route: offer.split('/')[1] as string },
    });
    r.reversals.push({
      offer,
      knots: [
        [from, entryFrom],
        [to, entryTo],
      ],
    });
  },
);

Given(
  'the video of {string} is not ready to be joined where the rider turns round',
  function (this: RidrsWorld, title: string) {
    round(this).notReady.add(keyOf(title));
  },
);

Given('the rider is at {int} m', function (this: RidrsWorld, distance: number) {
  const r = round(this);
  r.choice.set(
    [],
    (offer) => (r.notReady.has(offer) ? undefined : r.options.get(offer)),
    r.reversals,
  );
  r.found = r.choice.round(distance);
});

Then(
  'the rider can turn round onto {string}, joined at {int} m',
  function (this: RidrsWorld, title: string, entry: number) {
    const { found } = round(this);
    assert.equal(
      found?.title,
      title,
      `Expected to turn round onto "${title}", not ${JSON.stringify(found)}`,
    );
    assert.ok(
      Math.abs(found.entry - entry) <= 1,
      `Expected to join at ${entry} m, not ${found.entry} m`,
    );
  },
);

Then('the rider cannot turn round', function (this: RidrsWorld) {
  assert.equal(round(this).found, undefined);
});

function press(
  world: RidrsWorld,
  keys: string,
  target: { tagName: string; type: string } | null,
): void {
  const parts = keys.split('+');
  const key = parts.at(-1) as string;
  round(world).key = isTurnRoundKey({
    key,
    altKey: parts.includes('Alt'),
    ctrlKey: parts.includes('Ctrl'),
    metaKey: parts.includes('Cmd'),
    defaultPrevented: false,
    target,
  });
}

Given('the rider presses {string}', function (this: RidrsWorld, keys: string) {
  press(this, keys, null);
});

Given('the rider presses {string} in a text field', function (this: RidrsWorld, keys: string) {
  press(this, keys, { tagName: 'INPUT', type: 'text' });
});

Then(/^the key (does|does not) turn round$/, function (this: RidrsWorld, does: string) {
  assert.equal(round(this).key, does === 'does');
});
