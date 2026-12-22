// SPDX-License-Identifier: AGPL-3.0-or-later

import { defaultHeartRateZones, defaultPowerZones } from '@ridrs/workout';
import { describe, expect, it } from 'vitest';
import { en } from './i18n/en.ts';
import {
  withAddedZone,
  withoutZone,
  withZoneCount,
  ZONE_COLORS,
  zoneColorOf,
  zoneRange,
  zonesProblem,
  zoneViewOf,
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

  it('sets the number of zones: more are added above, fewer drop the highest', () => {
    const more = withZoneCount(defaultPowerZones(), 9, 10, 100);
    expect(more.map((zone) => zone.upTo)).toEqual([55, 75, 90, 105, 120, 150, 160, 170, undefined]);
    expect(zonesProblem(more)).toBeUndefined();
    const fewer = withZoneCount(defaultPowerZones(), 5, 10, 100);
    expect(fewer.map((zone) => zone.upTo)).toEqual([55, 75, 90, 105, undefined]);
    expect(fewer[4]?.name).toBe(defaultPowerZones()[4]?.name);
    expect(withZoneCount(defaultPowerZones(), 40, 10, 100)).toHaveLength(10);
    expect(withZoneCount(defaultPowerZones(), 0, 10, 100)).toHaveLength(2);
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
    expect(hr.scale.map((zone) => zone.label)).toEqual([
      'Z1',
      'Z2',
      'Z3',
      'Z4',
      'Z5a',
      'Z5b',
      'Z5c',
    ]);
  });
});
