// SPDX-License-Identifier: AGPL-3.0-or-later

import { defaultHeartRateZones, defaultPowerZones } from '@ridrs/workout';
import { describe, expect, it } from 'vitest';
import { en } from './i18n/en.ts';
import {
  formatZoneOverviewLimit,
  withAddedZone,
  withoutZone,
  ZONE_COLORS,
  zoneColorOf,
  zonesProblem,
} from './zones.tsx';

describe('zone editing and overview', () => {
  it('accepts the defaults and refuses falling bounds', () => {
    expect(zonesProblem(defaultPowerZones())).toBeUndefined();
    expect(zonesProblem([{ upTo: 80 }, { upTo: 70 }, {}])).toBe('Upper bounds must rise');
    expect(zonesProblem([{ upTo: 80 }, {}, {}])).toBe('Only the last zone is open');
  });

  it('adds a zone below the open one and stops at ten', () => {
    const added = withAddedZone(defaultPowerZones(), 10, 100);
    expect(added).toHaveLength(8);
    expect(added[6]?.upTo).toBe(160);
    expect(zonesProblem(added)).toBeUndefined();
    let zones = added;
    for (let i = 0; i < 5; i++) zones = withAddedZone(zones, 10, 100);
    expect(zones).toHaveLength(10);
  });

  it('removes a zone and keeps the last one open', () => {
    const zones = defaultPowerZones();
    expect(withoutZone(zones, 6).at(-1)?.upTo).toBeUndefined();
    expect(withoutZone(zones, 2)).toHaveLength(6);
    expect(withoutZone([{}], 0)).toHaveLength(1);
  });

  it('assigns distinct ramp colours across configured zones', () => {
    const first = zoneColorOf(1, 7);
    const last = zoneColorOf(7, 7);
    expect(first).toBe(ZONE_COLORS[0]);
    expect(last).toBe(ZONE_COLORS[9]);
    expect(zoneColorOf(4, 7)).not.toBe(first);
  });

  it('formats power limits in watts with FTP and heart rate ranges in bpm', () => {
    const power = defaultPowerZones();
    expect(formatZoneOverviewLimit('power', power, 0, 250, en)).toBe('up to 138 W');
    expect(formatZoneOverviewLimit('power', power, 6, 250, en)).toBe('above 375 W');
    expect(formatZoneOverviewLimit('power', power, 0, undefined, en)).toBe('up to 55 % FTP');

    const hr = defaultHeartRateZones(170);
    expect(formatZoneOverviewLimit('heartRate', hr, 0, undefined, en)).toBe('up to 138 bpm');
    expect(formatZoneOverviewLimit('heartRate', hr, 1, undefined, en)).toBe('139–151 bpm');
    expect(formatZoneOverviewLimit('heartRate', hr, 6, undefined, en)).toBe('above 180 bpm');
  });
});
