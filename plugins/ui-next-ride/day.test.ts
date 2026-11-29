// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { localDate, nextLocalMidnight } from './day.ts';

describe('the day of the plan', () => {
  it('is the local date, and the next one begins at local midnight', () => {
    const evening = new Date(2026, 10, 4, 23, 59).getTime();
    expect(localDate(evening)).toBe('2026-11-04');
    expect(nextLocalMidnight(evening)).toBe(new Date(2026, 10, 5).getTime());
    expect(localDate(nextLocalMidnight(evening))).toBe('2026-11-05');
  });

  it('crosses the end of a month and a year', () => {
    expect(localDate(nextLocalMidnight(new Date(2026, 11, 31, 8).getTime()))).toBe('2027-01-01');
  });
});
