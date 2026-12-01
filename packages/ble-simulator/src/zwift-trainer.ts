// SPDX-License-Identifier: AGPL-3.0-or-later

import { BinaryReader, BinaryWriter, WireType } from '@bufbuild/protobuf/wire';
import {
  type BleCharacteristicTarget,
  bytesToHex,
  ZWIFT_RIDE_CONTROL_POINT_CHARACTERISTIC_UUID,
  ZWIFT_RIDE_NOTIFY_CHARACTERISTIC_UUID,
  ZWIFT_TRAINER_RESPONSE_CHARACTERISTIC_UUID,
  ZWIFT_TRAINER_SERVICE_UUID,
} from '@ridrs/contracts';
import type { SimulatedPeripheral } from './ble-simulator.ts';

/** A HubCommand the simulated trainer received (ADR 0134), decoded as the Zwift protocol defines it. */
export interface SimulatedHubCommand {
  readonly hex: string;
  /** SimulationParam, field 4: wind m/s, incline in %, CWa in kg/m, Crr. */
  readonly simulation?: {
    readonly windSpeed: number;
    readonly inclinePercent: number;
    readonly cw: number;
    readonly crr: number;
  };
  /** PhysicalParam, field 5: gear ratio (0: none), bike and rider weight in kg. */
  readonly physical?: {
    readonly gearRatio: number;
    readonly bikeMass: number;
    readonly riderMass: number;
  };
  /** PowerTarget, field 3, W. */
  readonly powerTarget?: number;
}

export interface SimulatedZwiftTrainerOptions {
  /**
   * Which "RideOn" it answers: `any` (the default), `versioned` (only the 8 bytes `RideOn 02 00` the
   * Zwift app writes) or `none`.
   */
  readonly answers?: 'any' | 'versioned' | 'none';
}

const RIDE_ON = [0x52, 0x69, 0x64, 0x65, 0x4f, 0x6e];
const CONTROL_POINT = ZWIFT_RIDE_CONTROL_POINT_CHARACTERISTIC_UUID;
const NOTIFY = ZWIFT_RIDE_NOTIFY_CHARACTERISTIC_UUID;
const RESPONSE = ZWIFT_TRAINER_RESPONSE_CHARACTERISTIC_UUID;

/**
 * The Zwift service of a simulated trainer that shifts by itself (ADR 0134): it answers "RideOn" on
 * the response characteristic, keeps the HubCommands written to the control point, decoded, and
 * sends riding data (op code 0x03) on the notify characteristic. It models what the open sources
 * say a Zwift Hub does; no real trainer was measured.
 */
export class SimulatedZwiftTrainer {
  /** Every "RideOn" written, as hex. */
  readonly rideOns: string[] = [];
  /** Every HubCommand written, oldest first. */
  readonly commands: SimulatedHubCommand[] = [];
  private answers: 'any' | 'versioned' | 'none';

  constructor(
    private readonly trainer: SimulatedPeripheral,
    options: SimulatedZwiftTrainerOptions = {},
  ) {
    this.answers = options.answers ?? 'any';
    trainer.addCharacteristics(
      [NOTIFY, CONTROL_POINT, RESPONSE].map(
        (characteristicUuid): BleCharacteristicTarget => ({
          serviceUuid: ZWIFT_TRAINER_SERVICE_UUID,
          characteristicUuid,
        }),
      ),
    );
    trainer.onWrite(ZWIFT_TRAINER_SERVICE_UUID, CONTROL_POINT, (data) => this.written(data));
  }

  answer(answers: 'any' | 'versioned' | 'none'): void {
    this.answers = answers;
  }

  /** The newest decoded command with the part, if any. */
  latest<K extends 'simulation' | 'physical' | 'powerTarget'>(
    part: K,
  ): SimulatedHubCommand[K] | undefined {
    return this.commands.findLast((command) => command[part] !== undefined)?.[part];
  }

  /** Riding data on the notify characteristic: HubRidingData fields 1 to 4, speed in km/h × 100. */
  notifyRidingData(values: {
    readonly power?: number;
    readonly cadence?: number;
    readonly speedKmh?: number;
    /** Field 3 as it is, instead of `speedKmh` × 100. */
    readonly speedRaw?: number;
    readonly heartRate?: number;
  }): void {
    const writer = new BinaryWriter();
    if (values.power !== undefined) {
      writer.tag(1, WireType.Varint).uint32(values.power);
    }
    if (values.cadence !== undefined) {
      writer.tag(2, WireType.Varint).uint32(values.cadence);
    }
    const raw =
      values.speedRaw ??
      (values.speedKmh === undefined ? undefined : Math.round(values.speedKmh * 100));
    if (raw !== undefined) {
      writer.tag(3, WireType.Varint).uint32(raw);
    }
    if (values.heartRate !== undefined) {
      writer.tag(4, WireType.Varint).uint32(values.heartRate);
    }
    const message = writer.finish();
    const packet = new Uint8Array(1 + message.byteLength);
    packet[0] = 0x03;
    packet.set(message, 1);
    this.trainer.notify(ZWIFT_TRAINER_SERVICE_UUID, NOTIFY, packet);
  }

  private written(data: Uint8Array): undefined {
    if (RIDE_ON.every((byte, i) => data[i] === byte)) {
      this.rideOns.push(bytesToHex(data));
      const versioned = data.byteLength === 8 && data[6] === 0x02 && data[7] === 0x00;
      if (this.answers === 'any' || (this.answers === 'versioned' && versioned)) {
        queueMicrotask(() =>
          this.trainer.notify(
            ZWIFT_TRAINER_SERVICE_UUID,
            RESPONSE,
            new Uint8Array([...RIDE_ON, 0x02, 0x00]),
          ),
        );
      }
      return undefined;
    }
    if (data[0] === 0x04) {
      this.commands.push(decodeHubCommand(data));
    }
    return undefined;
  }
}

function decodeHubCommand(data: Uint8Array): SimulatedHubCommand {
  const reader = new BinaryReader(data.subarray(1));
  let simulation: SimulatedHubCommand['simulation'];
  let physical: SimulatedHubCommand['physical'];
  let powerTarget: number | undefined;
  while (reader.pos < reader.len) {
    const [field, wireType] = reader.tag();
    if (field === 3 && wireType === WireType.Varint) {
      powerTarget = reader.uint32();
    } else if (field === 4 && wireType === WireType.LengthDelimited) {
      const inner = new BinaryReader(reader.bytes());
      const v = { wind: 0, incline: 0, cwa: 0, crr: 0 };
      while (inner.pos < inner.len) {
        const [f, w] = inner.tag();
        if (f === 1 && w === WireType.Varint) v.wind = inner.sint32();
        else if (f === 2 && w === WireType.Varint) v.incline = inner.sint32();
        else if (f === 3 && w === WireType.Varint) v.cwa = inner.uint32();
        else if (f === 4 && w === WireType.Varint) v.crr = inner.uint32();
        else inner.skip(w, f);
      }
      simulation = {
        windSpeed: v.wind / 100,
        inclinePercent: v.incline / 100,
        cw: v.cwa / 10_000,
        crr: v.crr / 100_000,
      };
    } else if (field === 5 && wireType === WireType.LengthDelimited) {
      const inner = new BinaryReader(reader.bytes());
      const v = { ratio: 0, bike: 0, rider: 0 };
      while (inner.pos < inner.len) {
        const [f, w] = inner.tag();
        if (f === 2 && w === WireType.Varint) v.ratio = inner.uint32();
        else if (f === 4 && w === WireType.Varint) v.bike = inner.uint32();
        else if (f === 5 && w === WireType.Varint) v.rider = inner.uint32();
        else inner.skip(w, f);
      }
      physical = {
        gearRatio: v.ratio / 10_000,
        bikeMass: v.bike / 100,
        riderMass: v.rider / 100,
      };
    } else {
      reader.skip(wireType, field);
    }
  }
  return {
    hex: bytesToHex(data),
    ...(simulation ? { simulation } : {}),
    ...(physical ? { physical } : {}),
    ...(powerTarget === undefined ? {} : { powerTarget }),
  };
}
