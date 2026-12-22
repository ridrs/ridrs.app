// SPDX-License-Identifier: AGPL-3.0-or-later

import { type Drivetrain, type ShiftMode, shiftingSystemOf } from '@ridrs/contracts';
import { describe, expect, it } from 'vitest';
import {
  drivetrainRatios,
  type GearPosition,
  ratioAt,
  type Side,
  shiftDrivetrain,
  shiftOfPaddles,
  shiftOfPress,
  teethAt,
} from './drivetrain.ts';

/** Shimano Di2 2 × 12, 50-34 / 11-34, with the shift map found for ADR 0060. */
const di2 = (mode: ShiftMode): Drivetrain => ({
  id: 'shimano-di2-2x12',
  chainrings: [34, 50],
  sprockets: [34, 30, 27, 24, 21, 19, 17, 15, 14, 13, 12, 11],
  shifting: {
    system: 'shimano-di2',
    mode,
    semiSynchroCompensation: 2,
    fullSynchro: { toLarge: { fromRear: 7, toRear: 5 }, toSmall: { fromRear: 2, toRear: 4 } },
  },
  startGear: { front: 1, rear: 7 },
});

const teeth = (drivetrain: Drivetrain, at: GearPosition) => {
  const { chainring, sprocket } = teethAt(drivetrain, at);
  return `${chainring} × ${sprocket}`;
};

/** Applies the shifts in order and gives the teeth after each. */
function ride(drivetrain: Drivetrain, shifts: readonly string[]): string[] {
  let at: GearPosition = drivetrain.startGear;
  return shifts.map((shift) => {
    const [side, direction] = shift.split(' ') as [Side | 'both', 'harder' | 'easier'];
    const asked =
      side === 'both'
        ? shiftOfPaddles(drivetrain, new Set(['left', 'right']))
        : shiftingSystemOf(drivetrain.shifting) === 'sram-axs'
          ? shiftOfPaddles(drivetrain, new Set([side]))
          : shiftOfPress(drivetrain, side, direction);
    at = asked ? shiftDrivetrain(drivetrain, at, asked) : at;
    return teeth(drivetrain, at);
  });
}

/**
 * The same Di2 as it was handed over before drivetrains named their system (ADR 0060): recordings
 * made since then hold this shape and must shift exactly as the named one.
 */
const legacyDi2 = (mode: ShiftMode): Drivetrain => {
  const { system: _, ...shiftMap } = di2(mode).shifting as { system: string } & Record<
    string,
    unknown
  >;
  return { ...di2(mode), shifting: shiftMap as Drivetrain['shifting'] };
};

it('the shift map from before drivetrains named their system has no system', () => {
  expect('system' in legacyDi2('full-synchro').shifting).toBe(false);
  expect(shiftingSystemOf(legacyDi2('full-synchro').shifting)).toBe('shimano-di2');
});

describe.each([
  ['named shimano-di2', di2],
  ['from before drivetrains named their system', legacyDi2],
])('a Di2 shift map %s', (_, of) => {
  describe('manual', () => {
    const manual = of('manual');

    it('moves each derailleur with its own shifter', () => {
      expect(
        ride(manual, [
          'right harder',
          'right harder',
          'left harder',
          'right easier',
          'left easier',
        ]),
      ).toEqual(['34 × 15', '34 × 14', '50 × 14', '50 × 15', '34 × 15']);
    });

    it('stops at the ends of each derailleur, and every combination can be reached', () => {
      expect(ride(manual, Array(12).fill('right harder')).at(-1)).toBe('34 × 11');
      expect(ride(manual, Array(14).fill('right easier')).at(-1)).toBe('34 × 34');
      expect(ride(manual, ['left harder', 'left harder', 'left harder']).at(-1)).toBe('50 × 17');
      expect(ride(manual, ['left easier']).at(-1)).toBe('34 × 17');
    });
  });

  describe('semi-synchro', () => {
    const semi = of('semi-synchro');

    it('compensates a front shift with two sprockets the other way', () => {
      expect(ride(semi, ['left harder', 'left easier'])).toEqual(['50 × 21', '34 × 17']);
    });

    it('keeps the rear within the cassette while compensating', () => {
      const down = ride(semi, [...Array(6).fill('right easier'), 'left harder']);
      expect(down.at(-1)).toBe('50 × 34');
      const up = ride(semi, [...Array(5).fill('right harder'), 'left harder', 'left easier']);
      expect(up.slice(-2)).toEqual(['50 × 13', '34 × 11']);
    });

    it('leaves the rear shifter alone', () => {
      expect(ride(semi, ['right harder'])).toEqual(['34 × 15']);
    });
  });

  describe('full synchro', () => {
    const full = of('full-synchro');

    it('switches to the large chainring when shifting harder from the 7th sprocket', () => {
      expect(ride(full, ['right harder', 'right easier'])).toEqual(['50 × 21', '50 × 24']);
    });

    it('switches to the small chainring when shifting easier from the 2nd sprocket', () => {
      const shifts = [
        'right harder',
        'right easier',
        'right easier',
        'right easier',
        'right easier',
      ];
      expect(ride(full, shifts)).toEqual(['50 × 21', '50 × 24', '50 × 27', '50 × 30', '34 × 24']);
    });

    it('runs through the whole range with the right shifter alone', () => {
      expect(ride(full, Array(12).fill('right harder')).at(-1)).toBe('50 × 11');
      expect(ride(full, Array(20).fill('right easier')).at(-1)).toBe('34 × 34');
    });

    it('shifts the front with the left shifter, compensated as in semi-synchro', () => {
      expect(ride(full, ['left harder'])).toEqual(['50 × 21']);
    });
  });
});

describe('ratios', () => {
  it('lists every combination once, easiest first', () => {
    const ratios = drivetrainRatios(di2('manual'));
    expect(ratios).toHaveLength(24);
    expect(ratios[0]).toBe(34 / 34);
    expect(ratios.at(-1)).toBe(50 / 11);
    expect([...ratios].sort((a, b) => a - b)).toEqual(ratios);
    expect(ratios).toContain(ratioAt(di2('manual'), { front: 2, rear: 5 }));
  });
});

/** SRAM AXS 2 × 12, 48-35 / 10-33, with a test compensation and sequence. */
const axs = (mode: 'manual' | 'compensating' | 'sequential'): Drivetrain => ({
  id: 'test-sram-axs-2x12',
  chainrings: [35, 48],
  sprockets: [33, 28, 24, 21, 19, 17, 15, 14, 13, 12, 11, 10],
  shifting: {
    system: 'sram-axs',
    mode,
    compensation: 1,
    paddleWindow: 75,
    sequence: [
      ...[1, 2, 3, 4, 5, 6].map((rear) => ({ front: 1, rear })),
      ...[4, 5, 6, 7, 8, 9, 10, 11, 12].map((rear) => ({ front: 2, rear })),
    ],
  },
  startGear: { front: 1, rear: 6 },
});

describe('SRAM AXS', () => {
  it('shifts the rear with one paddle, whichever button of it, and switches the chainring with both', () => {
    expect(
      ride(axs('manual'), [
        'right harder',
        'left harder',
        'left easier',
        'both harder',
        'both easier',
      ]),
    ).toEqual(['35 × 15', '35 × 17', '35 × 19', '48 × 19', '35 × 19']);
  });

  it('compensates a front shift in compensating mode', () => {
    expect(ride(axs('compensating'), ['both harder', 'both harder'])).toEqual([
      '48 × 19',
      '35 × 17',
    ]);
  });

  it('runs through the sequence by ratio in sequential mode, and stops at its ends', () => {
    expect(
      ride(axs('sequential'), ['right harder', 'right harder', 'left easier', 'left easier']),
    ).toEqual(['48 × 21', '48 × 19', '48 × 21', '35 × 17']);
    expect(ride(axs('sequential'), Array(20).fill('right harder')).at(-1)).toBe('48 × 10');
    expect(ride(axs('sequential'), Array(20).fill('left easier')).at(-1)).toBe('35 × 33');
  });

  it('continues the sequence from a gear outside it', () => {
    const outside = { ...axs('sequential'), startGear: { front: 2, rear: 1 } }; // 48 × 33, 1.45
    expect(ride(outside, ['right harder'])).toEqual(['35 × 24']); // 1.458, the next ratio above
  });

  it('does nothing with both paddles on one chainring', () => {
    const one: Drivetrain = { ...axs('manual'), chainrings: [46] };
    expect(ride(one, ['both harder', 'right harder'])).toEqual(['46 × 17', '46 × 15']);
  });
});

describe('one chainring', () => {
  it('shifts the rear with both controls', () => {
    const grx: Drivetrain = { ...di2('manual'), chainrings: [40] };
    expect(ride(grx, ['left harder', 'right easier', 'right easier'])).toEqual([
      '40 × 15',
      '40 × 17',
      '40 × 19',
    ]);
  });
});

describe('Campagnolo', () => {
  it('moves the front with the left control and the rear with the right one', () => {
    const srw: Drivetrain = {
      id: 'test-campagnolo-srw',
      chainrings: [32, 48],
      sprockets: [29, 26, 23, 20, 18, 16, 15, 14, 13, 12, 11, 10],
      shifting: { system: 'campagnolo-wireless', mode: 'manual' },
      startGear: { front: 1, rear: 5 },
    };
    expect(ride(srw, ['left harder', 'right harder'])).toEqual(['48 × 18', '48 × 16']);
  });
});

describe('a single-speed', () => {
  it('never shifts', () => {
    const fixed: Drivetrain = {
      id: 'test-single-speed',
      chainrings: [48],
      sprockets: [17],
      shifting: { system: 'none' },
      startGear: { front: 1, rear: 1 },
    };
    expect(ride(fixed, ['right harder', 'left easier'])).toEqual(['48 × 17', '48 × 17']);
    expect(
      shiftDrivetrain(fixed, fixed.startGear, { derailleur: 'rear', direction: 'harder' }),
    ).toBe(fixed.startGear);
  });
});
