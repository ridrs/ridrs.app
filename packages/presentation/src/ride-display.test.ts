// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { cardPicture, DARK_ZONES, LIGHT_ZONES, paletteSlot, zoneColour } from './index.ts';

describe('the shared ride display', () => {
  it('labels only the actual picture on the card as generated', () => {
    expect(cardPicture({ tile: 'small', thumbnail: 'large', generated: ['thumbnail'] })).toEqual({
      image: 'small',
      generated: false,
    });
    expect(cardPicture({ thumbnail: 'large', generated: ['thumbnail'] })).toEqual({
      image: 'large',
      generated: true,
    });
    expect(cardPicture({})).toEqual({ image: undefined, generated: false });
  });
  it('maps every zone in both themes and keeps the same dark ramp for the ride', () => {
    expect(LIGHT_ZONES.length).toBe(DARK_ZONES.length);
    for (let count = 1; count <= 12; count++) {
      for (let zone = 1; zone <= count; zone++) {
        const slot = paletteSlot(zone, count);
        expect(LIGHT_ZONES[slot]).toMatch(/^#[a-f0-9]{6}$/);
        expect(zoneColour(zone, count)).toBe(DARK_ZONES[slot]);
      }
    }
    expect([1, 2, 3, 4, 5, 6, 7].map((zone) => paletteSlot(zone, 7))).toEqual([
      0, 2, 3, 5, 6, 8, 9,
    ]);
  });
});
