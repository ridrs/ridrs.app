// SPDX-License-Identifier: AGPL-3.0-or-later

import type { FreewheelState } from '@ridrs/contracts';

/**
 * The gradient to command with the virtual freewheel (ADR 0135): the minimum load while the
 * pedals are slower than the bike, the real one again over the ramp. The plugin and the study of
 * the parameters both call this.
 */
export function blendedGradient(normal: number, freewheel: FreewheelState | undefined): number {
  return freewheel ? freewheel.gradient + freewheel.load * (normal - freewheel.gradient) : normal;
}

/** What the last command carried of the freewheel. */
export interface SentFreewheel {
  readonly state: string;
  readonly load: number;
}

/**
 * A freewheel transition or a ramp step goes out at once (at most 4 a second), like a shift does:
 * whether the next command is one, from the last one sent and the current decision.
 */
export function freewheelUrgent(
  last: SentFreewheel | undefined,
  freewheel: SentFreewheel | undefined,
): boolean {
  if (!freewheel && !last) {
    return false;
  }
  return (
    freewheel?.state !== last?.state ||
    (freewheel !== undefined && freewheel.load < 1) ||
    (last !== undefined && last.load < 1)
  );
}

/**
 * Whether a simulation command goes out now (ADR 0056, D5): when it differs from the last one and
 * the interval since it has passed, the short one for an urgent command (a shift, a freewheel
 * transition or a ramp step: at most 4 a second), the long one (1 s) for the rest. The plugin and
 * the study both call this.
 */
export function commandDue(
  changed: boolean,
  urgent: boolean,
  sinceLast: number,
  intervals: { readonly immediate: number; readonly regular: number },
): boolean {
  return changed && sinceLast >= (urgent ? intervals.immediate : intervals.regular);
}
