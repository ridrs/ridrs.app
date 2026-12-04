// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { animationFrameSource } from './shell.ts';

/** A window whose rendering updates start every `interval` ms and whose callbacks run `late` ms after that. */
function fakeView(interval: number, late: (frame: number) => number) {
  let now = 0;
  let frame = 0;
  let start = 0;
  const queue: FrameRequestCallback[] = [];
  return {
    view: {
      requestAnimationFrame: (callback: FrameRequestCallback) => queue.push(callback),
      cancelAnimationFrame: () => undefined,
      performance: { now: () => now } as Performance,
    },
    /** Runs the next rendering update. */
    step() {
      frame += 1;
      start = frame * interval;
      now = start + late(frame);
      for (const callback of queue.splice(0)) {
        callback(start);
      }
    },
    /** When the current rendering update started. */
    started: () => start,
  };
}

describe('animationFrameSource', () => {
  it('leads to the next refresh after the update started, however late the callback runs', () => {
    const { view, step, started } = fakeView(1000 / 120, (frame) => (frame % 3) * 2);
    const source = animationFrameSource(view);
    const seen: number[] = [];
    const loop = () =>
      source.request((lead) => {
        seen.push(view.performance.now() + (lead ?? 0) - started());
        loop();
      });
    loop();
    for (let i = 0; i < 40; i += 1) {
      step();
    }
    // Once the refresh is measured, every frame is seen one 120 Hz refresh after its update started.
    for (const at of seen.slice(5)) {
      expect(at).toBeCloseTo(1000 / 120, 6);
    }
  });
});
