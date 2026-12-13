// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Workout, WorkoutInterval, WorkoutStep } from '@ridrs/contracts';
import { describe, expect, it } from 'vitest';
import { workoutMetrics } from '../core/metrics.ts';
import { validateWorkout } from '../core/validate.ts';
import { hasTestRamp } from '../ftp/index.ts';
import {
  type CompiledTemplate,
  compileTemplate,
  durationChoices,
  nominalDuration,
  templateWorkout,
} from './index.ts';

const template = (file: Record<string, unknown>): CompiledTemplate => {
  const { template: compiled, errors } = compileTemplate({
    format: 'ridrs-workout-template',
    version: 2,
    name: 'Test',
    ...file,
  });
  expect(errors).toEqual([]);
  return compiled as CompiledTemplate;
};

const intervals = (steps: readonly WorkoutStep[]): WorkoutInterval[] =>
  steps.flatMap((s) =>
    s.kind === 'repeat'
      ? Array.from({ length: s.until.kind === 'count' ? s.until.reps : 1 }, () =>
          intervals(s.steps),
        ).flat()
      : [s],
  );
const texts = (w: Workout) => intervals(w.steps).flatMap((s) => (s.cues ?? []).map((c) => c.text));

describe('compileTemplate, version 2', () => {
  it('names each problem with its path', () => {
    const { template: t, errors } = compileTemplate({
      format: 'ridrs-workout-template',
      version: 2,
      name: 'Bad',
      blocks: [
        {
          type: 'intervals',
          repeat: 3,
          steps: [
            { time: '4m', power: '110%', intensity: 'hard', cues: [{ at: 'soon', text: 'Go' }] },
          ],
        },
        { type: 'ramp', id: 'r', from: '100w', rise: '5%', every: '1m', count: 8 },
      ],
      script: [{ kind: 'ftp-ramp', block: 'nowhere' }],
    });
    expect(t).toBeNull();
    expect(errors.map((e) => e.path)).toEqual([
      'blocks[0].steps[0].intensity',
      'blocks[0].steps[0].cues[0].at',
      'blocks[1].rise',
      'script[0].block',
    ]);
  });

  it('reads a version 1 file of the website and ignores what only version 2 knows', () => {
    const { template: t, warnings } = compileTemplate({
      format: 'ridrs-workout-template',
      version: 1,
      name: 'Old',
      focus: 'threshold',
      blocks: [{ type: 'warmup', time: '10m', power: '50%..70%', range: '5m..15m' }],
    });
    expect(t?.focus).toBeUndefined();
    expect(warnings).toEqual([{ path: 'focus', message: 'unknown field, ignored' }]);
    // A strategy's intensity is version 1, unlike a step's.
    const strategy = {
      core: 0.5,
      intensity: 1,
      prefer: 'balanced',
      rests: 'fixed',
      optional: 'normal',
    };
    expect(
      compileTemplate({
        format: 'ridrs-workout-template',
        version: 1,
        name: 'Old',
        strategy,
        blocks: [{ type: 'warmup', time: '10m', power: '50%' }],
      }).warnings,
    ).toEqual([]);
  });

  it('refuses a recommended range without the usual length', () => {
    const { errors } = compileTemplate({
      format: 'ridrs-workout-template',
      version: 2,
      name: 'Short',
      duration: { range: '1h..2h' },
      blocks: [{ type: 'warmup', time: '10m', power: '50%', range: '5m..15m' }],
    });
    expect(errors).toEqual([
      { path: 'duration.range', message: 'the range must contain the usual length, 10 min' },
    ]);
  });
});

describe('durationChoices', () => {
  it('offers the usual length and every step within the range', () => {
    const t = template({
      duration: { range: '20m..30m', step: '5m' },
      blocks: [{ type: 'warmup', time: '23m', power: '50%', range: '10m..40m' }],
    });
    expect(durationChoices(t)).toEqual([1200, 1380, 1500, 1800]);
  });

  it('offers only the usual length without a range', () => {
    const t = template({ blocks: [{ type: 'warmup', time: '23m', power: '50%' }] });
    expect(durationChoices(t)).toEqual([1380]);
  });
});

describe('templateWorkout', () => {
  const sweetSpot = template({
    id: 'ss',
    name: 'Sweet Spot {reps:ss}×{min:ss}',
    duration: { range: '45m..2h' },
    blocks: [
      {
        type: 'warmup',
        time: '10m',
        power: '50%..75%',
        range: '7m..20m',
        cues: [
          { text: 'Roll in.' },
          { at: 'end-15s', text: 'Next: {reps:ss} × {min:ss} minutes.' },
        ],
      },
      {
        type: 'intervals',
        id: 'ss',
        repeat: 3,
        repeatRange: '2..5',
        steps: [{ time: '12m', power: '90%', intensity: 'interval' }],
        rest: { time: '4m', power: '55%', intensity: 'recovery' },
        stretch: '8m..20m',
      },
      { type: 'cooldown', time: '5m', power: '65%..45%', range: '3m..15m' },
    ],
  });

  it('gives the workout as written at its usual length: identical repetitions become a repeat', () => {
    const w = templateWorkout(sweetSpot);
    expect(w.name).toBe('Sweet Spot 3×12');
    expect(w.steps.map((s) => s.id)).toEqual(['1', '2', '3']);
    expect(w.steps[1]).toMatchObject({ kind: 'repeat', until: { kind: 'count', reps: 3 } });
    expect(w.steps[0]).toMatchObject({
      intensity: 'warm-up',
      cues: [{ offsetSeconds: 0 }, { offsetSeconds: 585, text: 'Next: 3 × 12 minutes.' }],
    });
    expect(workoutMetrics(w).durationSeconds).toBe(nominalDuration(sweetSpot));
    expect(validateWorkout(w)).toEqual([]);
  });

  it('lasts every length it offers, and the name and cues follow the choice', () => {
    for (const seconds of durationChoices(sweetSpot)) {
      expect(workoutMetrics(templateWorkout(sweetSpot, seconds)).durationSeconds).toBe(seconds);
    }
    const short = templateWorkout(sweetSpot, 2700);
    expect(short.name).toBe('Sweet Spot 2×13');
    expect(texts(short)).toContain('Next: 2 × 13 minutes.');
  });

  it('refuses a length the template cannot have', () => {
    expect(() => templateWorkout(sweetSpot, 60)).toThrow(RangeError);
  });

  const overUnders = template({
    duration: { range: '30m..1h' },
    blocks: [
      { type: 'warmup', time: '10m', power: '50%', range: '5m..15m' },
      {
        type: 'intervals',
        id: 'ou',
        sets: 2,
        setsRange: '1..3',
        repeat: 3,
        steps: [
          { time: '2m', power: '90%', cues: [{ text: 'Under.', first: 'Set {set} of {sets}.' }] },
          {
            time: '1m',
            power: '110%',
            cues: [{ text: 'Over.', last: 'Last over of the set.', final: 'Last over.' }],
          },
        ],
        setRest: {
          time: '5m',
          power: '50%',
          cues: [
            { at: 'end-15s', text: 'Next: set {next} of {sets}.', last: 'Next: the last set.' },
          ],
        },
      },
      { type: 'cooldown', time: '5m', power: '50%', range: '3m..10m' },
    ],
  });

  it('writes out repetitions whose cues differ, with the variant of each place', () => {
    const w = templateWorkout(overUnders);
    expect(w.steps.every((s) => s.kind === 'interval')).toBe(true);
    expect(texts(w)).toEqual([
      'Set 1 of 2.',
      'Over.',
      'Under.',
      'Over.',
      'Under.',
      'Last over of the set.',
      'Next: the last set.',
      'Set 2 of 2.',
      'Over.',
      'Under.',
      'Over.',
      'Under.',
      'Last over.',
    ]);
  });

  it('places cues at the end, at a share and every so often', () => {
    const t = template({
      blocks: [
        {
          type: 'endurance',
          time: '50m',
          power: '70%',
          cues: [
            { every: '20m', text: 'Drink.' },
            { at: '50%', text: 'Halfway.' },
            { at: 'end-5m', text: 'Five to go.' },
          ],
        },
      ],
    });
    expect((templateWorkout(t).steps[0] as WorkoutInterval).cues).toEqual([
      { offsetSeconds: 1200, text: 'Drink.' },
      { offsetSeconds: 1500, text: 'Halfway.' },
      { offsetSeconds: 2400, text: 'Drink.' },
      { offsetSeconds: 2700, text: 'Five to go.' },
    ]);
  });

  it('drops a cue about an optional block that the length left out, or says the other text', () => {
    const t = template({
      duration: { range: '10m..30m' },
      blocks: [
        {
          type: 'warmup',
          time: '10m',
          power: '50%',
          range: '5m..15m',
          cues: [
            {
              at: 'end-15s',
              text: 'Next: {reps:openers|word} openers.',
              when: 'openers',
              otherwise: 'Next: the main set.',
            },
          ],
        },
        {
          type: 'fixed',
          id: 'openers',
          optional: true,
          repeat: 3,
          steps: [
            { time: '30s', power: '120%' },
            { time: '30s', power: '50%' },
          ],
        },
        { type: 'endurance', time: '10m', power: '70%', range: '5m..15m' },
      ],
    });
    expect(texts(templateWorkout(t))).toEqual(['Next: three openers.']);
    expect(texts(templateWorkout(t, 600))).toEqual(['Next: the main set.']);
  });

  it('turns an FTP ramp script into the test mark of the ramp’s first step', () => {
    const t = template({
      blocks: [
        { type: 'warmup', time: '5m', power: '50%' },
        {
          type: 'ramp',
          id: 'ramp',
          from: '100w',
          rise: '20w',
          every: '1m',
          count: 6,
          intensity: 'interval',
          cues: [{ first: 'The ramp.' }],
        },
        { type: 'cooldown', time: '5m', power: '40%' },
      ],
      script: [{ kind: 'ftp-ramp', block: 'ramp' }],
    });
    const w = templateWorkout(t);
    expect(w.test).toEqual({ kind: 'ftp-ramp', rampFrom: '2' });
    expect(
      w.steps.map((s) =>
        s.kind === 'interval' && s.effort.kind === 'target'
          ? `${s.effort.primary.start.low}${s.effort.primary.unit}`
          : '',
      ),
    ).toEqual([
      '50percent-ftp',
      '100watts',
      '120watts',
      '140watts',
      '160watts',
      '180watts',
      '200watts',
      '40percent-ftp',
    ]);
    expect(texts(w)).toEqual(['The ramp.']);
    expect(hasTestRamp(w)).toBe(true);
  });
});
