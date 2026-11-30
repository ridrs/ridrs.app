// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import { drivetrainSchema, shiftingSystemOf } from './equipment.ts';

const di2Map = {
  mode: 'semi-synchro',
  semiSynchroCompensation: 2,
  fullSynchro: { toLarge: { fromRear: 7, toRear: 5 }, toSmall: { fromRear: 2, toRear: 4 } },
} as const;

const drivetrain = (shifting: unknown) => ({
  id: 'shimano-di2-2x12',
  chainrings: [34, 50],
  sprockets: [34, 30, 27, 24, 21, 19, 17, 15, 14, 13, 12, 11],
  shifting,
  startGear: { front: 1, rear: 7 },
});

describe('the shifting of a drivetrain', () => {
  it('names its system', () => {
    const parsed = drivetrainSchema.parse(drivetrain({ system: 'shimano-di2', ...di2Map }));
    expect(shiftingSystemOf(parsed.shifting)).toBe('shimano-di2');
  });

  it('reads a shift map from before drivetrains named their system as a Di2, unchanged', () => {
    const recorded = drivetrain(di2Map);
    const parsed = drivetrainSchema.parse(recorded);
    expect(parsed).toEqual(recorded);
    expect(shiftingSystemOf(parsed.shifting)).toBe('shimano-di2');
  });

  it('rejects a system it does not know', () => {
    expect(drivetrainSchema.safeParse(drivetrain({ system: 'unknown', ...di2Map })).success).toBe(
      false,
    );
  });

  it('keeps a single-speed to one chainring and one sprocket', () => {
    const single = {
      ...drivetrain({ system: 'none' }),
      chainrings: [48],
      sprockets: [17],
      startGear: { front: 1, rear: 1 },
    };
    expect(drivetrainSchema.safeParse(single).success).toBe(true);
    expect(drivetrainSchema.safeParse({ ...single, sprockets: [17, 16] }).success).toBe(false);
  });

  it("runs SRAM AXS sequential mode through a sequence of the drivetrain's gears", () => {
    const axs = (sequence: unknown) =>
      drivetrain({
        system: 'sram-axs',
        mode: 'sequential',
        compensation: 1,
        paddleWindow: 75,
        sequence,
      });
    expect(
      drivetrainSchema.safeParse(
        axs([
          { front: 1, rear: 1 },
          { front: 2, rear: 4 },
        ]),
      ).success,
    ).toBe(true);
    expect(drivetrainSchema.safeParse(axs([])).success).toBe(false);
    expect(
      drivetrainSchema.safeParse(
        axs([
          { front: 1, rear: 1 },
          { front: 3, rear: 4 },
        ]),
      ).success,
    ).toBe(false);
  });
});
