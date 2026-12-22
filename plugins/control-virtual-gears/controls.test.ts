// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ControllerButton, Drivetrain } from '@ridrs/contracts';
import { describe, expect, it } from 'vitest';
import { Controls, type Scheduler } from './controls.ts';
import type { Shift } from './drivetrain.ts';

/** A logical clock that runs its tasks in time order as it advances, as `ctx.clock` does. */
class FakeClock implements Scheduler {
  private time = 0;
  private next = 1;
  private readonly tasks = new Map<number, { readonly at: number; readonly run: () => void }>();

  now(): number {
    return this.time;
  }

  scheduleAt(timestamp: number, callback: () => void): number {
    const id = this.next++;
    this.tasks.set(id, { at: Math.max(timestamp, this.time), run: callback });
    return id;
  }

  cancel(taskId: number): void {
    this.tasks.delete(taskId);
  }

  advanceTo(time: number): void {
    for (;;) {
      const due = [...this.tasks.entries()]
        .filter(([, t]) => t.at <= time)
        .sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!due) break;
      this.tasks.delete(due[0]);
      this.time = due[1].at;
      due[1].run();
    }
    this.time = time;
  }
}

const axs: Drivetrain = {
  id: 'test-axs',
  chainrings: [35, 48],
  sprockets: [33, 28, 24, 21, 19, 17, 15, 14, 13, 12, 11, 10],
  shifting: { system: 'sram-axs', mode: 'manual', compensation: 0, paddleWindow: 75, sequence: [] },
  multiShift: { startDelay: 400, interval: 275, maximum: { harder: null, easier: null } },
  startGear: { front: 1, rear: 6 },
};

const di2: Drivetrain = {
  id: 'test-di2',
  chainrings: [34, 50],
  sprockets: [34, 30, 27, 24, 21, 19, 17, 15, 14, 13, 12, 11],
  shifting: { system: 'shimano-di2', mode: 'manual' },
  multiShift: { startDelay: 500, interval: 300, maximum: { harder: 3, easier: null } },
  startGear: { front: 1, rear: 7 },
};

/** Plays timed button sets on a controller and returns each shift with its time. */
function play(
  drivetrain: Drivetrain,
  steps: readonly [number, readonly ControllerButton[]][],
  until: number,
) {
  const clock = new FakeClock();
  const shifts: string[] = [];
  const controls = new Controls(clock, (s: Shift) =>
    shifts.push(`${clock.now()} ${s.derailleur} ${s.direction}`),
  );
  for (const [at, buttons] of steps) {
    clock.advanceTo(at);
    controls.buttons(drivetrain, 'ride', buttons);
  }
  clock.advanceTo(until);
  return { shifts, controls, clock };
}

describe('SRAM AXS paddles on two chainrings', () => {
  it('shift the rear once the window passed without the other paddle, even after a quick tap', () => {
    expect(
      play(
        axs,
        [
          [0, ['shift-up-right']],
          [40, []],
        ],
        1000,
      ).shifts,
    ).toEqual(['75 rear harder']);
  });

  it('switch the chainring when the other paddle comes within the window, and nothing more', () => {
    const { shifts } = play(
      axs,
      [
        [0, ['shift-down-left']],
        [30, ['shift-down-left', 'shift-up-right']],
        [900, []],
      ],
      2000,
    );
    expect(shifts).toEqual(['30 front toggle']);
  });

  it('shift on, held, from the start delay after the press at the interval, until let go', () => {
    const { shifts } = play(
      axs,
      [
        [0, ['shift-up-left']],
        [1000, []],
      ],
      3000,
    );
    expect(shifts).toEqual([
      '75 rear easier',
      '400 rear easier',
      '675 rear easier',
      '950 rear easier',
    ]);
  });
});

describe('a press-based groupset', () => {
  it('shifts at once and stops at the maximum of a direction', () => {
    const { shifts } = play(
      di2,
      [
        [0, ['shift-up-right']],
        [3000, []],
      ],
      4000,
    );
    expect(shifts).toEqual(['0 rear harder', '500 rear harder', '800 rear harder']);
  });

  it('shifts the front once, however long it is held', () => {
    expect(
      play(
        di2,
        [
          [0, ['shift-up-left']],
          [3000, []],
        ],
        4000,
      ).shifts,
    ).toEqual(['0 front harder']);
  });

  it('shifts once without multi-shift', () => {
    const plain: Drivetrain = { ...di2, multiShift: undefined };
    expect(
      play(
        plain,
        [
          [0, ['shift-down-right']],
          [3000, []],
        ],
        4000,
      ).shifts,
    ).toEqual(['0 rear easier']);
  });

  it('forgets a held button when a ride starts', () => {
    const { shifts, controls, clock } = play(di2, [[0, ['shift-down-right']]], 100);
    controls.reset();
    clock.advanceTo(3000);
    expect(shifts).toEqual(['0 rear easier']);
  });
});
