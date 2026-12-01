// SPDX-License-Identifier: AGPL-3.0-or-later

import { ZWIFT_RIDE_NOTIFY_CHARACTERISTIC_UUID } from '@ridrs/contracts';
import { describe, expect, it, vi } from 'vitest';
import { ZwiftShifting } from './zwift-shifting.ts';

const RIDE_ON = new TextEncoder().encode('RideOn');

/** A connected trainer that the rider chose to shift and that answered. */
function ready() {
  const changed = vi.fn();
  const shifting = new ZwiftShifting({
    now: () => 0,
    send: () => {},
    after: () => {},
    changed,
    speed: () => {},
    failed: () => {},
    data: () => {},
  });
  shifting.choose('trainer');
  shifting.connected([ZWIFT_RIDE_NOTIFY_CHARACTERISTIC_UUID]);
  shifting.packet(RIDE_ON);
  changed.mockClear();
  return { shifting, changed };
}

describe('the gears the trainer may shift itself (ADR 0134)', () => {
  it('shifts without a drivetrain, and up to the very ends of the range', () => {
    const { shifting, changed } = ready();
    expect(shifting.status).toEqual({ chosen: 'trainer', active: 'trainer', zwift: 'ready' });
    shifting.drivetrain({ lowest: 0.75, highest: 5.49 });
    expect(shifting.active).toBe(true);
    expect(changed).not.toHaveBeenCalled();
  });

  it.each([
    ['below', { lowest: 30 / 52, highest: 3 }],
    ['above', { lowest: 1, highest: 5.5 }],
  ])('leaves ridrs shifting with a gear %s the range, and says so', (_, ratios) => {
    const { shifting, changed } = ready();
    shifting.drivetrain(ratios);
    expect(shifting.status).toEqual({
      chosen: 'trainer',
      active: 'app',
      zwift: 'gears-out-of-range',
    });
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('lets the trainer shift again with the next fitting drivetrain, without a new handshake', () => {
    const { shifting, changed } = ready();
    shifting.drivetrain({ lowest: 30 / 52, highest: 3 });
    shifting.drivetrain({ lowest: 1, highest: 50 / 11 });
    expect(shifting.status).toEqual({ chosen: 'trainer', active: 'trainer', zwift: 'ready' });
    shifting.drivetrain({ lowest: 30 / 52, highest: 3 });
    shifting.drivetrain(undefined);
    expect(shifting.active).toBe(true);
    expect(changed).toHaveBeenCalledTimes(4);
  });
});
