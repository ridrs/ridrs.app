// SPDX-License-Identifier: AGPL-3.0-or-later

import type { LibraryWorkout } from '@ridrs/contracts';
import { findTraining, session } from '@ridrs/ui-selection';
import { describe, expect, it } from 'vitest';

const workout = (id: string, minutes?: number, focus?: string): LibraryWorkout =>
  ({
    id,
    name: id,
    sport: 'ride',
    steps: [],
    ...(minutes === undefined ? {} : { durationSeconds: minutes * 60 }),
    ...(focus === undefined
      ? {}
      : {
          workout: {
            format: 'ridrs-workout',
            version: 1,
            id,
            name: id,
            sport: 'ride',
            focus,
            source: { kind: 'builtin' },
            steps: [],
          },
        }),
  }) as LibraryWorkout;

describe('the Training catalogue', () => {
  it('accepts both limits of a duration range and excludes unknown durations', () => {
    const items = [20, 30, 31, 60, 75, 90, 91, 240, undefined].map((n) =>
      session('ridrs', workout(String(n), n)),
    );
    const found = findTraining(items, '', { minutes: { from: 30, to: 60 } });
    expect(found.map((item) => item.name)).toEqual(['60', '31', '30']);
    expect(findTraining(items, '', {})).toHaveLength(items.length);
  });

  it('narrows by provider, focus and duration together, including identical workout ids across providers', () => {
    const first = session('ridrs', workout('a', 45, 'tempo'));
    const second = session('intervals.icu', workout('a', 45, 'tempo'));
    const items = [first, second];
    expect(
      findTraining(items, '', { provider: 'ridrs', goal: 'tempo', minutes: { to: 60 } }),
    ).toEqual([first]);
    expect(findTraining(items, '', { provider: 'intervals.icu' })).toEqual([second]);
    expect(findTraining(items, '', { goal: 'vo2max' })).toEqual([]);
    expect(findTraining(items, '', { minutes: { from: 60 } })).toEqual([]);
  });

  it('keeps an unknown focus or length only if unconstrained', () => {
    const items = [session('intervals.icu', workout('b'))];
    expect(findTraining(items, '', {})).toEqual(items);
    expect(findTraining(items, '', { goal: 'tempo' })).toEqual([]);
    expect(findTraining(items, '', { minutes: { to: 30 } })).toEqual([]);
  });
});
