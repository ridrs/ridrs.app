// SPDX-License-Identifier: AGPL-3.0-or-later

/*
 * Instructions along a course: what the rider does on each stretch. The trainer test course
 * carries the hardware test of ADR 0135 and ADR 0136 as instructions at the right places, so that
 * a recording of the ride holds every situation the open questions need, at known distances.
 */

/** The instructions of the trainer test course; their texts are in the plugin's messages. */
export type CueId =
  | 'warmUp'
  | 'flat50x17'
  | 'flat50x11'
  | 'flat50x15'
  | 'spinUpLow'
  | 'sprintLow'
  | 'spinUpHigh'
  | 'sprintHigh'
  | 'climbAhead'
  | 'climb'
  | 'climbShift'
  | 'climbShiftBack'
  | 'crest'
  | 'descent3Start'
  | 'descent3Top'
  | 'descent3Mid'
  | 'descent3End'
  | 'descent5Push'
  | 'descent5Shift'
  | 'coastAhead'
  | 'coast'
  | 'resume'
  | 'kickerAhead'
  | 'kicker'
  | 'flatRecover'
  | 'coastDown'
  | 'resumeFlat'
  | 'lastDescent'
  | 'lastResume'
  | 'done';

/** An instruction from `from` m to the start of the next one; the last one holds for ever. */
export interface Cue {
  readonly from: number;
  readonly cue: CueId;
}

/** How far ahead the next instruction is announced. */
export const ANNOUNCE_AHEAD = 300;

/**
 * The trainer test course's instructions (its gradients: `TRAINER_TEST_COURSE`). The flat start
 * compares gears at equal power and spins up in a light and a heavy gear (inertia), the climb
 * shifts under load, the −3 % compares gears at equal power downhill (the coupling of the cadence
 * to the gear), the −5 % pushes downhill, the −8 % coasts and resumes in the top gear, the kicker
 * after it is the Amalfi transition, and the flat after it coasts down.
 */
export const TRAINER_TEST_CUES: readonly Cue[] = Object.freeze([
  { from: 0, cue: 'warmUp' },
  { from: 600, cue: 'flat50x17' },
  { from: 1200, cue: 'flat50x11' },
  { from: 1700, cue: 'flat50x15' },
  { from: 2200, cue: 'spinUpLow' },
  { from: 2400, cue: 'sprintLow' },
  { from: 2550, cue: 'spinUpHigh' },
  { from: 2750, cue: 'sprintHigh' },
  { from: 2900, cue: 'climbAhead' },
  { from: 3000, cue: 'climb' },
  { from: 4000, cue: 'climbShift' },
  { from: 4500, cue: 'climbShiftBack' },
  { from: 5000, cue: 'crest' },
  { from: 5500, cue: 'descent3Start' },
  { from: 6200, cue: 'descent3Top' },
  { from: 7200, cue: 'descent3Mid' },
  { from: 8100, cue: 'descent3End' },
  { from: 8500, cue: 'descent5Push' },
  { from: 9500, cue: 'descent5Shift' },
  { from: 10_300, cue: 'coastAhead' },
  { from: 10_500, cue: 'coast' },
  { from: 11_300, cue: 'resume' },
  { from: 11_900, cue: 'kickerAhead' },
  { from: 12_000, cue: 'kicker' },
  { from: 13_000, cue: 'flatRecover' },
  { from: 13_600, cue: 'coastDown' },
  { from: 14_300, cue: 'resumeFlat' },
  { from: 14_500, cue: 'lastDescent' },
  { from: 15_000, cue: 'lastResume' },
  { from: 15_500, cue: 'done' },
] satisfies Cue[]);

/** What the rider is told at `distance`: the current instruction and the next one if close. */
export interface CueNow {
  readonly current: CueId;
  readonly next: { readonly cue: CueId; readonly in: number } | undefined;
}

/** The instruction at `distance` m, and the next one when it starts within `ANNOUNCE_AHEAD` m. */
export function cueAt(cues: readonly Cue[], distance: number): CueNow | undefined {
  let index = -1;
  for (const [i, cue] of cues.entries()) {
    if (cue.from > distance) {
      break;
    }
    index = i;
  }
  const current = cues[Math.max(index, 0)];
  if (current === undefined) {
    return undefined;
  }
  const following = cues[index + 1];
  const ahead = following === undefined ? Number.POSITIVE_INFINITY : following.from - distance;
  return {
    current: current.cue,
    next:
      following !== undefined && ahead <= ANNOUNCE_AHEAD
        ? { cue: following.cue, in: Math.round(ahead) }
        : undefined,
  };
}
