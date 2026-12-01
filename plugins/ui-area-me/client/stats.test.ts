// SPDX-License-Identifier: AGPL-3.0-or-later

import type { CompletedWorkout, DataSource } from '@ridrs/contracts';
import { describe, expect, it } from 'vitest';
import { formatTotalDuration, summarizeRides } from './stats.ts';

describe('Me ride statistics', () => {
  it('formats zero, sub-hour, decimal-hour and large riding totals', () => {
    expect(formatTotalDuration(0, 'en')).toBe('0 h');
    expect(formatTotalDuration(2700, 'en')).toBe('45 min');
    expect(formatTotalDuration(9000, 'en')).toBe('2.5 h');
    expect(formatTotalDuration(9000, 'de')).toBe('2,5 h');
    expect(formatTotalDuration(3600 * 4, 'en')).toBe('4 h');
    expect(formatTotalDuration(3600 * 142.4, 'en')).toBe('142 h');
  });

  it('deduplicates rides across providers and sums their riding time', () => {
    const histories = new Map<string, DataSource<{ readonly workouts: readonly CompletedWorkout[] }>>([
      [
        'ridrs',
        {
          provider: 'ridrs',
          label: 'ridrs',
          status: 'ready',
          writable: true,
          data: {
            workouts: [
              {
                id: 'run:1',
                date: '2026-11-01',
                startedAt: 1_000_000,
                name: 'Endurance',
                sport: 'virtual-ride',
                durationSeconds: 5400,
                externalId: 'run_1',
              },
            ],
          },
        },
      ],
      [
        'intervals.icu',
        {
          provider: 'intervals.icu',
          label: 'intervals.icu',
          status: 'ready',
          writable: true,
          data: {
            workouts: [
              {
                id: 'i1',
                date: '2026-11-01',
                startedAt: 1_000_000,
                name: 'Endurance',
                sport: 'virtual-ride',
                durationSeconds: 5400,
                externalId: 'run_1',
              },
              {
                id: 'i2',
                date: '2026-11-03',
                startedAt: 9_000_000,
                name: 'Sweet Spot',
                sport: 'ride',
                durationSeconds: 3600,
              },
            ],
          },
        },
      ],
    ]);

    expect(summarizeRides(histories, 'en')).toEqual({
      rides: '2',
      ridingTime: '2.5 h',
    });
  });
});
