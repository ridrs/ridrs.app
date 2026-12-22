// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { demoCourseOffer, trainerTestCourseOffer } from './offer.ts';

describe('demoCourseOffer', () => {
  it('describes the demo course up to where it stays flat', () => {
    const offer = demoCourseOffer();
    expect(offer).toMatchObject({
      distance: 4500,
      ascent: 50,
      world: { landscape: 'ui-landscape-demo/landscape' },
    });
    // 2 km flat, 1 km at 5 %, 500 m flat, 1 km at −5 %.
    expect(offer.sparkline?.[8]).toBe(0);
    expect(offer.sparkline?.[12]).toBe(50);
    expect(offer.sparkline?.[14]).toBe(50);
    expect(offer.sparkline?.at(-1)).toBe(0);
  });
});

describe('trainerTestCourseOffer', () => {
  it('describes the trainer test course with its own landscape', () => {
    const offer = trainerTestCourseOffer();
    expect(offer).toMatchObject({
      id: 'ui-landscape-demo/trainer-test-course',
      title: 'Trainer test course',
      distance: 15500,
      world: { landscape: 'ui-landscape-demo/landscape', route: 'trainer-test' },
    });
    // 3 km flat, 2 km at 6 % (+120 m), 500 m flat, then the descents and the kicker.
    expect(offer.sparkline?.[12]).toBe(0);
    expect(offer.sparkline?.[20]).toBe(120);
    expect(offer.sparkline?.[22]).toBe(120);
    expect(offer.ascent).toBe(200);
  });
});
