// SPDX-License-Identifier: AGPL-3.0-or-later

import { heartRateZonesSchema, powerZonesSchema } from '@ridrs/contracts';
import { describe, expect, it } from 'vitest';
import {
  boundOfEnd,
  heartRateZonesForLthr,
  recognizeZones,
  replacesOwnBounds,
  withZoneEnd,
  withZoneShare,
  ZONE_MODELS,
  zoneEndRange,
  zoneEndShare,
  zoneEnds,
  zoneModel,
  zonesOfModel,
} from './zone-models.ts';
import { defaultHeartRateZones, defaultPowerZones } from './zones.ts';

const bounds = (zones: readonly { upTo?: number }[] | undefined) => zones?.map((zone) => zone.upTo);

describe('zone models', () => {
  it('each have one transition fewer than zones and use their own reference', () => {
    for (const model of ZONE_MODELS) {
      expect(model.transitions).toHaveLength(model.zones.length - 1);
      expect(model.reference).toBe(model.kind === 'power' ? 'ftp' : 'lthr');
    }
  });

  it('has five Coggan heart rate zones, never six or seven', () => {
    expect(zoneModel('coggan-heart-rate').zones).toHaveLength(5);
  });

  it('has six FTP-based Coggan power zones and a neuromuscular zone that is not configured', () => {
    const coggan = zoneModel('coggan-power');
    expect(coggan.zones).toHaveLength(6);
    expect(coggan.unconfigured?.label).toBe('Z7');
    expect(bounds(zonesOfModel(coggan))).toEqual([55, 75, 90, 105, 120, undefined]);
  });

  it('keeps Friel power zones in % FTP, the default of a profile', () => {
    expect(bounds(defaultPowerZones())).toEqual([55, 75, 90, 105, 120, 150, undefined]);
    expect(defaultPowerZones().map((zone) => zone.name)).toEqual([
      'Active Recovery',
      'Endurance',
      'Tempo',
      'Threshold',
      'VO2 Max',
      'Anaerobic Capacity',
      'Neuromuscular',
    ]);
  });
});

describe('heart rate zones of a model', () => {
  it('need an LTHR and never guess one', () => {
    expect(zonesOfModel(zoneModel('friel-heart-rate'))).toBeUndefined();
    expect(zonesOfModel(zoneModel('coggan-heart-rate'), 0)).toBeUndefined();
  });

  // The next zone's first bpm is its share rounded up; the zone below ends one bpm under it.
  it.each([
    [170, [137, 152, 159, 169, 175, 180]],
    [160, [129, 143, 150, 159, 164, 169]],
    [181, [146, 162, 170, 180, 186, 191]],
  ])('Friel Classic for an LTHR of %i bpm', (lthr, expected) => {
    expect(bounds(defaultHeartRateZones(lthr))).toEqual([...expected, undefined]);
    expect(heartRateZonesSchema.safeParse(defaultHeartRateZones(lthr)).success).toBe(true);
  });

  it.each([
    [170, [117, 142, 161, 178]],
    [150, [103, 125, 142, 157]],
    [100, [68, 83, 94, 105]],
  ])('Coggan for an LTHR of %i bpm', (lthr, expected) => {
    expect(bounds(zonesOfModel(zoneModel('coggan-heart-rate'), lthr))).toEqual([
      ...expected,
      undefined,
    ]);
  });

  it('are gapless: each zone starts one bpm after the one below ends', () => {
    for (const lthr of [120, 155, 171, 199]) {
      const ends = zoneEnds('heartRate', defaultHeartRateZones(lthr)) ?? [];
      for (let i = 1; i < ends.length; i++) expect(ends[i]).toBeGreaterThan(ends[i - 1] as number);
    }
  });

  it('keep rising for a very low LTHR', () => {
    expect(bounds(defaultHeartRateZones(5))).toEqual([4, 5, 6, 7, 8, 9, undefined]);
  });
});

describe('power zones in watts', () => {
  it('need an FTP', () => {
    expect(zoneEnds('power', defaultPowerZones())).toBeUndefined();
  });

  it.each([
    [250, [137, 187, 225, 262, 300, 375]],
    [200, [110, 150, 180, 210, 240, 300]],
    [313, [172, 234, 281, 328, 375, 469]],
  ])(
    'Friel for an FTP of %i W ends each zone at its inclusive share, rounded down',
    (ftp, expected) => {
      expect(zoneEnds('power', defaultPowerZones(), ftp)).toEqual(expected);
    },
  );

  it('turns an end in watts into % FTP and back, for any FTP', () => {
    for (const ftp of [97, 200, 249, 313, 600]) {
      for (const end of [50, 137, 188, 401]) {
        const upTo = boundOfEnd('power', end, ftp);
        expect(zoneEnds('power', [{ upTo }, {}], ftp)).toEqual([end]);
      }
    }
  });
});

describe('moving the end of a zone', () => {
  it('changes only that zone and keeps the bounds strictly rising', () => {
    const zones = defaultHeartRateZones(170);
    const moved = withZoneEnd('heartRate', zones, 1, 155);
    expect(bounds(moved)).toEqual([137, 155, 159, 169, 175, 180, undefined]);
    expect(bounds(withZoneEnd('heartRate', zones, 1, 500))).toEqual([
      137,
      158,
      159,
      169,
      175,
      180,
      undefined,
    ]);
    expect(bounds(withZoneEnd('heartRate', zones, 1, 2))).toEqual([
      137,
      138,
      159,
      169,
      175,
      180,
      undefined,
    ]);
    expect(heartRateZonesSchema.safeParse(withZoneEnd('heartRate', zones, 0, 1)).success).toBe(
      true,
    );
  });

  it('works in watts for power zones and keeps % FTP', () => {
    const moved = withZoneEnd('power', defaultPowerZones(), 2, 230, 250);
    expect(moved[2]?.upTo).toBe(92);
    expect(zoneEnds('power', moved, 250)).toEqual([137, 187, 230, 262, 300, 375]);
    expect(powerZonesSchema.safeParse(moved).success).toBe(true);
  });

  it('knows the range between the neighbours', () => {
    expect(zoneEndRange([137, 187, 225], 1)).toEqual({ min: 138, max: 224 });
    expect(zoneEndRange([137, 187, 225], 0)).toEqual({ min: 1, max: 186 });
    expect(zoneEndRange([137, 187, 225], 2).max).toBe(Number.POSITIVE_INFINITY);
  });
});

describe('recognizing a model', () => {
  it('tells original, customized and custom zones apart', () => {
    expect(recognizeZones('power', defaultPowerZones())).toEqual({
      model: zoneModel('friel-power'),
      status: 'original',
    });
    const moved = withZoneEnd('power', defaultPowerZones(), 2, 230, 250);
    expect(recognizeZones('power', moved).status).toBe('customized');
    expect(recognizeZones('power', [{ name: 'Easy', upTo: 70 }, { name: 'Hard' }])).toEqual({
      status: 'custom',
    });
  });

  it('compares heart rate zones with the model for the LTHR they belong to', () => {
    const zones = zonesOfModel(zoneModel('coggan-heart-rate'), 170) ?? [];
    expect(recognizeZones('heartRate', zones, 170).status).toBe('original');
    expect(recognizeZones('heartRate', zones, 175).status).toBe('customized');
    expect(recognizeZones('heartRate', zones).status).toBe('customized');
  });

  it('says whether applying a model replaces the rider’s own bounds', () => {
    expect(replacesOwnBounds('power', defaultPowerZones())).toBe(false);
    expect(replacesOwnBounds('power', withZoneEnd('power', defaultPowerZones(), 0, 120, 250))).toBe(
      true,
    );
    expect(replacesOwnBounds('power', undefined)).toBe(false);
  });
});

describe('a new LTHR', () => {
  it('calculates a model as published again', () => {
    const zones = zonesOfModel(zoneModel('coggan-heart-rate'), 170) ?? [];
    expect(heartRateZonesForLthr(zones, 170, 150)).toEqual(
      zonesOfModel(zoneModel('coggan-heart-rate'), 150),
    );
  });

  it('keeps the shares of customized zones', () => {
    const zones = withZoneEnd('heartRate', defaultHeartRateZones(170), 0, 140);
    expect(bounds(heartRateZonesForLthr(zones, 170, 180))).toEqual([
      148,
      161,
      168,
      179,
      185,
      191,
      undefined,
    ]);
  });
});

describe('a typed share of the reference', () => {
  it('is kept as the bound of a power zone', () => {
    const moved = withZoneShare('power', defaultPowerZones(), 2, 92, 250);
    expect(moved[2]?.upTo).toBe(92);
    expect(zoneEnds('power', moved, 250)).toEqual([137, 187, 230, 262, 300, 375]);
    expect(zoneEndShare('power', moved, 2, 250)).toBe(92);
  });

  it('ends a heart rate zone at the nearest bpm of the LTHR', () => {
    const moved = withZoneShare('heartRate', defaultHeartRateZones(170), 0, 82, 170);
    expect(moved[0]?.upTo).toBe(139);
    expect(zoneEndShare('heartRate', moved, 0, 170)).toBeCloseTo(81.76, 2);
  });

  it('is held next to a neighbour it would pass, and needs a reference', () => {
    const zones = defaultPowerZones();
    expect(zoneEnds('power', withZoneShare('power', zones, 2, 50, 250), 250)?.[2]).toBe(188);
    expect(withZoneShare('power', zones, 2, 92, undefined)).toBe(zones);
    expect(zoneEndShare('power', zones, 6, 250)).toBeUndefined();
  });
});
