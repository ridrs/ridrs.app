// SPDX-License-Identifier: AGPL-3.0-or-later

import { zoneColour } from '@ridrs/presentation';
import { defaultHeartRateZones } from '@ridrs/workout';
import { describe, expect, it } from 'vitest';
import {
  clock,
  HEART_RATE_BINS,
  heartRateZonesOf,
  histogram,
  POWER_BINS,
  performanceChart,
  powerZonesInWatts,
} from './dashboard-model.ts';

describe('histogram', () => {
  const zones = powerZonesInWatts(200, undefined) ?? [];
  const power = { binWidths: POWER_BINS, maxBins: 80, fromZero: true };

  it('bins the time at each value in 5 W, weighted by the time, with the maximum and the average', () => {
    const chart = histogram({ '160': 30, '163': 30, '201': 20 }, zones, power);
    expect(chart?.binWidth).toBe(5);
    expect(chart?.bars.map(({ from, to, seconds, zone }) => [from, to, seconds, zone])).toEqual([
      [160, 164, 60, 3],
      [200, 204, 20, 4],
    ]);
    expect(chart?.bars.map((bar) => bar.percent)).toEqual([75, 25]);
    expect(chart?.peakSeconds).toBe(60);
    expect(chart?.maximum).toBe(201);
    expect(chart?.average).toBeCloseTo((160 * 30 + 163 * 30 + 201 * 20) / 80);
  });

  it('lays the zones out at their own widths, any number of them, from 0 W past the last bound', () => {
    const chart = histogram({ '150': 10 }, zones, power);
    expect(chart?.min).toBe(0);
    expect(chart?.bands.map(({ zone, from, to }) => [zone, from, to])).toEqual([
      [1, 0, 110],
      [2, 110, 150],
      [3, 150, 180],
      [4, 180, 210],
      [5, 210, 240],
      [6, 240, 300],
      [7, 300, chart?.max],
    ]);
    expect(chart?.max).toBeGreaterThanOrEqual(340);
    expect(chart?.bands[1]?.colour).toBe(zoneColour(2, 7));
    const three = histogram({ '50': 1 }, [{ upTo: 100 }, { upTo: 200 }, {}], power);
    expect(three?.bands).toHaveLength(3);
  });

  it('keeps a reading above the zones on the axis, with evenly spaced round ticks', () => {
    const chart = histogram({ '150': 10, '612': 1 }, zones, power);
    expect(chart?.max).toBeGreaterThan(612);
    const ticks = chart?.ticks ?? [];
    const gaps = new Set(ticks.slice(1).map((tick, index) => tick - (ticks[index] ?? 0)));
    expect(gaps.size).toBe(1);
    expect(ticks[0]).toBe(0);
    expect(ticks.at(-1)).toBe(chart?.max);
  });

  it('widens the bins where 5 W would make too many to read', () => {
    expect(histogram({ '150': 10 }, zones, { ...power, maxBins: 40 })?.binWidth).toBe(10);
  });

  it('counts 0 W as a reading, and gives nothing without readings', () => {
    expect(histogram({ '0': 5 }, zones, power)?.bars).toEqual([
      { from: 0, to: 4, seconds: 5, percent: 100, zone: 1 },
    ]);
    expect(histogram({}, zones, power)).toBeUndefined();
  });

  it('starts the heart rate axis at a round number below the first zone, in 2 bpm bins', () => {
    const friel = heartRateZonesOf(undefined, 160) ?? [];
    const chart = histogram({ '140': 60 }, friel, {
      binWidths: HEART_RATE_BINS,
      maxBins: 80,
      fromZero: false,
    });
    expect(chart?.min).toBeGreaterThan(0);
    expect(chart?.min).toBeLessThanOrEqual(130 * 0.75);
    expect(chart?.bars).toEqual([{ from: 140, to: 141, seconds: 60, percent: 100, zone: 2 }]);
    expect(chart?.bands[0]?.from).toBe(chart?.min);
  });
});

describe('the zones of the athlete', () => {
  it('turns % FTP into watts and needs an FTP for it', () => {
    expect(powerZonesInWatts(undefined, undefined)).toBeUndefined();
    expect(powerZonesInWatts(200, [{ upTo: 50 }, {}])).toEqual([{ upTo: 100 }, {}]);
  });

  it("takes the athlete's heart rate zones, else Friel's of the LTHR", () => {
    expect(heartRateZonesOf(undefined, undefined)).toBeUndefined();
    expect(heartRateZonesOf([{ upTo: 120 }, {}], 160)).toEqual([{ upTo: 120 }, {}]);
    expect(heartRateZonesOf(undefined, 160)).toEqual(defaultHeartRateZones(160));
  });

  it('spreads the colours from cool to hot', () => {
    expect(zoneColour(1, 7)).toBe('#0a3aff');
    expect(zoneColour(7, 7)).toBe('#8b49fa');
  });
});

describe('clock', () => {
  it('shows minutes and seconds, and hours once there are some', () => {
    expect(clock(20_400)).toBe('0:20');
    expect(clock(3_723_000)).toBe('1:02:03');
  });
});

describe('performanceChart', () => {
  const box = { width: 500, height: 200 };

  it('breaks the lines where there is no reading and draws no target without one', () => {
    const chart = performanceChart(
      {
        bucketMs: 5000,
        power: [100, 200, null, 150],
        heartRate: [null, null, null, null],
        targetPower: [null, null, null, null],
      },
      box,
    );
    expect(chart.power.match(/M/g)).toHaveLength(2);
    expect(chart.heartRate).toBe('');
    expect(chart.targetPower).toBe('');
    expect(chart.targetArea).toBe('');
  });

  it('draws the target as steps and scales both axes to round numbers', () => {
    const chart = performanceChart(
      { bucketMs: 60_000, power: [180, 260], heartRate: [120, 150], targetPower: [200, 250] },
      box,
    );
    expect(chart.targetPower.match(/L/g)?.length).toBeGreaterThanOrEqual(3);
    expect(chart.wattTicks[0]?.label).toBe('0');
    expect(Number(chart.wattTicks.at(-1)?.label)).toBeGreaterThanOrEqual(260);
    expect(Number(chart.bpmTicks[0]?.label)).toBeLessThanOrEqual(110);
    expect(Number(chart.bpmTicks.at(-1)?.label)).toBeGreaterThanOrEqual(160);
    expect(chart.timeTicks.map((tick) => tick.label)).toEqual(['0:00', '1:00', '2:00']);
  });

  it('draws one bucket as a short line', () => {
    const chart = performanceChart(
      { bucketMs: 5000, power: [150], heartRate: [], targetPower: [] },
      box,
    );
    expect(chart.power).toContain('L');
  });
});
