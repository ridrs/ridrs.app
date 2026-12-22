// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import {
  type BicycleDocument,
  DEFAULT_BICYCLE,
  gearRange,
  modesOf,
  SPECIFICATIONS,
} from './bicycle.ts';
import {
  bandOf,
  CLIMBING_CADENCE,
  DOUBLED_GEAR,
  distinctGears,
  gearSteps,
  gearSuitability,
  RANGE_SCALE,
  STEPS_SCALE,
  scalePosition,
  speedAt,
  steepestGradient,
} from './suitability.ts';

const bike = (change: Partial<BicycleDocument>): BicycleDocument => ({
  ...DEFAULT_BICYCLE,
  ...change,
});

describe('the distinct gears', () => {
  it('are every sprocket with one chainring, easiest first', () => {
    const grx = bike({ groupset: 'shimano-grx-di2-1x12', chainrings: '40', cassette: '10-45' });
    expect(distinctGears(grx)).toHaveLength(12);
  });

  it('count a gear less than 5 % from the last one once', () => {
    const ratios = distinctGears(DEFAULT_BICYCLE).map((g) => g.ratio);
    expect(ratios).toHaveLength(17);
    expect(ratios.every((r, i) => i === 0 || r / (ratios[i - 1] ?? 1) - 1 >= DOUBLED_GEAR)).toBe(
      true,
    );
  });

  it('do not depend on the shifting mode', () => {
    for (const shiftMode of ['manual', 'semi-synchro', 'full-synchro'] as const) {
      expect(gearSuitability(bike({ shiftMode }), {}).steps).toEqual(
        gearSuitability(DEFAULT_BICYCLE, {}).steps,
      );
    }
  });

  it('reach from the easiest to the hardest gear for every groupset and option', () => {
    for (const spec of SPECIFICATIONS) {
      if (!('chainringOptions' in spec)) continue;
      for (const chainrings of spec.chainringOptions.options) {
        for (const cassette of spec.cassetteOptions.options) {
          for (const shiftMode of modesOf(spec)) {
            const document = bike({
              groupset: spec.id,
              chainrings: chainrings.id,
              cassette: cassette.id,
              shiftMode,
            });
            const ratios = distinctGears(document).map((g) => g.ratio);
            const { easiest, hardest } = gearRange(document);
            expect(ratios[0]).toBe(easiest);
            expect(Math.max(...ratios)).toBe(hardest);
          }
        }
      }
    }
  });
});

describe('the gear steps', () => {
  it('mark a step of at least 1.5 times the median as large', () => {
    const steps = gearSteps(
      bike({ groupset: 'sram-eagle-axs-1x12', chainrings: '32', cassette: '10-52' }),
    );
    const median =
      [...steps.map((s) => s.step)].sort((a, b) => a - b)[Math.floor(steps.length / 2)] ?? 0;
    for (const s of steps) expect(s.large).toBe(s.step >= 1.5 * median);
  });

  it('are none on a single-speed', () => {
    expect(gearSteps(bike({ groupset: 'single-speed', chainrings: '48', cassette: '17' }))).toEqual(
      [],
    );
  });
});

describe('the physics', () => {
  it('turns cadence and ratio into speed over the rolling circumference', () => {
    expect(speedAt(90, 50 / 11) * 3.6).toBeCloseTo(51.67, 2);
  });

  it('finds the gradient on which the power holds the speed', () => {
    // 250 W, 82 kg, 2.456 m/s: (250 − aero) / (v m g) − Crr ≈ 0.122
    const speed = speedAt(CLIMBING_CADENCE, 1);
    const gradient = steepestGradient(250, 82, speed);
    const angle = Math.atan(gradient);
    const power =
      speed * 82 * 9.81 * (Math.sin(angle) + 0.004 * Math.cos(angle)) +
      0.5 * 1.225 * 0.32 * speed ** 3;
    expect(power).toBeCloseTo(250, 6);
    expect(gradient).toBeCloseTo(0.122, 3);
  });

  it('gives no gradient for a power that does not hold the speed on the flat', () => {
    expect(steepestGradient(5, 82, 10)).toBe(0);
  });
});

describe('the gear suitability', () => {
  it('measures the default drivetrain', () => {
    const s = gearSuitability(DEFAULT_BICYCLE, { ftp: 250, weight: 72 });
    expect(s.range.percent).toBeCloseTo(454.5, 1);
    expect(s.topSpeed.speed * 3.6).toBeCloseTo(51.67, 2);
    expect(s.climbing.gradient).toBeCloseTo(0.122, 3);
    expect(s.climbing.wattsPerKilogram).toBeCloseTo(3.47, 2);
    expect(s.steps.median).toBeCloseTo(0.095, 3);
    expect(s.steps.largest).toBeCloseTo(0.143, 3);
  });

  it('keeps the gearing apart from the rider: only climbing changes with the rider', () => {
    const light = gearSuitability(DEFAULT_BICYCLE, { ftp: 250, weight: 60 });
    const heavy = gearSuitability(DEFAULT_BICYCLE, { ftp: 250, weight: 90 });
    expect(light.range).toEqual(heavy.range);
    expect(light.steps).toEqual(heavy.steps);
    expect(light.topSpeed).toEqual(heavy.topSpeed);
    expect(light.climbing.gradient).toBeGreaterThan(heavy.climbing.gradient ?? 1);
  });

  it('counts the bicycle in the climbing mass', () => {
    const light = gearSuitability(bike({ mass: 7 }), { ftp: 250, weight: 72 });
    const heavy = gearSuitability(bike({ mass: 14 }), { ftp: 250, weight: 72 });
    expect(light.climbing.gradient).toBeGreaterThan(heavy.climbing.gradient ?? 1);
  });

  it('names what the profile lacks and gives no gradient without it', () => {
    const s = gearSuitability(DEFAULT_BICYCLE, { weight: 72 });
    expect(s.climbing.missing).toEqual(['ftp']);
    expect(s.climbing.gradient).toBeUndefined();
    expect(gearSuitability(DEFAULT_BICYCLE, {}).climbing.missing).toEqual(['ftp', 'weight']);
  });

  it('does not reward the number of sprockets alone', () => {
    // 13 sprockets with large jumps rate coarser than 12 with small ones.
    const ekar = gearSuitability(
      bike({ groupset: 'campagnolo-ekar-1x13', chainrings: '40', cassette: '9-42' }),
      {},
    );
    const road = gearSuitability(
      bike({
        groupset: 'campagnolo-super-record-wireless-2x12',
        chainrings: '50-34',
        cassette: '10-25',
      }),
      {},
    );
    expect(scalePosition(ekar.steps.median, STEPS_SCALE)).toBeLessThan(
      scalePosition(road.steps.median, STEPS_SCALE),
    );
  });
});

describe('the scales', () => {
  it('place a value between the ends, clamped, also on a falling scale', () => {
    expect(scalePosition(375, RANGE_SCALE)).toBeCloseTo(0.5, 10);
    expect(scalePosition(100, RANGE_SCALE)).toBe(0);
    expect(scalePosition(900, RANGE_SCALE)).toBe(1);
    expect(scalePosition(0.13, STEPS_SCALE)).toBeCloseTo(0.5, 10);
  });

  it('split into thirds for the assessment', () => {
    expect([0, 0.33, 0.34, 0.66, 0.67, 1].map(bandOf)).toEqual([
      'low',
      'low',
      'middle',
      'middle',
      'high',
      'high',
    ]);
  });
});
