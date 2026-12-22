// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  bytesToHex,
  normalizeBleUuid,
  type TrainerShiftingMode,
  type TrainerZwiftDataPayload,
  type TrainerZwiftState,
  ZWIFT_RIDE_NOTIFY_CHARACTERISTIC_UUID,
} from '@ridrs/contracts';
import { parseZwiftPacket, type ZwiftCommand } from './zwift.ts';

export const ZWIFT_SHIFTING_DEFAULTS = Object.freeze({
  /** Zwift's own gear ratios (ADR 0057). What a trainer does with one beyond them is not known. */
  gearRatios: Object.freeze({ min: 0.75, max: 5.49 }),
  /** How long "RideOn" waits for its answer before the next variant, and then before giving up. */
  handshakeTimeoutMs: 2000,
  /** Consecutive failed writes to the Zwift control point before ridrs shifts itself again. */
  maxWriteFailures: 3,
  /**
   * The unit of field 3 of the riding data (ADR 0134): `auto` picks km/h × 100 or m/s × 100 by
   * which fits the speed that cadence, gear ratio and wheel circumference give; `kmh` or `ms`
   * fix it, once the first real ride has shown which it is.
   */
  speedUnit: 'auto' as 'auto' | 'kmh' | 'ms',
  /** The wheel's circumference in m, for the plausibility estimate only (the KICKR's is about 2.1). */
  wheelCircumference: 2.1,
  /** The gear ratio assumed until the first one is known: the real gear, 34/14. */
  assumedRatio: 34 / 14,
  /** A speed counts when it is within these factors of the estimate cadence × ratio × circumference. */
  corridor: Object.freeze({ min: 0.55, max: 1.8 }),
});

export interface JudgedSpeed {
  readonly metersPerSecond?: number;
  readonly unit?: 'km/h' | 'm/s';
  readonly note: string;
}

/**
 * Whether the riding data's speed can be the wheel's (B1 of the review of ADR 0134). Its unit is
 * not known, and a trainer may send 0. It is trusted only if it is above 0 while the rider
 * pedals, and within a corridor around cadence × gear ratio × circumference: when pedalling, the
 * wheel of a trainer that applies the gear turns at that speed. Otherwise the ride integrates the
 * power as in the app's mode, and says why. `trusted` is the unit that was trusted last. The
 * plugin and the study of ADR 0135 (mode 2 without the freewheel) both call this.
 */
export function judgeZwiftSpeed(
  raw: number,
  values: { readonly power?: number; readonly cadence?: number },
  ratio: number,
  trusted: 'km/h' | 'm/s' | undefined,
): JudgedSpeed {
  const pedalling = (values.power ?? 0) > 0 || (values.cadence ?? 0) > 0;
  if (raw <= 0) {
    return { note: pedalling ? 'speed field 0 while pedalling: integrating' : 'speed field 0' };
  }
  const candidates: { unit: 'km/h' | 'm/s'; value: number }[] = [
    { unit: 'km/h', value: raw / 100 / 3.6 },
    { unit: 'm/s', value: raw / 100 },
  ];
  const fixed = ZWIFT_SHIFTING_DEFAULTS.speedUnit;
  const allowed = candidates.filter(
    (c) => fixed === 'auto' || (fixed === 'kmh') === (c.unit === 'km/h'),
  );
  const cadence = values.cadence ?? 0;
  const estimate = (cadence * ratio * ZWIFT_SHIFTING_DEFAULTS.wheelCircumference) / 60;
  if (estimate <= 0) {
    // Not pedalling: no estimate. Only a unit already trusted may read the coasting wheel.
    const known = allowed.find((c) => c.unit === trusted);
    return known
      ? { metersPerSecond: known.value, unit: known.unit, note: `coasting, ${known.unit}` }
      : { note: 'no cadence to check the speed against: integrating' };
  }
  const { min, max } = ZWIFT_SHIFTING_DEFAULTS.corridor;
  const fits = allowed
    .filter((c) => c.value >= min * estimate && c.value <= max * estimate)
    .sort(
      (a, b) =>
        Math.abs(Math.log(a.value / estimate)) - Math.abs(Math.log(b.value / estimate)) ||
        Number(b.unit === trusted) - Number(a.unit === trusted),
    );
  const best = fits[0];
  if (!best) {
    return { note: `speed field ${raw} fits no unit near ${estimate.toFixed(1)} m/s: integrating` };
  }
  return {
    metersPerSecond: best.value,
    unit: best.unit,
    note: `read as ${best.unit}, estimate ${estimate.toFixed(1)} m/s`,
  };
}

/** What the Zwift shifting does to the world, within the turn that decided it. */
export interface ZwiftShiftingOutputs {
  now(): number;
  send(command: ZwiftCommand): void;
  /** Runs `callback` in its own turn after `delayMs` of logical time. */
  after(delayMs: number, callback: () => void): void;
  /** The state or the choice changed (the control publishes it). */
  changed(): void;
  /** Wheel speed of the trainer in m/s, while the trainer shifts and the speed is plausible. */
  speed(metersPerSecond: number): void;
  /** A write to the Zwift control point failed too often: ridrs shifts itself again. */
  failed(reason: string): void;
  data(payload: Omit<TrainerZwiftDataPayload, 'deviceId'>): void;
}

const NOTIFY = normalizeBleUuid(ZWIFT_RIDE_NOTIFY_CHARACTERISTIC_UUID);

/**
 * The handshake and the packets of the Zwift trainer service (ADR 0134), for one connection. It
 * knows nothing of loads or rates: it says whether the trainer shifts by itself (`active`), and
 * turns what the trainer reports into data and a wheel speed.
 *
 * Nothing is written to the trainer's Zwift service while the rider chose ridrs' own gears: the
 * handshake starts when the rider chooses the trainer's, on connection or later, also during a ride.
 */
export class ZwiftShifting {
  private chosen: TrainerShiftingMode = 'app';
  private offered = false;
  private linkUp = false;
  private state: TrainerZwiftState = 'not-offered';
  /** 0: the 6-byte "RideOn" was sent, 1: the 8-byte one. */
  private attempt = 0;
  /** Bumped by every handshake, so that the timeout of an old one does nothing. */
  private generation = 0;
  private writeFailures = 0;
  /** The gear ratio the trainer was last told, for the plausibility of its speed. */
  private ratio = ZWIFT_SHIFTING_DEFAULTS.assumedRatio;
  /** The unit that was trusted last, tried first. */
  private unit: 'km/h' | 'm/s' | undefined;
  /** The ride's drivetrain has gears beyond Zwift's ratios: ridrs shifts, for the whole ride. */
  private gearsOutOfRange = false;

  constructor(private readonly outputs: ZwiftShiftingOutputs) {}

  get status(): {
    readonly chosen: TrainerShiftingMode;
    readonly active: TrainerShiftingMode;
    readonly zwift: TrainerZwiftState;
  } {
    const zwift =
      this.state === 'ready' && this.gearsOutOfRange ? 'gears-out-of-range' : this.state;
    return { chosen: this.chosen, active: this.active ? 'trainer' : 'app', zwift };
  }

  /** The trainer shifts by itself: chosen, offered and answered, with gears it is known to take. */
  get active(): boolean {
    return (
      this.linkUp && this.chosen === 'trainer' && this.state === 'ready' && !this.gearsOutOfRange
    );
  }

  /** The rider's choice, at any time. */
  choose(mode: TrainerShiftingMode): void {
    if (mode === this.chosen) {
      return;
    }
    this.chosen = mode;
    if (mode === 'trainer') {
      if (this.linkUp && this.offered && this.state !== 'ready') {
        this.handshake();
      }
    } else if (this.state === 'handshaking') {
      // Asked, and not wanted any more.
      this.generation += 1;
      this.state = 'idle';
    }
    this.outputs.changed();
  }

  /**
   * The lowest and highest gear ratio of the ride's drivetrain; none for ridrs' own 24 gears, which
   * are Zwift's. The whole drivetrain decides, so that no single shift changes who shifts.
   */
  drivetrain(ratios: { readonly lowest: number; readonly highest: number } | undefined): void {
    const { min, max } = ZWIFT_SHIFTING_DEFAULTS.gearRatios;
    const outOfRange = ratios !== undefined && (ratios.lowest < min || ratios.highest > max);
    if (outOfRange !== this.gearsOutOfRange) {
      this.gearsOutOfRange = outOfRange;
      this.outputs.changed();
    }
  }

  /** The virtual gear ratio the trainer applies (the load's; 0 or none: the real gear). */
  gearRatio(ratio: number | undefined): void {
    this.ratio = ratio && ratio > 0 ? ratio : ZWIFT_SHIFTING_DEFAULTS.assumedRatio;
  }

  /**
   * A write to the Zwift control point failed. After a few in a row the trainer is taken to not
   * be listening: ridrs shifts itself again, visibly (`no-answer`).
   */
  writeFailed(reason: string): void {
    this.writeFailures += 1;
    if (
      this.writeFailures >= ZWIFT_SHIFTING_DEFAULTS.maxWriteFailures &&
      (this.state === 'ready' || this.state === 'handshaking')
    ) {
      this.generation += 1;
      this.state = 'no-answer';
      this.outputs.failed(reason);
      this.outputs.changed();
    }
  }

  /** A connection, with the characteristics the link subscribed to. */
  connected(characteristics: readonly string[]): void {
    this.linkUp = true;
    this.writeFailures = 0;
    this.unit = undefined;
    this.offered = characteristics.includes(NOTIFY);
    this.generation += 1;
    this.state = this.offered ? 'idle' : 'not-offered';
    if (this.offered && this.chosen === 'trainer') {
      this.handshake();
    }
    this.outputs.changed();
  }

  disconnected(): void {
    if (!this.linkUp) {
      return;
    }
    this.linkUp = false;
    this.generation += 1;
    this.state = this.offered ? 'idle' : 'not-offered';
    this.outputs.changed();
  }

  /** A packet of the Zwift service: `…0002` (riding data) or `…0004` (answers). */
  packet(bytes: Uint8Array): void {
    this.writeFailures = 0;
    const parsed = parseZwiftPacket(bytes);
    switch (parsed.kind) {
      case 'ride-on':
        this.outputs.data({ kind: 'ride-on', data: bytesToHex(bytes) });
        if (this.state === 'handshaking' || this.state === 'no-answer') {
          // A late answer counts as well.
          this.generation += 1;
          this.state = 'ready';
          this.outputs.changed();
        }
        return;
      case 'riding-data': {
        const { kind, speedRaw, ...values } = parsed;
        const speed =
          speedRaw === undefined
            ? undefined
            : judgeZwiftSpeed(speedRaw, values, this.ratio, this.unit);
        if (speed?.unit !== undefined) {
          this.unit = speed.unit;
        }
        this.outputs.data({
          kind,
          ...values,
          ...(speedRaw === undefined ? {} : { speedRaw }),
          ...(speed?.metersPerSecond === undefined
            ? {}
            : { speed: speed.metersPerSecond, speedUnit: speed.unit }),
          speedNote: speed?.note ?? 'no speed field',
        });
        if (speed?.metersPerSecond !== undefined && this.active) {
          this.outputs.speed(speed.metersPerSecond);
        }
        return;
      }
      case 'unknown':
        this.outputs.data({
          kind: 'unknown',
          opCode: parsed.opCode,
          data: bytesToHex(bytes.subarray(0, 32)),
        });
        return;
      case 'malformed':
        this.outputs.data({
          kind: 'malformed',
          opCode: parsed.opCode,
          data: bytesToHex(bytes.subarray(0, 32)),
          reason: parsed.reason,
        });
        return;
    }
  }

  private handshake(): void {
    this.attempt = 0;
    this.generation += 1;
    this.state = 'handshaking';
    this.sendRideOn();
  }

  private sendRideOn(): void {
    const generation = this.generation;
    this.outputs.send({ kind: 'zwift-ride-on', versioned: this.attempt > 0 });
    this.outputs.after(ZWIFT_SHIFTING_DEFAULTS.handshakeTimeoutMs, () => {
      if (generation !== this.generation || this.state !== 'handshaking') {
        return;
      }
      if (this.attempt === 0) {
        // The 6-byte "RideOn" of the clients, then the 8-byte one the Zwift app writes.
        this.attempt = 1;
        this.sendRideOn();
        return;
      }
      this.state = 'no-answer';
      this.outputs.changed();
    });
  }
}
