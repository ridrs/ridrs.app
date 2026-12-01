// SPDX-License-Identifier: AGPL-3.0-or-later

import { bytesToHex, hexToBytes } from '@ridrs/contracts';
import { describe, expect, it } from 'vitest';
import { encodeZwiftCommand, parseZwiftPacket, quantizedZwift } from './zwift.ts';

const spaced = (bytes: Uint8Array) => bytesToHex(bytes).replace(/(..)(?=.)/g, '$1 ');
const hex = (command: Parameters<typeof encodeZwiftCommand>[0]) =>
  spaced(encodeZwiftCommand(command));
const bytes = (text: string) => hexToBytes(text.replace(/\s+/g, ''));

describe('the Zwift trainer commands', () => {
  it('writes "RideOn", with the two version bytes the Zwift app adds as an alternative', () => {
    expect(hex({ kind: 'zwift-ride-on', versioned: false })).toBe('52 69 64 65 4f 6e');
    expect(hex({ kind: 'zwift-ride-on', versioned: true })).toBe('52 69 64 65 4f 6e 02 00');
  });

  // The bytes of SHIFTR's source comment: [04 22 09 10 8D 01 18 EC 27 20 90 03], 5100 / 400, and
  // an incline of -0.71 % (sint32 141, the sign in bit 0).
  it('encodes the simulation as the Zwift app writes it', () => {
    expect(
      hex({
        kind: 'zwift-simulation',
        gradient: -0.0071,
        cw: 0.51,
        crr: 0.004,
        windSpeed: 0,
      }),
    ).toBe('04 22 09 10 8d 01 18 ec 27 20 90 03');
  });

  it('writes the wind only when there is some (sint32, m/s × 100)', () => {
    // wind -2 m/s = -200 → zigzag 399 = 8f 03; flat road: incline 0.
    expect(
      hex({ kind: 'zwift-simulation', gradient: 0, cw: 0.51, crr: 0.004, windSpeed: -2 }),
    ).toBe('04 22 0b 08 8f 03 10 00 18 ec 27 20 90 03');
  });

  it('encodes the gear ratio × 10000 and the masses × 100 in the physical parameters', () => {
    // 2.4286 → 24286 (de bd 01), bike 10 kg → 1000 (e8 07), rider 75 kg → 7500 (cc 3a).
    expect(hex({ kind: 'zwift-physical', gearRatio: 2.4286, bikeMass: 10, riderMass: 75 })).toBe(
      '04 2a 0a 10 de bd 01 20 e8 07 28 cc 3a',
    );
  });

  it('writes the ratio 0 for plain simulation', () => {
    expect(hex({ kind: 'zwift-physical', gearRatio: 0, bikeMass: 10, riderMass: 75 })).toBe(
      '04 2a 08 10 00 20 e8 07 28 cc 3a',
    );
  });

  it('quantizes to what the bytes say', () => {
    expect(
      quantizedZwift({
        kind: 'zwift-simulation',
        gradient: 0.050_049,
        cw: 0.390_04,
        crr: 0.004_004,
        windSpeed: 0.004,
      }),
    ).toEqual({
      kind: 'zwift-simulation',
      gradient: 0.05,
      cw: 0.39,
      crr: 0.004,
      windSpeed: 0,
    });
  });
});

describe('the packets of a Zwift trainer', () => {
  it('knows the answer to "RideOn", with or without more bytes', () => {
    expect(parseZwiftPacket(bytes('52696465 4f6e'))).toEqual({ kind: 'ride-on' });
    expect(parseZwiftPacket(bytes('526964654f6e0200'))).toEqual({ kind: 'ride-on' });
  });

  it('reads the riding data: power, cadence, the raw speed field, heart rate', () => {
    // power 180, cadence 90, field 3 = 3120 (b0 18 → 0x0c30), heart rate 140
    expect(parseZwiftPacket(bytes('03 08 b4 01 10 5a 18 b0 18 20 8c 01'))).toEqual({
      kind: 'riding-data',
      power: 180,
      cadence: 90,
      speedRaw: 3120,
      heartRate: 140,
    });
  });

  // The start of virtual-cog's golden packet 0308be01105018bd06…: 190 W, 80 rpm, field 3 = 829.
  // Its unit is open: 8.29 km/h would be implausible at 80 rpm, 8.29 m/s (29.8 km/h) is not.
  it('reads the start of virtual-cog\'s golden packet', () => {
    expect(parseZwiftPacket(bytes('03 08 be 01 10 50 18 bd 06'))).toEqual({
      kind: 'riding-data',
      power: 190,
      cadence: 80,
      speedRaw: 829,
    });
  });

  it('keeps what it does not know as unknown, and reports a truncated message', () => {
    expect(parseZwiftPacket(bytes('2a0803'))).toEqual({ kind: 'unknown', opCode: 0x2a });
    expect(parseZwiftPacket(bytes('03 08 b4')).kind).toBe('malformed');
  });
});
