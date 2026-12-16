// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type DataTable, Given, Then, When } from '@cucumber/cucumber';
import {
  activityFinishRequestedEvent,
  athleteProfileChangedEvent,
  type FtpDetection,
  ftpDetectionSetService,
  ftpDetectionState,
  type RideFtpTest,
  rideFtpTestState,
  type Workout,
  workoutSchema,
} from '@ridrs/contracts';
import {
  compileTemplate,
  rampOf,
  resolveWorkout,
  type TimelineSegment,
  templateWorkout,
  workoutTimeline,
} from '@ridrs/workout';
import { waitFor, within } from '@testing-library/dom';
import type { RidrsWorld } from '../support/world.ts';

const WORKOUTS = resolve(import.meta.dirname, '../../plugins/library-ridrs/resources/workouts');
const FIXTURE_SYMBOL = Symbol.for('ridrs.fixture.data-source');

function latestTest(world: RidrsWorld): RideFtpTest {
  const latest = world.stateValues<RideFtpTest>(rideFtpTestState.id).at(-1);
  assert.ok(latest, 'Expected the FTP test of a ride');
  return latest;
}

const oneDecimal = (value: number | undefined) =>
  value === undefined ? undefined : Math.round(value * 10) / 10;

// ---- Setup -----------------------------------------------------------------------------------

/** As the owner of the data source choice hands the profile to the next ride. */
Given(
  'the next ride is ridden with an FTP of {int} W',
  async function (this: RidrsWorld, ftp: number) {
    this.ensureHost().publishEvent('ui-bridge', athleteProfileChangedEvent, {
      provider: 'ridrs',
      ftp,
    });
    await this.settle();
  },
);

Given(
  'the test data source offers an FTP window of {int} s',
  function (this: RidrsWorld, seconds: number) {
    const globals = globalThis as Record<symbol, unknown>;
    globals[FIXTURE_SYMBOL] = {
      ...(globals[FIXTURE_SYMBOL] as object | undefined),
      ftpEstimateSeconds: seconds,
    };
  },
);

When('the rider ends the ride', async function (this: RidrsWorld) {
  this.ensureHost().publishEvent('ui-bridge', activityFinishRequestedEvent, {});
  await this.settle();
  await this.flushState();
});

/** As the athlete profile page does it. */
When(
  'the rider chooses an FTP window of {int} minutes',
  async function (this: RidrsWorld, minutes: number) {
    await this.ensureHost().callService(ftpDetectionSetService.id, { windowMinutes: minutes });
    await this.flushState();
  },
);

// ---- The ramp --------------------------------------------------------------------------------

Then(
  'the ramp of the FTP test is {string} of {int} steps, without an estimate',
  async function (this: RidrsWorld, state: string, steps: number) {
    await this.flushState();
    const { ramp } = latestTest(this);
    assert.deepEqual(ramp, { state, steps });
  },
);

Then(
  'the ramp of the FTP test is {string} in step {int} with a MAP of {float} W and an estimate of {int} W',
  async function (this: RidrsWorld, state: string, step: number, map: number, estimate: number) {
    await this.flushState();
    const { ramp } = latestTest(this);
    assert.ok(ramp, 'Expected a ramp');
    assert.deepEqual(
      { state: ramp.state, step: ramp.step, map: oneDecimal(ramp.map), estimate: ramp.estimate },
      { state, step, map, estimate },
    );
  },
);

Then('the FTP test has no ramp', async function (this: RidrsWorld) {
  await this.flushState();
  assert.equal(latestTest(this).ramp, undefined);
});

Then(
  'the FTP test has the new FTP {int} W by {string} from {float} W',
  async function (this: RidrsWorld, ftp: number, method: string, measured: number) {
    await this.flushState();
    const { candidate } = latestTest(this);
    assert.ok(candidate, 'Expected a new FTP');
    assert.deepEqual(
      { ...candidate, measured: oneDecimal(candidate.measured) },
      { ftp, method, measured },
    );
  },
);

Then('the FTP test has no new FTP', async function (this: RidrsWorld) {
  await this.flushState();
  assert.equal(latestTest(this).candidate, undefined);
});

// ---- Sustained power -------------------------------------------------------------------------

Then(
  "the FTP test's window is {int} s from {string}",
  async function (this: RidrsWorld, seconds: number, from: string) {
    await this.flushState();
    assert.deepEqual(latestTest(this).window, { seconds, from });
  },
);

Then(
  'the FTP test has a sustained power of {float} W and an FTP of {int} W',
  async function (this: RidrsWorld, watts: number, ftp: number) {
    await this.flushState();
    const { sustained } = latestTest(this);
    assert.ok(sustained, 'Expected a sustained power');
    assert.deepEqual({ watts: oneDecimal(sustained.watts), ftp: sustained.ftp }, { watts, ftp });
  },
);

Then('the FTP test has no sustained power', async function (this: RidrsWorld) {
  await this.flushState();
  assert.equal(latestTest(this).sustained, undefined);
});

Then('the ridrs FTP window is kept as {int} minutes', function (this: RidrsWorld, minutes: number) {
  const file = [...this.settingsFiles.files.entries()].find(([path]) =>
    path.startsWith('config/user/ftp-detection/'),
  );
  assert.ok(file, 'Expected the FTP detection settings to be kept');
  const kept = JSON.parse(new TextDecoder().decode(file[1])) as {
    value: { windowMinutes: number };
  };
  assert.equal(kept.value.windowMinutes, minutes);
});

Then(
  "the FTP detection says the provider's window is {int} s and {int} s from {string} applies",
  async function (this: RidrsWorld, provider: number, seconds: number, from: string) {
    await this.flushState();
    const latest = this.stateValues<FtpDetection>(ftpDetectionState.id).at(-1);
    assert.ok(latest, 'Expected the FTP detection settings');
    assert.deepEqual(
      { providerSeconds: latest.providerSeconds, applies: latest.applies },
      { providerSeconds: provider, applies: { seconds, from } },
    );
  },
);

// ---- The built-in workout --------------------------------------------------------------------

function describeSegment(segment: TimelineSegment): string {
  const seconds = segment.durationSeconds;
  const length = seconds % 60 === 0 ? `${seconds / 60} min` : `${seconds} s`;
  assert.equal(segment.effort.kind, 'target');
  const { start, end, unit } = segment.effort.primary;
  assert.equal(unit, 'watts');
  return end ? `${length} ${start.low} W to ${end.low} W` : `${length} ${start.low} W`;
}

Then(
  'the built-in workout {string} for an FTP of {int} W has:',
  function (this: RidrsWorld, id: string, ftp: number, table: DataTable) {
    // The built-in workout at its usual length, from its template (ADR 0174).
    const { template } = compileTemplate(
      JSON.parse(readFileSync(resolve(WORKOUTS, `${id}.template.json`), 'utf8')),
    );
    assert.ok(template, `The template ${id} does not compile`);
    const workout: Workout = workoutSchema.parse(templateWorkout(template));
    assert.equal(workout.focus, 'test');
    const resolution = resolveWorkout(workout, { ftp });
    assert.deepEqual(resolution.issues, []);
    const resolved = resolution.workout;
    const ramp = rampOf(resolved);
    assert.ok(ramp, 'Expected a ramp');
    const segments = workoutTimeline(resolved).segments;
    const before = segments.slice(0, ramp.firstIndex).map(describeSegment);
    const after = segments.slice(ramp.firstIndex + ramp.steps.length).map(describeSegment);
    const rows = table.hashes();
    const expected = (part: string) => rows.find((row) => row.part === part)?.steps ?? '';
    assert.equal(
      before.join(', '),
      [expected('warm-up'), expected('openers')].join(', '),
      'warm-up and openers',
    );
    assert.equal(
      `${ramp.steps.length} steps of ${ramp.stepSeconds / 60} min from ${ramp.steps[0]?.watts} W to ${ramp.steps.at(-1)?.watts} W`,
      expected('ramp'),
    );
    assert.equal(after.join(', '), expected('cooldown'));
  },
);

// ---- The HUD ---------------------------------------------------------------------------------

function screen(world: RidrsWorld): HTMLElement {
  const view = world.uiViews[0];
  assert.ok(view, 'Expected the ridrs UI to be shown');
  return view.root;
}

Then('the FTP estimate sits inside the top-centre ride facts', async function (this: RidrsWorld) {
  const hud = within(screen(this));
  const card = await hud.findByTestId('ride-facts');
  assert.ok(card.contains(hud.getByTestId('widget-ftp-estimate')));
});

Then('the HUD shows no FTP estimate', async function (this: RidrsWorld) {
  await this.flushState();
  await within(screen(this)).findByTestId('widget-power');
  assert.equal(within(screen(this)).queryByTestId('widget-ftp-estimate'), null);
});

Then(
  'the FTP estimate on the HUD reads {string}, {string}, {string} and {string}',
  async function (this: RidrsWorld, label: string, value: string, change: string, step: string) {
    await this.flushState();
    const tile = await within(screen(this)).findByTestId('widget-ftp-estimate');
    await waitFor(() => {
      const read = (id: string) => within(tile).getByTestId(id).textContent;
      assert.deepEqual(
        [read('label'), `${read('value')} ${read('unit')}`, read('change'), read('step')],
        [label, value, change, step],
      );
    });
  },
);

Then(
  'the FTP tile on the HUD shows {string}, the target {string} and {string}, without an FTP',
  async function (this: RidrsWorld, label: string, target: string, step: string) {
    await this.flushState();
    const tile = await within(screen(this)).findByTestId('widget-ftp-estimate');
    await waitFor(() => {
      const read = (id: string) => within(tile).getByTestId(id).textContent;
      assert.deepEqual([read('label'), read('target'), read('step')], [label, target, step]);
      assert.equal(within(tile).queryByTestId('value'), null);
    });
  },
);

Then(
  "the ramp test's result fills the screen: {string}, {string} and {string}",
  async function (this: RidrsWorld, ftp: string, before: string, change: string) {
    await this.flushState();
    const shown = await within(screen(this)).findByTestId('ftp-result');
    await waitFor(() => {
      const read = (id: string) =>
        within(shown).getByTestId(id).textContent?.replace(/\s+/g, ' ').trim();
      assert.deepEqual(
        [
          read('result-ftp')?.replace(/(\d)W$/, '$1 W'),
          read('result-before'),
          read('result-change'),
        ],
        [ftp, before, change],
      );
    });
  },
);

Then("the ramp test's result does not fill the screen", async function (this: RidrsWorld) {
  await this.flushState();
  await waitFor(() => assert.equal(within(screen(this)).queryByTestId('ftp-result'), null));
});

Then('the FTP window {string} is chosen', async function (this: RidrsWorld, label: string) {
  const section = await within(screen(this)).findByTestId('ftp-window');
  await waitFor(() => {
    const pressed = within(section)
      .getAllByRole('button')
      .filter((button) => button.getAttribute('aria-pressed') === 'true')
      .map((button) => button.textContent);
    assert.deepEqual(pressed, [label]);
  });
});

// ---- The new FTP screen ----------------------------------------------------------------------

Then(
  'the new FTP screen shows {string} → {string}, {string} and {string}',
  async function (this: RidrsWorld, old: string, ftp: string, gain: string, perKg: string) {
    await this.flushState();
    const shown = await within(screen(this)).findByTestId('new-ftp');
    const read = (id: string) =>
      within(shown).getByTestId(id).textContent?.replace(/\s+/g, ' ').trim();
    assert.deepEqual(
      [
        read('old-ftp'),
        read('new-ftp-value')?.replace(/(\d)W$/, '$1 W'),
        read('ftp-gain'),
        read('ftp-per-kg'),
      ],
      [old, ftp, gain, perKg],
    );
  },
);

Then('the new FTP screen says {string}', async function (this: RidrsWorld, line: string) {
  const shown = await within(screen(this)).findByTestId('new-ftp');
  within(shown).getByText(line);
});

Then('the new FTP screen is not shown', async function (this: RidrsWorld) {
  await this.flushState();
  await waitFor(() => assert.equal(within(screen(this)).queryByTestId('new-ftp'), null));
});
