// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { rideAthleteOf } from './ride-profile.ts';
import { selectedProvider } from './source-selection.ts';
import { effectiveFreewheel } from './trainer-choices.ts';

describe('settings passed to a ride', () => {
  it('respects a choice while loading and returns to it when the provider comes back', () => {
    const providers = new Map([['ridrs', {}]]);
    const accounts = new Map([
      ['a', { state: 'disconnected' }],
      ['b', { state: 'connected' }],
    ]);
    expect(selectedProvider('a', providers, accounts, false)).toBe('a');
    expect(selectedProvider('a', providers, accounts, true)).toBe('ridrs');
    providers.set('b', {});
    providers.set('a', {});
    expect(selectedProvider(undefined, providers, accounts, true)).toBe('b');
    expect(selectedProvider('a', providers, accounts, true)).toBe('a');
  });

  it('keeps names and heart rate settings out of the ride input', () => {
    expect(
      rideAthleteOf({
        provider: 'ridrs',
        label: 'Profile',
        writable: true,
        status: 'ready',
        data: { name: 'Rider', ftp: 235, weight: 72, lthr: 165 },
      }),
    ).toEqual({ provider: 'ridrs', ftp: 235, weight: 72 });
  });

  it('applies the saved freewheel only with trainer shifting', () => {
    expect(effectiveFreewheel(true, 'app')).toBe(false);
    expect(effectiveFreewheel(true, 'trainer')).toBe(true);
    expect(effectiveFreewheel(false, 'trainer')).toBe(false);
  });
});
