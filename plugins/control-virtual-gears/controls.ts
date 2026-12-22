// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ControllerButton, Drivetrain, TaskId } from '@ridrs/contracts';
import {
  controlsOf,
  type Direction,
  type Shift,
  type Side,
  shiftOfPaddles,
  shiftOfPress,
} from './drivetrain.ts';

/** What the controls need of `ctx.clock`: the logical time and tasks at planned times (rule 7). */
export interface Scheduler {
  now(): number;
  scheduleAt(timestamp: number, callback: () => void): TaskId;
  cancel(taskId: TaskId): void;
}

const SHIFT_BUTTONS: Readonly<
  Record<string, { readonly side: Side; readonly direction: Direction }>
> = {
  'shift-up-left': { side: 'left', direction: 'harder' },
  'shift-down-left': { side: 'left', direction: 'easier' },
  'shift-up-right': { side: 'right', direction: 'harder' },
  'shift-down-right': { side: 'right', direction: 'easier' },
};

/** A press of a SRAM AXS paddle on two chainrings, waiting for the other paddle (brief 19, stage 5). */
interface PaddlePress {
  readonly button: ControllerButton;
  readonly side: Side;
  readonly at: number;
  decided: boolean;
  task?: TaskId;
}

/** A held button shifting the rear on (multi-shift). */
interface Hold {
  readonly button: ControllerButton;
  task: TaskId;
}

/**
 * The controller's shift buttons as the groupset's controls (brief 19): a press shifts at once;
 * SRAM AXS with two chainrings waits `paddleWindow` ms for the other paddle (both together switch
 * the chainring, one alone shifts the rear). Holding a button that shifted the rear shifts it again
 * after the drivetrain's `multiShift.startDelay` (from the press) and then every `interval`, up to
 * its maximum, until the button is let go. Every wait is a task of the logical clock, so a replay
 * of the same inputs shifts at the same times. `reset` forgets every press when a ride starts.
 */
export class Controls {
  private readonly held = new Map<string, readonly ControllerButton[]>();
  private readonly paddles = new Map<string, PaddlePress>();
  private readonly holds = new Map<string, Hold>();

  constructor(
    private readonly clock: Scheduler,
    private readonly shift: (shift: Shift) => void,
  ) {}

  reset(): void {
    for (const press of this.paddles.values()) {
      if (press.task !== undefined) this.clock.cancel(press.task);
    }
    for (const hold of this.holds.values()) this.clock.cancel(hold.task);
    this.paddles.clear();
    this.holds.clear();
  }

  buttons(drivetrain: Drivetrain, deviceId: string, buttons: readonly ControllerButton[]): void {
    const before = this.held.get(deviceId) ?? [];
    this.held.set(deviceId, buttons);
    const hold = this.holds.get(deviceId);
    if (hold && !buttons.includes(hold.button)) {
      this.clock.cancel(hold.task);
      this.holds.delete(deviceId);
    }
    const pressed = buttons.filter((button) => !before.includes(button) && SHIFT_BUTTONS[button]);
    const controls = controlsOf(drivetrain);
    if (controls === 'none') {
      return;
    }
    if (controls === 'paddles' && drivetrain.chainrings.length > 1 && windowOf(drivetrain) > 0) {
      this.paddlesWithWindow(drivetrain, deviceId, buttons, pressed);
      return;
    }
    for (const button of pressed) {
      const { side, direction } = SHIFT_BUTTONS[button] as { side: Side; direction: Direction };
      const asked =
        controls === 'paddles'
          ? shiftOfPaddles(drivetrain, new Set([side]))
          : shiftOfPress(drivetrain, side, direction);
      if (asked) {
        this.shift(asked);
        this.startHold(drivetrain, deviceId, button, asked, this.clock.now());
      }
    }
  }

  private paddlesWithWindow(
    drivetrain: Drivetrain,
    deviceId: string,
    buttons: readonly ControllerButton[],
    pressed: readonly ControllerButton[],
  ): void {
    const press = this.paddles.get(deviceId);
    const first = pressed[0];
    if (!press && first) {
      const side = (SHIFT_BUTTONS[first] as { side: Side }).side;
      const at = this.clock.now();
      const waiting: PaddlePress = { button: first, side, at, decided: false };
      this.paddles.set(deviceId, waiting);
      waiting.task = this.clock.scheduleAt(at + windowOf(drivetrain), () =>
        this.decide(drivetrain, deviceId),
      );
      return;
    }
    if (press && !press.decided && pressed.some((b) => SHIFT_BUTTONS[b]?.side !== press.side)) {
      // The other paddle within the window: both together switch the chainring.
      press.decided = true;
      if (press.task !== undefined) this.clock.cancel(press.task);
      const asked = shiftOfPaddles(drivetrain, new Set(['left', 'right']));
      if (asked) this.shift(asked);
    }
    if (press?.decided && !buttons.some((button) => SHIFT_BUTTONS[button])) {
      this.paddles.delete(deviceId);
    }
  }

  /** The window has passed without the other paddle: the one paddle shifts the rear. */
  private decide(drivetrain: Drivetrain, deviceId: string): void {
    const press = this.paddles.get(deviceId);
    if (!press || press.decided) {
      return;
    }
    press.decided = true;
    const asked = shiftOfPaddles(drivetrain, new Set([press.side]));
    if (asked) {
      this.shift(asked);
      this.startHold(drivetrain, deviceId, press.button, asked, press.at);
    }
    if (!(this.held.get(deviceId) ?? []).some((button) => SHIFT_BUTTONS[button])) {
      this.paddles.delete(deviceId);
    }
  }

  private startHold(
    drivetrain: Drivetrain,
    deviceId: string,
    button: ControllerButton,
    asked: Shift,
    pressedAt: number,
  ): void {
    const multiShift = drivetrain.multiShift;
    if (!multiShift || asked.derailleur !== 'rear' || asked.direction === 'toggle') {
      return;
    }
    if (!(this.held.get(deviceId) ?? []).includes(button)) {
      return;
    }
    const maximum = multiShift.maximum[asked.direction];
    if (maximum === 1) {
      return;
    }
    const previous = this.holds.get(deviceId);
    if (previous) this.clock.cancel(previous.task);
    let count = 1;
    const at = (timestamp: number): TaskId =>
      this.clock.scheduleAt(timestamp, () => {
        if (!(this.held.get(deviceId) ?? []).includes(button)) {
          this.holds.delete(deviceId);
          return;
        }
        this.shift(asked);
        count += 1;
        if (maximum === null || count < maximum) {
          const hold = this.holds.get(deviceId);
          if (hold) hold.task = at(timestamp + multiShift.interval);
        } else {
          this.holds.delete(deviceId);
        }
      });
    this.holds.set(deviceId, {
      button,
      task: at(Math.max(pressedAt + multiShift.startDelay, this.clock.now())),
    });
  }
}

/** The SRAM AXS paddle window of a drivetrain; none for other systems. */
function windowOf(drivetrain: Drivetrain): number {
  return 'paddleWindow' in drivetrain.shifting ? drivetrain.shifting.paddleWindow : 0;
}
