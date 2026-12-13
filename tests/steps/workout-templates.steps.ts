// SPDX-License-Identifier: AGPL-3.0-or-later

// Built-in workouts at a chosen length (ADR 0174): the library, the duration row of the briefing
// and of the details, and what the ride request carries.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Then } from '@cucumber/cucumber';
import { activityStartRequestedEvent, type RideWorkout, type Workout } from '@ridrs/contracts';
import { resolveWorkout, workoutMetrics } from '@ridrs/workout';
import { waitFor, within } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';

function ui(world: RidrsWorld): HTMLElement {
  const view = world.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  return view.root;
}

const plain = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

/**
 * The workouts of a provider in the Training area: those of ridrs, built-in ones included, under
 * "Workouts"; another provider's in its block of the library.
 */
function libraryOf(world: RidrsWorld, provider: string): HTMLElement {
  const block = ui(world).querySelector<HTMLElement>(
    provider === 'ridrs'
      ? '[data-testid="own-workouts"]'
      : `[data-testid="library"] [data-provider="${provider}"]`,
  );
  assert.ok(block, `The Training area shows no workouts of ${provider}`);
  return block;
}

Then(
  'the library lists {int} workouts of {string}, each name once',
  async function (this: RidrsWorld, count: number, provider: string) {
    await waitFor(() => {
      const names = [...libraryOf(this, provider).querySelectorAll('article h4')].map((card) =>
        plain(card.textContent),
      );
      assert.equal(names.length, count, names.join(', '));
      assert.equal(new Set(names).size, names.length, `A name twice: ${names.join(', ')}`);
    });
  },
);

Then(
  'the library lists the workout {string} of {string} with {string}',
  async function (this: RidrsWorld, name: string, provider: string, text: string) {
    await waitFor(() => {
      const card = [...libraryOf(this, provider).querySelectorAll('article')].find(
        (each) => plain(each.querySelector('h4')?.textContent) === name,
      );
      assert.ok(card, `No workout "${name}" of ${provider}`);
      assert.ok(plain(card.textContent).includes(text), plain(card.textContent));
    });
  },
);

// ---- The duration row ------------------------------------------------------------------------

/** The duration row of a place: a spinbutton named "Duration". */
function durationIn(place: HTMLElement): HTMLElement | null {
  return place.querySelector<HTMLElement>('[role="spinbutton"][data-duration]');
}

const briefing = (world: RidrsWorld) => within(ui(world)).getByTestId('briefing');
const details = (world: RidrsWorld) => within(ui(world)).getByTestId('workout-details');

Then('the briefing offers the duration {string}', async function (this: RidrsWorld, text: string) {
  await waitFor(() => {
    const row = durationIn(briefing(this));
    assert.ok(row, 'The briefing has no duration row');
    assert.equal(row.getAttribute('aria-valuetext'), text);
  });
});

Then('the briefing has no duration to choose', async function (this: RidrsWorld) {
  await waitFor(() => {
    assert.ok(within(briefing(this)).getByTestId('briefing-workout-chosen'));
    assert.equal(durationIn(briefing(this)), null);
  });
});

Then(
  'the details of the workout show the duration {string}',
  async function (this: RidrsWorld, text: string) {
    await waitFor(() => {
      const row = durationIn(details(this));
      assert.ok(row, 'The details have no duration row');
      assert.equal(row.getAttribute('aria-valuetext'), text);
    });
  },
);

Then('the duration {string} cannot be made shorter', async function (this: RidrsWorld, _: string) {
  await waitFor(() => {
    const row = durationIn(ui(this));
    assert.ok(row, 'No duration row');
    assert.equal(row.getAttribute('aria-valuenow'), row.getAttribute('aria-valuemin'));
  });
});

// ---- The ride request ------------------------------------------------------------------------

function latestRide(world: RidrsWorld): RideWorkout | undefined {
  const requests = world.tapped.filter((e) => e.type === activityStartRequestedEvent.id);
  return (requests.at(-1)?.payload as { workout?: RideWorkout } | undefined)?.workout;
}

Then(
  'the latest ride request carries a workout of {int} min',
  async function (this: RidrsWorld, minutes: number) {
    await waitFor(() => {
      const ride = latestRide(this);
      assert.ok(ride, 'No ride with a workout requested');
      assert.equal(workoutMetrics(ride.workout).durationSeconds, minutes * 60);
    });
  },
);

Then(
  'the latest ride request names the library workout {string} at {int} min',
  async function (this: RidrsWorld, id: string, minutes: number) {
    await waitFor(() =>
      assert.deepEqual(latestRide(this)?.library, {
        from: 'ridrs',
        workoutId: id,
        durationSeconds: minutes * 60,
      }),
    );
  },
);

const NOMINAL = new URL(
  '../../packages/workout/test-vectors/templates-nominal.json',
  import.meta.url,
);

Then(
  'the latest ride request carries the built-in workout {string} as it was at its usual length',
  async function (this: RidrsWorld, id: string) {
    const vector = JSON.parse(readFileSync(NOMINAL, 'utf8')) as {
      readonly workouts: Record<string, Workout>;
    };
    const before = vector.workouts[id];
    assert.ok(before, `No workout ${id} in the test vector`);
    const expected = resolveWorkout(before, { ftp: 250 }).workout;
    await waitFor(() => assert.deepEqual(latestRide(this)?.workout, expected));
  },
);

// ---- The editor ------------------------------------------------------------------------------

Then('the editor shows a workout of {int} min', async function (this: RidrsWorld, minutes: number) {
  await waitFor(() => {
    const list = within(ui(this)).getByTestId('workout-editor-numbers');
    const duration = [...list.querySelectorAll('dt')].find(
      (term) => plain(term.textContent) === 'Duration',
    );
    assert.equal(plain(duration?.nextElementSibling?.textContent), `${minutes} min`);
  });
});
