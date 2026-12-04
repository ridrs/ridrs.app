// SPDX-License-Identifier: AGPL-3.0-or-later

import { defaultHeartRateZones, defaultPowerZones } from '@ridrs/workout';
import { describe, expect, it } from 'vitest';
import { en } from './i18n/en.ts';
import {
  withAddedZone,
  withoutZone,
  withSplitZone,
  ZONE_COLORS,
  zoneColorOf,
  zoneRange,
  zoneViewOf,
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

  it('splits a zone in its middle, the lower half keeping the name', () => {
    const power = withSplitZone(defaultPowerZones(), 2, 'power', 10, 100);
    expect(power.map((zone) => zone.upTo)).toEqual([55, 75, 82.5, 90, 105, 120, 150, undefined]);
    expect(power[2]?.name).toBe(defaultPowerZones()[2]?.name);
    expect(power[3]?.name).toBeUndefined();
    expect(zonesProblem(power)).toBeUndefined();

    const open = withSplitZone(defaultPowerZones(), 6, 'power', 10, 100);
    expect(open.map((zone) => zone.upTo)).toEqual([55, 75, 90, 105, 120, 150, 160, undefined]);

    const hr = withSplitZone(defaultHeartRateZones(170), 1, 'heartRate', 5, 150);
    expect(hr.map((zone) => zone.upTo).slice(0, 4)).toEqual([137, 145, 152, 159]);

    expect(withSplitZone([{ upTo: 100 }, { upTo: 101 }, {}], 1, 'heartRate', 5, 150)).toHaveLength(3);
    let full = defaultPowerZones();
    for (let i = 0; i < 3; i++) full = withSplitZone(full, 0, 'power', 10, 100);
    expect(withSplitZone(full, 0, 'power', 10, 100)).toBe(full);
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

  it('shows each zone as a range of whole watts or bpm, gapless', () => {
    const power = zoneViewOf('power', defaultPowerZones(), { ftp: 250 });
    expect(zoneRange(power, 0, en, 'en')).toBe('up to 137 W');
    expect(zoneRange(power, 1, en, 'en')).toBe('138–187 W');
    expect(zoneRange(power, 6, en, 'en')).toBe('from 376 W');
    expect(power.recognized.status).toBe('original');

    const percent = zoneViewOf('power', defaultPowerZones(), {});
    expect(percent.absolute).toBe(false);
    expect(zoneRange(percent, 0, en, 'en')).toBe('up to 55 % FTP');
    expect(zoneRange(percent, 6, en, 'en')).toBe('above 150 % FTP');

    const hr = zoneViewOf('heartRate', defaultHeartRateZones(170), { lthr: 170 });
    expect(zoneRange(hr, 0, en, 'en')).toBe('up to 137 bpm');
    expect(zoneRange(hr, 1, en, 'en')).toBe('138–152 bpm');
    expect(zoneRange(hr, 6, en, 'en')).toBe('from 181 bpm');
    expect(hr.scale.map((zone) => zone.label)).toEqual(['Z1', 'Z2', 'Z3', 'Z4', 'Z5a', 'Z5b', 'Z5c']);
  });
});
