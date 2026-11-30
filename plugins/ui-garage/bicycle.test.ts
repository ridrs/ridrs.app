// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { DEFAULT_BICYCLE, modesOf, resolveBicycle, SPECIFICATIONS } from './bicycle.ts';

const ascending = (teeth: readonly number[]) => teeth.every((t, i) => i === 0 || t > (teeth[i - 1] ?? 0));

describe('the specification files (brief 19)', () => {
  it('have unique ids', () => {
    const ids = SPECIFICATIONS.map((spec) => spec.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  for (const spec of SPECIFICATIONS) {
    if (!('chainringOptions' in spec)) {
      continue;
    }
    describe(spec.id, () => {
      it('orders the chainrings smallest first and the sprockets largest first, with unique option ids', () => {
        for (const options of [spec.chainringOptions, spec.cassetteOptions]) {
          const ids = options.options.map((option) => option.id);
          expect(new Set(ids).size).toBe(ids.length);
        }
        for (const option of spec.chainringOptions.options) {
          expect(ascending(option.teeth), option.id).toBe(true);
        }
        for (const option of spec.cassetteOptions.options) {
          expect(ascending([...option.teeth].reverse()), option.id).toBe(true);
        }
      });

      it('resolves every combination of its options in every mode it has', () => {
        for (const chainrings of spec.chainringOptions.options) {
          for (const cassette of spec.cassetteOptions.options) {
            for (const shiftMode of modesOf(spec)) {
              const bicycle = resolveBicycle({
                ...DEFAULT_BICYCLE,
                groupset: spec.id,
                chainrings: chainrings.id,
                cassette: cassette.id,
                shiftMode,
              });
              expect(bicycle.drivetrain.chainrings).toEqual(chainrings.teeth);
              expect(bicycle.drivetrain.sprockets).toEqual(cassette.teeth);
              expect('mode' in bicycle.drivetrain.shifting ? bicycle.drivetrain.shifting.mode : 'manual').toBe(
                shiftMode,
              );
            }
          }
        }
      });
    });
  }
});

describe('a single-speed', () => {
  const single = { ...DEFAULT_BICYCLE, groupset: 'single-speed' };

  it('takes the teeth the rider sets within its range, else its default', () => {
    expect(resolveBicycle({ ...single, chainrings: '44', cassette: '15' }).drivetrain).toMatchObject({
      chainrings: [44],
      sprockets: [15],
      startGear: { front: 1, rear: 1 },
    });
    expect(resolveBicycle({ ...single, chainrings: '70', cassette: 'x' }).drivetrain).toMatchObject({
      chainrings: [48],
      sprockets: [17],
    });
  });
});

describe('SRAM AXS sequential', () => {
  it('runs the small chainring below the large chainring\'s second cog, then the large one', () => {
    const { shifting } = resolveBicycle({
      ...DEFAULT_BICYCLE,
      groupset: 'sram-axs-2x12',
      chainrings: '46-33',
      cassette: '10-33',
      shiftMode: 'sequential',
    }).drivetrain;
    expect('sequence' in shifting ? shifting.sequence : []).toEqual([
      ...[1, 2, 3, 4].map((rear) => ({ front: 1, rear })),
      ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((rear) => ({ front: 2, rear })),
    ]);
  });
});
