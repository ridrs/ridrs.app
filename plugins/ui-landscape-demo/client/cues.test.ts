// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { cueAt, TRAINER_TEST_CUES } from './cues.ts';

describe('cueAt', () => {
  it('tells the instruction of the stretch and the next one within 300 m', () => {
    expect(cueAt(TRAINER_TEST_CUES, 0)).toEqual({ current: 'warmUp', next: undefined });
    expect(cueAt(TRAINER_TEST_CUES, 400)).toEqual({
      current: 'warmUp',
      next: { cue: 'flat50x17', in: 200 },
    });
    expect(cueAt(TRAINER_TEST_CUES, 10_500)).toEqual({ current: 'coast', next: undefined });
  });

  it('ends with the last instruction for ever, and has none without cues', () => {
    expect(cueAt(TRAINER_TEST_CUES, 20_000)).toEqual({ current: 'done', next: undefined });
    expect(cueAt([], 100)).toBeUndefined();
  });

  it('holds instructions in the order of the course', () => {
    const froms = TRAINER_TEST_CUES.map((cue) => cue.from);
    expect(froms).toEqual([...froms].sort((a, b) => a - b));
    expect(froms[0]).toBe(0);
  });
});
