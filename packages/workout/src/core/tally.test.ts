// SPDX-License-Identifier: AGPL-3.0-or-later

import { rideSummarySchema } from '@ridrs/contracts';
import { describe, expect, it } from 'vitest';
import { FIRST_BUCKET_MS, MAX_BUCKETS, RideTally } from './tally.ts';

const running = (sessionId = 's1') => {
  const tally = new RideTally(sessionId, 0);
  tally.setRunning(true, 0);
  return tally;
};

describe('RideTally', () => {
  it('counts the time at each power and the stats of a steady ride', () => {
    const tally = running();
    tally.setFtp(200);
    tally.setPower(150, 0);
    tally.setCadence(90, 0);
    tally.advance(60_000);
    const summary = tally.summary();
    expect(summary.rideTimeMs).toBe(60_000);
    expect(summary.powerSeconds).toEqual({ '150': 60 });
    expect(summary.averagePower).toBe(150);
    expect(summary.normalizedPower).toBeCloseTo(150);
    expect(summary.intensityFactor).toBeCloseTo(0.75);
    expect(summary.trainingLoad).toBeCloseTo((60 / 3600) * 0.75 ** 2 * 100);
    expect(summary.energy).toBeCloseTo(9 / (4.184 * 0.24));
    expect(summary.averageCadence).toBe(90);
    expect(rideSummarySchema.parse(summary)).toEqual(summary);
  });

  it('leaves out the time without a reading, but counts 0 W', () => {
    const tally = running();
    tally.setPower(200, 0);
    tally.setPower(undefined, 10_000);
    tally.setPower(0, 20_000);
    tally.advance(30_000);
    const summary = tally.summary();
    expect(summary.powerSeconds).toEqual({ '200': 10, '0': 10 });
    expect(summary.averagePower).toBe(100);
    expect(summary.series.power.slice(0, 6)).toEqual([200, 200, null, null, 0, 0]);
  });

  it('has no power, heart rate or cadence numbers without readings: absent, not 0', () => {
    const tally = running();
    tally.advance(10_000);
    const summary = tally.summary();
    expect(summary.averagePower).toBeUndefined();
    expect(summary.normalizedPower).toBeUndefined();
    expect(summary.energy).toBeUndefined();
    expect(summary.averageCadence).toBeUndefined();
    expect(summary.heartRateSeconds).toEqual({});
    expect(summary.series.heartRate).toEqual([null, null]);
  });

  it('does not count a pause', () => {
    const tally = running();
    tally.setHeartRate(140, 0);
    tally.setRunning(false, 10_000);
    tally.advance(70_000);
    tally.setRunning(true, 70_000);
    tally.advance(80_000);
    const summary = tally.summary();
    expect(summary.rideTimeMs).toBe(20_000);
    expect(summary.heartRateSeconds).toEqual({ '140': 20 });
  });

  it('keeps the target power that was set at the time, with gaps without one', () => {
    const tally = running();
    tally.setTargetPower(100, 0);
    tally.setTargetPower(undefined, FIRST_BUCKET_MS);
    tally.setTargetPower(250, 2 * FIRST_BUCKET_MS);
    tally.advance(3 * FIRST_BUCKET_MS);
    expect(tally.summary().series.targetPower).toEqual([100, null, 250]);
  });

  it('widens its buckets so that a long ride has no more than a few hundred', () => {
    const tally = running();
    tally.setPower(100, 0);
    tally.advance(4 * 3600_000);
    const { series } = tally.summary();
    expect(series.power.length).toBeLessThanOrEqual(MAX_BUCKETS);
    expect(series.power.length).toBeGreaterThan(MAX_BUCKETS / 4);
    expect(series.bucketMs % FIRST_BUCKET_MS).toBe(0);
    expect(series.power.every((value) => value === 100)).toBe(true);
  });

  it('adds up the climb from the road the ride covered', () => {
    const tally = running();
    tally.setRoad(0, 0);
    tally.setRoad(100, 0.05);
    tally.setRoad(200, -0.05);
    tally.setRoad(300, 0.1);
    const summary = tally.summary();
    expect(summary.distance).toBe(300);
    expect(summary.ascent).toBeCloseTo(
      100 * (0.05 / Math.sqrt(1.0025)) + 100 * (0.1 / Math.sqrt(1.01)),
    );
  });

  it('gives no IF or training load without an FTP', () => {
    const tally = running();
    tally.setPower(200, 0);
    tally.advance(60_000);
    expect(tally.summary().intensityFactor).toBeUndefined();
    expect(tally.summary().trainingLoad).toBeUndefined();
  });

  it('computes rolling peak powers for 5 s, 1 m, 5 m and 20 m without bridging sensor gaps', () => {
    const tally = running();
    // 10 s at 180 W, then a 5 s sprint at 480 W, then 45 s at 200 W -> 60 contiguous seconds.
    tally.setPower(180, 0);
    tally.setPower(480, 10_000);
    tally.setPower(200, 15_000);
    tally.advance(60_000);
    const first = tally.summary();
    expect(first.peakPower).toEqual({
      s5: 480,
      m1: (10 * 180 + 5 * 480 + 45 * 200) / 60,
    });
    expect(rideSummarySchema.parse(first)).toEqual(first);

    // A sensor dropout resets contiguous windows: two 4 s bursts around a gap give no higher 5 s peak.
    tally.setPower(undefined, 60_000);
    tally.setPower(700, 62_000);
    tally.setPower(undefined, 66_000);
    tally.setPower(700, 67_000);
    tally.advance(71_000);
    expect(tally.summary().peakPower?.s5).toBe(480);
  });

  it('computes aerobic decoupling (Pw:Hr drift) and target compliance', () => {
    const tally = running();
    tally.setTargetPower(200, 0);
    // First 60 s: 200 W at 140 bpm (EF = 200/140).
    tally.setPower(200, 0);
    tally.setHeartRate(140, 0);
    tally.advance(60_000);
    // Second 60 s: 196 W at 147 bpm (EF = 196/147) -> cardiac drift + target compliance 198/200 = 99%.
    tally.setPower(196, 60_000);
    tally.setHeartRate(147, 60_000);
    tally.advance(120_000);
    const summary = tally.summary();
    const ef1 = 200 / 140;
    const ef2 = 196 / 147;
    expect(summary.aerobicDecoupling).toBeCloseTo(((ef1 - ef2) / ef1) * 100);
    expect(summary.targetCompliance).toBeCloseTo(99);
    expect(rideSummarySchema.parse(summary)).toEqual(summary);
  });
});
