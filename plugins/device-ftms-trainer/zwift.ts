// SPDX-License-Identifier: AGPL-3.0-or-later

import type { TrainerCommand } from '@ridrs/contracts';
import { BinaryReader, BinaryWriter, WireType } from '@bufbuild/protobuf/wire';

/*
 * The Zwift trainer protocol: how a trainer that shifts virtually by itself (Zwift Hub, KICKR CORE 2,
 * KICKR CORE from firmware 1.3.17) is told the road and the gear (ADR 0134). Unofficial, reverse
 * engineered; nothing here comes from Zwift. Sources, all read only, no code copied:
 *
 * - github.com/doudar/SHIFTR (GPL-3.0), `src/DirConManager.cpp`, `processZwiftSyncRequest` and
 *   `updateSIMModeResistance`: what Zwift itself writes to the trainer. "RideOn" with two more
 *   bytes (8 bytes in all) is answered with "RideOn" on `…0004`; op code 0x04 carries a
 *   HubCommand: `04 18 <w>` the target power, `04 22 <n> …` the simulation (incline at key 0x10,
 *   CWa at 0x18, Crr at 0x20), `04 2A <n> …` the physical parameters (gear ratio at key 0x10,
 *   bike weight at 0x20, rider weight at 0x28); a gear ratio of 0 means plain SIM mode. Zwift
 *   sends the ratios 0.75 … 5.49 (24 of them); the Zwift cog has 14 teeth, the chainring 34.
 * - github.com/pymmog/virtual-cog (Unlicense), `Devices/Shared/zwift.proto`, `ZwiftProtobuf.swift`,
 *   `Devices/Kickr/KickrZwiftClient.swift`, `BleUUIDs.swift`: the same messages as a protobuf
 *   schema (HubCommand, SimulationParam, PhysicalParam, HubRidingData) and a client that is the
 *   one in the other direction: it writes "RideOn" (6 bytes) and HubCommands to `…0003` with
 *   response and hears HubRidingData (op code 0x03) on `…0002`. Field numbers and units below
 *   are those of its schema.
 * - github.com/ajchellew/zwiftplay: the same service for the Zwift Play and Click controllers.
 * - Wahoo support, "Virtual shifting with Wahoo smart trainers": firmware that has it.
 *
 * Confirmed by two independent sources: the UUIDs, "RideOn", op code 0x04 and the fields of
 * SimulationParam and PhysicalParam. Guessed: that the KICKR CORE (v1) takes the 6-byte "RideOn"
 * (else the 8-byte one is tried), that the speed of the riding data is a speed at all, and that the
 * trainer sums the two masses. The speed field's unit is guessed too (see `zwift-shifting.ts`).
 */

/** ASCII "RideOn": the first bytes of every handshake and of its answer. */
export const RIDE_ON = new Uint8Array([0x52, 0x69, 0x64, 0x65, 0x4f, 0x6e]);

/** "RideOn" and `02 00`, as the Zwift app writes it (SHIFTR requires exactly these 8 bytes). */
export const RIDE_ON_VERSIONED = new Uint8Array([...RIDE_ON, 0x02, 0x00]);

/** Op codes: the first byte of every packet, the protobuf message follows it. */
export const ZWIFT_OP_CODES = Object.freeze({
  info: 0x00,
  ridingData: 0x03,
  command: 0x04,
});

/** Fields of HubCommand (virtual-cog `zwift.proto`). */
const HUB_COMMAND_SIMULATION = 4;
const HUB_COMMAND_PHYSICAL = 5;

/** Fields of SimulationParam: wind (sint32, m/s × 100), incline (sint32, % × 100), CWa (kg/m × 10000), Crr (× 100000). */
const SIMULATION_WIND = 1;
const SIMULATION_INCLINE = 2;
const SIMULATION_CWA = 3;
const SIMULATION_CRR = 4;

/** Fields of PhysicalParam: gear ratio × 10000, bike weight × 100, rider weight × 100 (kg). */
const PHYSICAL_GEAR_RATIO = 2;
const PHYSICAL_BIKE_WEIGHT = 4;
const PHYSICAL_RIDER_WEIGHT = 5;

/** Fields of HubRidingData: power W, cadence rpm, speed × 100, heart rate bpm. */
const RIDING_POWER = 1;
const RIDING_CADENCE = 2;
const RIDING_SPEED = 3;
const RIDING_HEART_RATE = 4;

export type ZwiftCommand = Extract<
  TrainerCommand,
  { kind: 'zwift-ride-on' | 'zwift-simulation' | 'zwift-physical' }
>;

export const isZwiftCommand = (command: TrainerCommand): command is ZwiftCommand =>
  command.kind === 'zwift-ride-on' ||
  command.kind === 'zwift-simulation' ||
  command.kind === 'zwift-physical';

const UINT32_MAX = 0xffff_ffff;
const SINT32 = { min: -0x8000_0000, max: 0x7fff_ffff } as const;

function unit(value: number, perUnit: number, max = UINT32_MAX): number {
  return Math.min(max, Math.max(0, Math.round(value * perUnit)));
}

function signed(value: number, perUnit: number): number {
  return Math.min(SINT32.max, Math.max(SINT32.min, Math.round(value * perUnit)));
}

/** A command as the trainer will apply it: every value at the resolution the message carries. */
export function quantizedZwift(command: ZwiftCommand): ZwiftCommand {
  switch (command.kind) {
    case 'zwift-ride-on':
      return command;
    case 'zwift-simulation':
      return {
        kind: 'zwift-simulation',
        gradient: signed(command.gradient, 10_000) / 10_000,
        crr: unit(command.crr, 100_000) / 100_000,
        cw: unit(command.cw, 10_000) / 10_000,
        windSpeed: signed(command.windSpeed, 100) / 100,
      };
    case 'zwift-physical':
      return {
        kind: 'zwift-physical',
        gearRatio: unit(command.gearRatio, 10_000) / 10_000,
        riderMass: unit(command.riderMass, 100) / 100,
        bikeMass: unit(command.bikeMass, 100) / 100,
      };
  }
}

/**
 * The bytes of a command. The control point takes the op code and then the protobuf message of a
 * HubCommand; the simulation and the physical parameters go in separate writes, as Zwift's own
 * do (SHIFTR tells them by the key of the HubCommand: 0x22 and 0x2A).
 */
export function encodeZwiftCommand(command: ZwiftCommand): Uint8Array {
  if (command.kind === 'zwift-ride-on') {
    return command.versioned ? RIDE_ON_VERSIONED : RIDE_ON;
  }
  const writer = new BinaryWriter();
  if (command.kind === 'zwift-simulation') {
    const q = quantizedZwift(command) as typeof command;
    writer.tag(HUB_COMMAND_SIMULATION, WireType.LengthDelimited).fork();
    // Zwift leaves the wind out; it is written only when there is some.
    if (q.windSpeed !== 0) {
      writer.tag(SIMULATION_WIND, WireType.Varint).sint32(signed(q.windSpeed, 100));
    }
    writer
      .tag(SIMULATION_INCLINE, WireType.Varint)
      .sint32(signed(q.gradient, 10_000))
      .tag(SIMULATION_CWA, WireType.Varint)
      .uint32(unit(q.cw, 10_000))
      .tag(SIMULATION_CRR, WireType.Varint)
      .uint32(unit(q.crr, 100_000))
      .join();
  } else {
    writer
      .tag(HUB_COMMAND_PHYSICAL, WireType.LengthDelimited)
      .fork()
      .tag(PHYSICAL_GEAR_RATIO, WireType.Varint)
      .uint32(unit(command.gearRatio, 10_000))
      .tag(PHYSICAL_BIKE_WEIGHT, WireType.Varint)
      .uint32(unit(command.bikeMass, 100))
      .tag(PHYSICAL_RIDER_WEIGHT, WireType.Varint)
      .uint32(unit(command.riderMass, 100))
      .join();
  }
  const message = writer.finish();
  const bytes = new Uint8Array(1 + message.byteLength);
  bytes[0] = ZWIFT_OP_CODES.command;
  bytes.set(message, 1);
  return bytes;
}

export type ZwiftPacket =
  | { readonly kind: 'ride-on' }
  | {
      readonly kind: 'riding-data';
      readonly power?: number;
      readonly cadence?: number;
      /**
       * Field 3 as sent. Its unit is not known: virtual-cog calls it "SpeedX100", SHIFTR's
       * emulated trainer always sends 0 (ADR 0134); `zwift-shifting.ts` decides what it is.
       */
      readonly speedRaw?: number;
      readonly heartRate?: number;
    }
  | { readonly kind: 'unknown'; readonly opCode: number }
  | { readonly kind: 'malformed'; readonly opCode: number; readonly reason: string };

const startsWithRideOn = (packet: Uint8Array): boolean =>
  packet.byteLength >= RIDE_ON.byteLength && RIDE_ON.every((byte, i) => packet[i] === byte);

/** What the trainer sent on `…0002` or `…0004`. Everything not understood is `unknown`, kept for the log. */
export function parseZwiftPacket(packet: Uint8Array): ZwiftPacket {
  if (startsWithRideOn(packet)) {
    return { kind: 'ride-on' };
  }
  const opCode = packet[0] ?? -1;
  if (opCode !== ZWIFT_OP_CODES.ridingData) {
    return { kind: 'unknown', opCode };
  }
  const values = new Map<number, number>();
  try {
    const reader = new BinaryReader(packet.subarray(1));
    while (reader.pos < reader.len) {
      const [field, wireType] = reader.tag();
      if (wireType === WireType.Varint) {
        values.set(field, reader.uint32());
      } else {
        reader.skip(wireType, field);
      }
    }
  } catch (error) {
    return {
      kind: 'malformed',
      opCode,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
  const speedRaw = values.get(RIDING_SPEED);
  return {
    kind: 'riding-data',
    ...(values.has(RIDING_POWER) ? { power: values.get(RIDING_POWER) } : {}),
    ...(values.has(RIDING_CADENCE) ? { cadence: values.get(RIDING_CADENCE) } : {}),
    ...(speedRaw === undefined ? {} : { speedRaw }),
    ...(values.has(RIDING_HEART_RATE) ? { heartRate: values.get(RIDING_HEART_RATE) } : {}),
  };
}
