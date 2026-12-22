// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { FramePacing } from './pacing.ts';

/** Render frames every `interval` ms from `start`, the video following the rider at 1×. */
function ride(
  pacing: FramePacing,
  start: number,
  frames: number,
  interval: number,
  picture = (t: number) => t,
) {
  for (let i = 0; i < frames; i += 1) {
    const time = start + i * interval;
    const wanted = time / 1000;
    pacing.frame(time, wanted, picture(wanted), true);
  }
}

describe('FramePacing', () => {
  it('measures even render frames and the pictures they showed', () => {
    const pacing = new FramePacing();
    ride(pacing, 0, 61, 1000 / 60);
    const summary = pacing.take();
    expect(summary?.renderFps).toBeCloseTo(60, 5);
    expect(summary?.intervalMedian).toBeCloseTo(16.67, 1);
    expect(summary?.picturesPerSecond).toBeCloseTo(61, 0);
    expect(summary?.stalls).toBe(0);
  });

  it('counts a frozen picture as one stall with its wall time', () => {
    const pacing = new FramePacing();
    // The picture holds at 1 s while the rider rides on from 1 s to 2 s.
    ride(pacing, 0, 181, 1000 / 60, (t) => (t > 1 && t < 2 ? 1 : t));
    const summary = pacing.take();
    expect(summary?.stalls).toBe(1);
    expect(summary?.longestStallMs).toBeGreaterThan(850);
    expect(summary?.longestStallMs).toBeLessThan(1000);
    expect(summary?.worstLag).toBeGreaterThan(0.95);
  });

  it('does not count a standing rider as stalled', () => {
    const pacing = new FramePacing();
    for (let i = 0; i < 60; i += 1) {
      pacing.frame(i * 16, 5, undefined, false);
    }
    expect(pacing.take()?.stalls).toBe(0);
  });

  it('shows uneven render frames in the high quantiles', () => {
    const pacing = new FramePacing();
    let time = 0;
    for (let i = 0; i < 100; i += 1) {
      time += i % 10 === 9 ? 120 : 33;
      pacing.frame(time, time / 1000, time / 1000, true);
    }
    const summary = pacing.take();
    expect(summary?.intervalMedian).toBe(33);
    expect(summary?.intervalMax).toBe(120);
  });

  it('starts a new stretch after each summary', () => {
    const pacing = new FramePacing();
    ride(pacing, 0, 61, 1000 / 60);
    pacing.take();
    expect(pacing.take()).toBeUndefined();
    ride(pacing, 1000 + 1000 / 30, 30, 1000 / 30);
    expect(pacing.take()?.renderFps).toBeCloseTo(30, 0);
  });
});
