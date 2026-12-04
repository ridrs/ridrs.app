// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { placeBounds, scaleDomain } from './zone-scale.tsx';

describe('the zone scale', () => {
  it('starts power at 0 W and leaves room for the open last zone', () => {
    const { low, high } = scaleDomain([137, 187, 225, 262, 300, 375], true);
    expect(low).toBe(0);
    expect(high).toBeGreaterThan(375);
  });

  it('starts heart rate a little under the end of zone 1', () => {
    const { low, high } = scaleDomain([137, 152, 159, 169, 175, 180], false);
    expect(low).toBeLessThan(137);
    expect(low).toBeGreaterThan(90);
    expect(high).toBeGreaterThan(180);
  });

  it('puts each field under its handle and pushes close ones apart', () => {
    expect(placeBounds([100, 300], 600, 80, 6)).toEqual([60, 260]);
    // Two handles 20 px apart: the fields sit side by side, centred around them as far as they can.
    expect(placeBounds([300, 320], 600, 80, 6)).toEqual([227, 313]);
    // Never past the edges.
    expect(placeBounds([5, 595], 600, 80, 6)).toEqual([0, 520]);
  });

  it('gives up when the fields do not fit side by side, or nothing is measured', () => {
    expect(placeBounds([50, 100, 150, 200], 300, 80, 6)).toBeUndefined();
    expect(placeBounds([50], 0, 80, 6)).toBeUndefined();
  });
});
