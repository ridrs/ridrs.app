// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BICYCLE,
  drivetrainChanged,
  gearRange,
  groupsetName,
  groupsetsOf,
  MAKES,
  modesOf,
  resolveBicycle,
  SPECIFICATIONS,
  specificationOf,
  withDefaultDrivetrain,
  withDrivetrain,
  withEditedDrivetrain,
} from './bicycle.ts';

const ascending = (teeth: readonly number[]) =>
  teeth.every((t, i) => i === 0 || t > (teeth[i - 1] ?? 0));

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
              expect(
                'mode' in bicycle.drivetrain.shifting ? bicycle.drivetrain.shifting.mode : 'manual',
              ).toBe(shiftMode);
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
    expect(
      resolveBicycle({ ...single, chainrings: '44', cassette: '15' }).drivetrain,
    ).toMatchObject({
      chainrings: [44],
      sprockets: [15],
      startGear: { front: 1, rear: 1 },
    });
    expect(resolveBicycle({ ...single, chainrings: '70', cassette: 'x' }).drivetrain).toMatchObject(
      {
        chainrings: [48],
        sprockets: [17],
      },
    );
  });
});

describe('SRAM AXS sequential', () => {
  it("runs the small chainring below the large chainring's second cog, then the large one", () => {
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

describe('choosing a drivetrain (brief 19, G8)', () => {
  it('offers the makes and their groupsets in the order of the files', () => {
    expect(MAKES).toEqual(['Shimano', 'SRAM', 'Campagnolo', 'Single-speed']);
    expect(groupsetsOf('SRAM').map(groupsetName)).toEqual([
      'AXS 2 × 12',
      'XPLR AXS 1 × 13',
      'Eagle AXS 1 × 12',
    ]);
  });

  it('moves the start gear to the gear of the nearest ratio, the first one on a tie', () => {
    // 34 × 17 is 2.00; SRAM 48-35 / 10-33 has 48 × 24, exactly 2.00.
    const sram = withDrivetrain(DEFAULT_BICYCLE, { groupset: 'sram-axs-2x12' });
    expect(sram).toMatchObject({
      chainrings: '48-35',
      cassette: '10-33',
      startGear: { front: 2, rear: 3 },
    });
    // 48 × 24 = 2.00 on a single-speed of 28-60 × 11-24 stays the default 48 × 17 (one gear).
    const single = withDrivetrain(sram, { groupset: 'single-speed' });
    expect(single).toMatchObject({
      chainrings: '48',
      cassette: '17',
      startGear: { front: 1, rear: 1 },
    });
    // Back to the Di2: 48 × 17 = 2.82 is nearest to 50 × 17 (2.94) … or 34 × 12 (2.83).
    expect(withDrivetrain(single, { groupset: 'shimano-di2-2x12' }).startGear).toEqual({
      front: 1,
      rear: 11,
    });
  });

  it('keeps a shifting mode the new groupset has and makes another one manual', () => {
    const synchro = { ...DEFAULT_BICYCLE, shiftMode: 'full-synchro' as const };
    expect(withDrivetrain(synchro, { cassette: '11-30' }).shiftMode).toBe('full-synchro');
    expect(withDrivetrain(synchro, { groupset: 'sram-axs-2x12' }).shiftMode).toBe('manual');
  });

  it('counts the distinct ratios and gives the easiest and the hardest', () => {
    expect(
      gearRange({
        ...DEFAULT_BICYCLE,
        groupset: 'sram-xplr-axs-1x13',
        chainrings: '38',
        cassette: '10-46',
      }),
    ).toEqual({
      count: 13,
      easiest: 38 / 46,
      hardest: 3.8,
    });
    expect(specificationOf('nothing').id).toBe('shimano-di2-2x12');
  });
});

describe('the drivetrain editor (ADR 0127)', () => {
  const axs = {
    ...withDrivetrain(DEFAULT_BICYCLE, { groupset: 'sram-axs-2x12' }),
    name: 'Gravel',
    mass: 9,
    shiftMode: 'sequential' as const,
  };

  it('resets the drivetrain to the default one in manual, and keeps the name and the weight', () => {
    const reset = withDefaultDrivetrain(axs);
    expect(reset).toMatchObject({
      name: 'Gravel',
      mass: 9,
      groupset: DEFAULT_BICYCLE.groupset,
      chainrings: DEFAULT_BICYCLE.chainrings,
      cassette: DEFAULT_BICYCLE.cassette,
      shiftMode: 'manual',
    });
    expect(drivetrainChanged(reset, DEFAULT_BICYCLE)).toBe(false);
    expect(drivetrainChanged(axs, DEFAULT_BICYCLE)).toBe(true);
  });

  it("saves the draft's drivetrain onto the kept document, its start gear only with other teeth", () => {
    const kept = { ...DEFAULT_BICYCLE, mass: 12, startGear: { front: 2, rear: 4 } };
    const modeOnly = withEditedDrivetrain(kept, { ...DEFAULT_BICYCLE, shiftMode: 'semi-synchro' });
    expect(modeOnly).toEqual({ ...kept, shiftMode: 'semi-synchro' });
    const other = withEditedDrivetrain(kept, { ...axs, mass: 5 });
    expect(other).toEqual({
      ...kept,
      groupset: 'sram-axs-2x12',
      chainrings: '48-35',
      cassette: '10-33',
      shiftMode: 'sequential',
      startGear: axs.startGear,
    });
  });
});

describe('holding a shift button (stage 5)', () => {
  const resolved = (groupset: string) =>
    resolveBicycle({ ...DEFAULT_BICYCLE, groupset }).drivetrain;

  it('hands every shifting groupset its multi-shift, and a single-speed none', () => {
    for (const spec of SPECIFICATIONS) {
      expect('multiShift' in resolved(spec.id), spec.id).toBe(spec.shifting.system !== 'none');
    }
  });

  it('takes the found values and the marked assumptions from the files', () => {
    expect(resolved('campagnolo-ekar-1x13').multiShift?.maximum).toEqual({ harder: 1, easier: 3 });
    expect(resolved('sram-axs-2x12').multiShift).toEqual({
      startDelay: 400,
      interval: 275,
      maximum: { harder: null, easier: null },
    });
    expect(resolved('sram-axs-2x12').shifting).toMatchObject({ paddleWindow: 75 });
    expect(resolved('shimano-di2-2x12').multiShift).toMatchObject({
      startDelay: 500,
      interval: 300,
    });
  });
});
