// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
  Workout,
  WorkoutEffort,
  WorkoutInterval,
  WorkoutMusic,
  WorkoutRepeat,
  WorkoutStep,
} from '@ridrs/contracts';

/** The classic tabata: 8 rounds of 20 s work, 10 s rest between them, no rest after the last. */
export const TABATA = { rounds: 8, workSeconds: 20, restSeconds: 10 } as const;

/** Classic Tabata of ridrs Workouts (web/workouts, recipes.js): 140 % FTP work, 40 % rest. */
const WORK: WorkoutEffort = {
  kind: 'target',
  primary: { unit: 'percent-ftp', start: { low: 140, high: 140 } },
};
const REST: WorkoutEffort = {
  kind: 'target',
  primary: { unit: 'percent-ftp', start: { low: 40, high: 40 } },
};

/** A song's measured pattern, as the catalog of ridrs Workouts states it. */
export interface TabataSong {
  readonly videoId: string;
  readonly title?: string;
  readonly durationSeconds?: number;
  readonly rounds: number;
  readonly workSeconds: number;
  readonly restSeconds: number;
  /** s from the song's start to its first work interval. */
  readonly leadInSeconds: number;
}

/** A tabata step: a counted repeat of work and rest that skips its last rest. */
export function tabataStep(id: string, song?: TabataSong): WorkoutRepeat {
  const rounds = song?.rounds ?? TABATA.rounds;
  const work = song?.workSeconds ?? TABATA.workSeconds;
  const rest = song?.restSeconds ?? TABATA.restSeconds;
  const interval = (
    suffix: string,
    seconds: number,
    effort: WorkoutEffort,
    intensity: 'interval' | 'rest',
  ): WorkoutInterval => ({
    kind: 'interval',
    id: `${id}.${suffix}`,
    intensity,
    duration: { kind: 'time', seconds },
    effort,
  });
  return {
    kind: 'repeat',
    id,
    preset: 'tabata',
    until: { kind: 'count', reps: rounds },
    skipLastRest: true,
    steps: [interval('work', work, WORK, 'interval'), interval('rest', rest, REST, 'rest')],
    ...(song ? { music: musicOf(song) } : {}),
  };
}

export function musicOf(song: TabataSong): WorkoutMusic {
  return {
    kind: 'youtube',
    videoId: song.videoId,
    ...(song.title === undefined ? {} : { title: song.title }),
    leadInSeconds: song.leadInSeconds,
    ...(song.durationSeconds === undefined ? {} : { durationSeconds: song.durationSeconds }),
  };
}

/**
 * Gives a tabata a song, or takes it away: the rounds and the lengths of work and rest follow the
 * song's measured pattern, so the song's intervals and the repeat's stay in sync; the efforts stay.
 */
export function withSong(repeat: WorkoutRepeat, song: TabataSong | undefined): WorkoutRepeat {
  const { music: _old, ...rest } = repeat;
  if (!song) return rest;
  const [work, pause] = repeat.steps;
  const timed = (step: WorkoutStep | undefined, seconds: number): WorkoutStep[] =>
    step === undefined
      ? []
      : step.kind === 'interval'
        ? [{ ...step, duration: { kind: 'time', seconds } }]
        : [step];
  return {
    ...rest,
    until: { kind: 'count', reps: song.rounds },
    steps: [
      ...timed(work, song.workSeconds),
      ...timed(pause, song.restSeconds),
      ...repeat.steps.slice(2),
    ],
    music: musicOf(song),
  };
}

/**
 * The steps as formats without a skipped last rest can hold them: such a repeat becomes one round
 * fewer, followed by its last round's steps without the last one, with ids of their own.
 */
export function withSkippedRestsWritten(workout: Workout): Workout {
  const walk = (steps: readonly WorkoutStep[]): WorkoutStep[] =>
    steps.flatMap((step): WorkoutStep[] => {
      if (step.kind === 'interval') return [step];
      const { skipLastRest, preset: _preset, music: _music, ...plain } = step;
      const inner = walk(step.steps);
      if (!skipLastRest || step.until.kind !== 'count' || step.steps.length < 2)
        return [{ ...plain, steps: inner }];
      const reps = step.until.reps;
      const last = inner.slice(0, -1).map((s) => renewed(s, `${step.id}.last.`));
      return reps > 1
        ? [{ ...plain, until: { kind: 'count', reps: reps - 1 }, steps: inner }, ...last]
        : last;
    });
  return { ...workout, steps: walk(workout.steps) };
}

const renewed = (step: WorkoutStep, prefix: string): WorkoutStep =>
  step.kind === 'interval'
    ? { ...step, id: prefix + step.id }
    : { ...step, id: prefix + step.id, steps: step.steps.map((s) => renewed(s, prefix)) };
