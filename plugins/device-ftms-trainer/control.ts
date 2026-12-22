// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
  TrainerCommand,
  TrainerControl,
  TrainerControlChangedPayload,
  TrainerLoadSample,
  TrainerMode,
  TrainerShiftingMode,
  TrainerZwiftDataPayload,
} from '@ridrs/contracts';
import {
  CATCH_UP_DEFAULTS,
  type CatchUpInput,
  catchUpGap,
  catchUpGradient,
  pedalling,
} from './catch-up.ts';
import {
  NO_FEATURES,
  OP_CODES,
  type PowerRange,
  parseFeatures,
  parsePowerRange,
  parseResponse,
  quantized,
  RESULT_SUCCESS,
  type TrainerFeatures,
} from './control-point.ts';
import { blendedGradient, commandDue, freewheelUrgent } from './freewheel-command.ts';
import {
  COMPENSATION_DEFAULTS,
  compensationGradient,
  filterAcceleration,
} from './inertia-compensation.ts';
import { quantizedZwift } from './zwift.ts';
import { ZwiftShifting } from './zwift-shifting.ts';

/** The FTMS Fitness Machine Control Point, as the link names it (lowercase 16-bit). */
const FTMS_CONTROL_POINT = '2ad9';

export const CONTROL_DEFAULTS = Object.freeze({
  /** Simulation parameters at most this often, and only when they change (D5). */
  simulationIntervalMs: 1000,
  /** ERG targets and gear changes at once, but at most 4 per second (D5). */
  immediateIntervalMs: 250,
  /** Without a Supported Power Range: W. */
  powerRange: Object.freeze({ min: 0, max: 2000 }),
  /** Rise over run sent at most; the KICKR CORE itself simulates up to 16 % (ADR 0056). */
  gradientRange: Object.freeze({ min: -0.1, max: 0.2 }),
  /** A failed command of one kind is reported at most this often. */
  failureReportIntervalMs: 10_000,
  /** The bicycle's mass of the Zwift protocol; the rider's is the rest of the simulated mass (ADR 0134). */
  zwiftBikeMass: 10,
});

const INTERVALS = {
  immediate: CONTROL_DEFAULTS.immediateIntervalMs,
  regular: CONTROL_DEFAULTS.simulationIntervalMs,
} as const;

export interface TrainerDevice {
  readonly deviceId: string;
  readonly deviceName: string;
}

/** What the control does to the world: all of it within the turn that decided it. */
export interface TrainerControlOutputs {
  now(): number;
  /** Publishes `trainer.command`, then writes the bytes with response. */
  send(device: TrainerDevice, command: TrainerCommand): void;
  controlChanged(payload: TrainerControlChangedPayload): void;
  failed(message: string, details: Readonly<Record<string, unknown>>): void;
  lost(message: string, details: Readonly<Record<string, unknown>>): void;
  /** Runs `callback` in its own turn after `delayMs` of logical time. */
  after(delayMs: number, callback: () => void): void;
  /** What the trainer's Zwift service reported (`trainer.zwift-data`). */
  zwiftData(device: TrainerDevice, payload: Omit<TrainerZwiftDataPayload, 'deviceId'>): void;
  /** The wheel speed of a trainer that shifts by itself, in m/s (`measurement.trainer-speed`). */
  trainerSpeed(device: TrainerDevice, metersPerSecond: number): void;
}

const ZERO_BRAKE_SIMULATION: TrainerCommand = Object.freeze({
  kind: 'simulation',
  windSpeed: 0,
  gradient: 0,
  crr: 0,
  cw: 0,
});

/** The Zwift protocol's road while the workout halts: flat, nothing to push against. */
const ZERO_BRAKE_ZWIFT_SIMULATION: TrainerCommand = Object.freeze({
  kind: 'zwift-simulation',
  windSpeed: 0,
  gradient: 0,
  crr: 0,
  cw: 0,
});

function sameCommand(a: TrainerCommand | undefined, b: TrainerCommand): boolean {
  return a !== undefined && JSON.stringify(a) === JSON.stringify(b);
}

function clamp(value: number, range: { readonly min: number; readonly max: number }): number {
  return Math.min(range.max, Math.max(range.min, value));
}

/**
 * Control of one FTMS trainer (ADR 0056): takes control on every connection when the trainer can
 * be told a target, starts it with the ride, and chooses one output by mode and capability: the
 * ERG target, else the trainer load with the virtual gear (a gear source is there), else the plain
 * load. It never computes physics: it encodes, clamps and rate-limits on the logical clock.
 */
export class FtmsTrainerControl {
  private device: TrainerDevice | undefined;
  private linkUp = false;
  private features: TrainerFeatures = NO_FEATURES;
  private powerRange: PowerRange | undefined;
  private control: TrainerControl | undefined;
  private riding = false;
  private halted = false;
  private target: number | null = null;
  private load: TrainerLoadSample | undefined;
  /** The mode command sent last, resent after a reconnect. */
  private lastSent: TrainerCommand | undefined;
  private lastSimulationAt = Number.NEGATIVE_INFINITY;
  private lastImmediateAt = Number.NEGATIVE_INFINITY;
  private lastGearRatio: number | undefined;
  private published: string | undefined;
  private readonly failuresReportedAt = new Map<string, number>();
  /** A new ride or a toggle: nothing of the last one carries over. */
  private resetCompensation(): void {
    this.acceleration = 0;
    this.compensatedRatio = undefined;
    this.compensationHold = 0;
    this.pedallingFor = 0;
    this.addedGradient = 0;
  }

  /** The mass the simulation carries, rider and bicycle (kg), of the newest step. */
  private mass: number | undefined;
  /** The Zwift commands sent last: a trainer that shifts by itself is told what changed. */
  private lastZwiftSimulation: TrainerCommand | undefined;
  private lastZwiftPhysical: TrainerCommand | undefined;
  private lastZwiftSimulationAt = Number.NEGATIVE_INFINITY;
  private lastZwiftPhysicalAt = Number.NEGATIVE_INFINITY;
  private wasZwiftActive = false;
  /** The inertia compensation (ADR 0136): the rider's choice and the filtered acceleration of the virtual bike. */
  private compensating = false;
  private acceleration = 0;
  private compensatedRatio: number | undefined;
  /** The gradient the compensation added to the newest command (0: none or inactive). */
  private addedGradient = 0;
  private compensationHold = 0;
  private pedallingFor = 0;
  /** W at the wheel, of the newest `physics.state` (4 Hz): 0 while coasting or freewheeling. Tests that feed accelerations alone start pedalling. */
  private wheelPower = Number.POSITIVE_INFINITY;
  /** The catch-up assist (ADR 0137): the rider's choice and, while it runs, when it ends at the latest. */
  private catchingUp = false;
  private catchUpUntil: number | undefined;
  /** The gear ratio of the newest trainer load, to tell an upshift. */
  private catchUpRatio: number | undefined;
  /** The gradient the assist added to the newest command, and to the one sent last. */
  private catchUpAdded = 0;
  private catchUpSent = 0;
  /** The rider's cadence (rpm) and power (W) of the trainer's newest indoor bike data, the virtual bike's speed (m/s) of the newest step. */
  private riderCadence = 0;
  private riderPower = 0;
  private bikeSpeed = 0;
  /** The virtual freewheel's state and load at the last simulation sent: its changes go out at once. */
  private lastFreewheel: { readonly state: string; readonly load: number } | undefined;
  private readonly zwift: ZwiftShifting;

  constructor(private readonly outputs: TrainerControlOutputs) {
    this.zwift = new ZwiftShifting({
      now: () => outputs.now(),
      send: (command) => {
        if (this.device) {
          outputs.send(this.device, command);
        }
      },
      after: (delayMs, callback) => outputs.after(delayMs, callback),
      changed: () => this.zwiftChanged(),
      failed: (reason) => {
        outputs.failed(
          `The trainer "${this.device?.deviceName ?? ''}" does not take the Zwift commands (${reason}): ridrs shifts the gears itself`,
          { deviceId: this.device?.deviceId, reason },
        );
      },
      speed: (metersPerSecond) => {
        if (this.device) {
          outputs.trainerSpeed(this.device, metersPerSecond);
        }
      },
      data: (payload) => {
        if (this.device) {
          outputs.zwiftData(this.device, payload);
        }
      },
    });
  }

  /** The rider's choice of who shifts (`trainer.shifting-chosen`), at any time. */
  shiftingChosen(mode: TrainerShiftingMode): void {
    this.zwift.choose(mode);
  }

  /** The lowest and highest gear ratio of the drivetrain a ride starts with. */
  drivetrain(ratios: { readonly lowest: number; readonly highest: number } | undefined): void {
    this.zwift.drivetrain(ratios);
  }

  /** A packet of the trainer's Zwift service. */
  zwiftPacket(data: Uint8Array): void {
    this.zwift.packet(data);
  }

  /**
   * The Zwift state changed. When the trainer starts shifting, it gets everything at once; when it
   * stops, its gear goes (ratio 0 is plain simulation) and the FTMS load goes out again at once.
   */
  private zwiftChanged(): void {
    const active = this.zwift.active;
    if (active !== this.wasZwiftActive) {
      this.wasZwiftActive = active;
      this.lastZwiftSimulation = undefined;
      this.lastZwiftPhysical = undefined;
      if (!active && this.device && this.linkUp && this.mass !== undefined) {
        this.outputs.send(this.device, {
          kind: 'zwift-physical',
          gearRatio: 0,
          riderMass: this.riderMass(),
          bikeMass: CONTROL_DEFAULTS.zwiftBikeMass,
        });
        this.lastSent = undefined;
      }
      this.update(true);
      return;
    }
    this.publish();
  }

  private riderMass(): number {
    return Math.max(0, (this.mass ?? 0) - CONTROL_DEFAULTS.zwiftBikeMass);
  }

  /** A read of the Feature or the power range characteristic, or why it failed. */
  readResult(characteristicUuid: string, data: Uint8Array | undefined): void {
    if (characteristicUuid === '2acc') {
      this.features = data ? parseFeatures(data) : NO_FEATURES;
    } else if (characteristicUuid === '2ad8') {
      this.powerRange = data ? parsePowerRange(data) : undefined;
    }
  }

  connected(device: TrainerDevice, characteristics: readonly string[]): void {
    this.device = device;
    this.linkUp = true;
    this.lastZwiftSimulation = undefined;
    this.lastZwiftPhysical = undefined;
    this.wasZwiftActive = false;
    const settable = this.features.simulation || this.features.targetPower;
    if (!settable || !characteristics.includes('2ad9')) {
      this.setControl('unsupported');
    } else {
      this.setControl('requested');
      this.outputs.send(device, { kind: 'request-control' });
    }
    // After FTMS control is asked for: the Zwift handshake, when the rider chose the trainer's gears.
    this.zwift.connected(characteristics);
  }

  /** The link is not up (any state but `connected`). */
  disconnected(): void {
    if (!this.linkUp) {
      return;
    }
    this.linkUp = false;
    this.zwift.disconnected();
    const hadControl = this.control === 'granted' || this.control === 'requested';
    this.features = NO_FEATURES;
    this.powerRange = undefined;
    if (hadControl) {
      this.setControl('lost');
      this.outputs.lost(`Lost control of the trainer "${this.device?.deviceName ?? ''}"`, {
        deviceId: this.device?.deviceId,
      });
    }
  }

  /** An indication of the control point. */
  response(data: Uint8Array): void {
    const response = parseResponse(data);
    if (!response) {
      return;
    }
    if (response.result !== RESULT_SUCCESS) {
      this.reportFailure(response.opCode, response.resultName);
    }
    if (response.opCode !== OP_CODES.requestControl || this.control !== 'requested') {
      return;
    }
    if (response.result !== RESULT_SUCCESS) {
      this.setControl('refused');
      return;
    }
    this.setControl('granted');
    if (this.riding) {
      this.start(true);
    }
  }

  /**
   * A write the trainer refused or that never reached it. Writes to the Zwift control point are
   * told apart by their characteristic: their first byte is no FTMS op code.
   */
  writeFailed(data: Uint8Array, reason: string, characteristicUuid?: string): void {
    if (characteristicUuid !== undefined && characteristicUuid !== FTMS_CONTROL_POINT) {
      this.zwift.writeFailed(reason);
      return;
    }
    const opCode = data[0] ?? 0;
    this.reportFailure(opCode, reason);
    if (opCode === OP_CODES.requestControl && this.control === 'requested') {
      this.setControl('refused');
    }
  }

  rideStarted(): void {
    this.riding = true;
    this.resetCompensation();
    this.endCatchUp();
    this.catchUpRatio = undefined;
    this.load = undefined;
    if (this.control === 'granted') {
      this.start(false);
    }
  }

  rideFinished(): void {
    this.riding = false;
    this.halted = false;
    this.target = null;
    const device = this.device;
    if (this.zwift.active && device && this.linkUp) {
      // A flat road and no gear; the Zwift protocol is left in its plain simulation.
      const resistance = this.load?.resistance;
      this.sendZwift(device, {
        kind: 'zwift-simulation',
        windSpeed: 0,
        gradient: 0,
        crr: resistance?.rollingResistanceCoefficient ?? 0,
        cw: resistance?.windResistanceCoefficient ?? 0,
      });
      if (this.mass !== undefined) {
        this.sendZwift(device, {
          kind: 'zwift-physical',
          gearRatio: 0,
          riderMass: this.riderMass(),
          bikeMass: CONTROL_DEFAULTS.zwiftBikeMass,
        });
      }
      this.lastZwiftSimulation = undefined;
      this.lastZwiftPhysical = undefined;
    }
    if (this.control === 'granted' && device && this.linkUp && this.features.simulation) {
      // A flat road: out of ERG, nothing to push against, control kept for the next ride.
      const resistance = this.load?.resistance;
      this.sendMode(device, {
        kind: 'simulation',
        windSpeed: 0,
        gradient: 0,
        crr: resistance?.rollingResistanceCoefficient ?? 0,
        cw: resistance?.windResistanceCoefficient ?? 0,
      });
    }
    this.publish();
  }

  /** Whether the workout halted itself (ADR 0113): then without a target the brake lets go. */
  workoutHalted(halted: boolean): void {
    if (this.halted === halted) {
      return;
    }
    this.halted = halted;
    this.update(false);
  }

  targetPower(watts: number | null): void {
    this.target = watts;
    this.update(false);
  }

  /** The rider's choice of the inertia compensation (`trainer.compensation-chosen`), at any time. */
  compensationChosen(enabled: boolean): void {
    this.compensating = enabled;
    this.resetCompensation();
    this.publish();
  }

  /** The rider's choice of the catch-up assist (`trainer.catch-up-chosen`), at any time. */
  catchUpChosen(enabled: boolean): void {
    this.catchingUp = enabled;
    this.endCatchUp();
    this.update(false);
  }

  /** The trainer's indoor bike data: what the legs do, for the catch-up assist. */
  ridden(cadence: number | undefined, power: number | undefined): void {
    if (cadence !== undefined) {
      this.riderCadence = cadence;
    }
    if (power !== undefined) {
      this.riderPower = power;
    }
  }

  /** The virtual bike's speed of the newest step (m/s). */
  moved(speed: number): void {
    this.bikeSpeed = speed;
  }

  private endCatchUp(): void {
    this.catchUpUntil = undefined;
    this.catchUpAdded = 0;
  }

  /**
   * A change of the virtual gear: an upshift starts the catch-up assist (again), a downshift ends
   * it. Whether it adds anything is decided with each command (`catchUp`).
   */
  private geared(ratio: number | undefined): void {
    const previous = this.catchUpRatio;
    this.catchUpRatio = ratio;
    if (previous === undefined || ratio === undefined || ratio === previous) {
      return;
    }
    if (ratio < previous) {
      this.endCatchUp();
    } else if (this.catchingUp) {
      this.catchUpUntil = this.outputs.now() + CATCH_UP_DEFAULTS.maximumSeconds * 1000;
    }
  }

  /**
   * What the catch-up assist adds to the gradient now (ADR 0137, mode 2 only): after an upshift,
   * while the rider pedals and the pedals are behind the bike, in proportion to the gap. It ends
   * once they caught up, the rider stops, or its time is up; never with the virtual freewheel on.
   */
  private catchUp(load: TrainerLoadSample): number {
    const ratio = load.virtualGear?.ratio;
    if (
      !this.catchingUp ||
      this.catchUpUntil === undefined ||
      load.freewheel !== undefined ||
      ratio === undefined ||
      this.outputs.now() >= this.catchUpUntil
    ) {
      this.endCatchUp();
      return 0;
    }
    const input: CatchUpInput = {
      cadence: this.riderCadence,
      power: this.riderPower,
      ratio,
      speed: this.bikeSpeed,
    };
    const added = pedalling(CATCH_UP_DEFAULTS, input)
      ? catchUpGradient(CATCH_UP_DEFAULTS, catchUpGap(CATCH_UP_DEFAULTS, input))
      : 0;
    if (added === 0) {
      this.endCatchUp();
      return 0;
    }
    this.catchUpAdded = added;
    return added;
  }

  /**
   * The steps of a batch (10 ms apart): the virtual bike's acceleration and the virtual gear, for the
   * filter. After a change of the gear the acceleration is not counted for a while: in mode 2 the
   * virtual speed follows wheel x gear, so a shift jumps it, and that is not the crank's.
   */
  accelerated(
    steps: readonly {
      readonly acceleration: number;
      readonly ratio?: number;
      readonly freewheeling?: boolean;
    }[],
  ): void {
    if (!this.compensating) {
      return;
    }
    for (const step of steps) {
      if (
        step.ratio !== undefined &&
        this.compensatedRatio !== undefined &&
        step.ratio !== this.compensatedRatio
      ) {
        this.compensationHold = COMPENSATION_DEFAULTS.holdSeconds;
        this.acceleration = 0;
      }
      this.compensatedRatio = step.ratio ?? this.compensatedRatio;
      // The hold runs down whatever the rider does.
      if (this.compensationHold > 0) {
        this.compensationHold = Math.max(0, this.compensationHold - 0.01);
      }
      // Only while the rider pedals engaged: coasting, a stopped crank and the freewheel are not
      // his acceleration (and the virtual speed is taken over from the trainer on resuming).
      const pedalling = !step.freewheeling && this.wheelPower >= COMPENSATION_DEFAULTS.minimumPower;
      if (!pedalling) {
        this.pedallingFor = 0;
        this.acceleration = 0;
        continue;
      }
      this.pedallingFor += 0.01;
      if (this.compensationHold > 0 || this.pedallingFor < COMPENSATION_DEFAULTS.resumeSeconds) {
        continue;
      }
      this.acceleration = filterAcceleration(
        this.acceleration,
        step.acceleration,
        0.01,
        COMPENSATION_DEFAULTS.filterSeconds,
      );
    }
  }

  /** What the compensation adds to the gradient now (ADR 0136, mode 2 only); 0 while it is off or nothing is known. */
  private compensation(ratio: number | undefined, roadGradient: number): number {
    // Only with the virtual freewheel on (ADR 0136): without it the speed taken over from the
    // trainer's wheel made the bounds fail in 2.6 % of the runs (0.2 % with it).
    if (
      !this.compensating ||
      this.load?.freewheel === undefined ||
      ratio === undefined ||
      this.mass === undefined
    ) {
      this.addedGradient = 0;
      return 0;
    }
    this.addedGradient = compensationGradient(COMPENSATION_DEFAULTS, {
      ratio,
      mass: this.mass,
      acceleration: this.acceleration,
      roadGradient,
    });
    return this.addedGradient;
  }

  /** The power at the wheel of the newest `physics.state`: the compensation counts the acceleration only while the rider drives. */
  wheelPowered(watts: number): void {
    this.wheelPower = watts;
  }

  /** The mass the physics simulates, rider and bicycle in kg (`physics.state`). */
  simulatedMass(mass: number): void {
    this.mass = mass;
  }

  /** The newest trainer load of a ride's step batch. */
  loaded(load: TrainerLoadSample | undefined, mass?: number): void {
    if (load) {
      // The freewheel appears or disappears (switched, or the trainer's own shifting gained or
      // lost mid-ride): the compensation starts clean.
      if (
        this.load !== undefined &&
        (load.freewheel === undefined) !== (this.load.freewheel === undefined)
      ) {
        this.resetCompensation();
      }
      this.load = load;
      this.zwift.gearRatio(load.virtualGear?.ratio);
      this.geared(load.virtualGear?.ratio);
    }
    if (mass !== undefined) {
      this.mass = mass;
    }
    this.update(false);
  }

  private start(resend: boolean): void {
    const device = this.device;
    if (!device || !this.linkUp) {
      return;
    }
    this.outputs.send(device, { kind: 'start' });
    if (resend && this.lastSent) {
      this.sendMode(device, this.lastSent);
    }
    this.update(false);
  }

  private mode(): TrainerMode {
    if (this.control === 'granted' && this.target !== null && this.features.targetPower) {
      return 'erg';
    }
    // The Zwift protocol needs no FTMS control: it is its own channel (ADR 0134).
    if (this.zwift.active) {
      return 'zwift-simulation';
    }
    if (this.control !== 'granted') {
      return 'none';
    }
    return this.features.simulation ? 'simulation' : 'none';
  }

  private update(force: boolean): void {
    this.publish();
    const device = this.device;
    if (!this.riding || !device || !this.linkUp) {
      return;
    }
    const now = this.outputs.now();
    const mode = this.mode();
    if (mode === 'zwift-simulation') {
      if (this.load || this.halted) {
        this.updateZwift(device, force, now);
      }
      return;
    }
    if (this.control !== 'granted') {
      return;
    }
    if (mode === 'erg' && this.target !== null) {
      const range = this.powerRange ?? CONTROL_DEFAULTS.powerRange;
      const command = quantized({ kind: 'target-power', watts: clamp(this.target, range) });
      if (!force && sameCommand(this.lastSent, command)) {
        return;
      }
      if (now - this.lastImmediateAt >= CONTROL_DEFAULTS.immediateIntervalMs) {
        this.lastImmediateAt = now;
        this.sendMode(device, command);
      }
      return;
    }
    if (mode !== 'simulation') {
      return;
    }
    if (this.halted) {
      if (!force && sameCommand(this.lastSent, ZERO_BRAKE_SIMULATION)) {
        return;
      }
      if (!force && now - this.lastSimulationAt < CONTROL_DEFAULTS.immediateIntervalMs) {
        return;
      }
      this.sendMode(device, ZERO_BRAKE_SIMULATION);
      return;
    }
    if (!this.load) {
      return;
    }
    const gear = this.load.virtualGear;
    const load = gear ? this.load.resistanceWithVirtualGear : this.load.resistance;
    const freewheel = this.load.freewheel;
    const command = quantized({
      kind: 'simulation',
      windSpeed: load.windSpeed,
      gradient: clamp(blendedGradient(load.gradient, freewheel), CONTROL_DEFAULTS.gradientRange),
      crr: load.rollingResistanceCoefficient,
      cw: load.windResistanceCoefficient,
    });
    const shifted = gear?.ratio !== this.lastGearRatio;
    const fromErg = this.lastSent?.kind !== 'simulation';
    const fromHalt = sameCommand(this.lastSent, ZERO_BRAKE_SIMULATION);
    const urgent = shifted || fromErg || fromHalt || freewheelUrgent(this.lastFreewheel, freewheel);
    if (
      !force &&
      !commandDue(
        !sameCommand(this.lastSent, command),
        urgent,
        now - this.lastSimulationAt,
        INTERVALS,
      )
    ) {
      return;
    }
    this.lastFreewheel = freewheel;
    this.lastSimulationAt = now;
    this.lastGearRatio = gear?.ratio;
    this.sendMode(device, command);
  }

  /**
   * The trainer shifts by itself (ADR 0134): the road without the gear (the load the trainer
   * would apply with gear 1:1), then the gear ratio and the masses. The simulation at most once
   * a second and when it changes; a shift or a new mass at once, at most 4 per second.
   */
  private updateZwift(device: TrainerDevice, force: boolean, now: number): void {
    // Leaving ERG: both are sent again.
    if (this.lastSent?.kind === 'target-power') {
      this.lastZwiftSimulation = undefined;
      this.lastZwiftPhysical = undefined;
    }
    // The workout halted itself (ADR 0113): the brake lets go at once, as over FTMS.
    if (this.halted) {
      if (
        force ||
        (!sameCommand(this.lastZwiftSimulation, ZERO_BRAKE_ZWIFT_SIMULATION) &&
          now - this.lastZwiftSimulationAt >= CONTROL_DEFAULTS.immediateIntervalMs)
      ) {
        this.sendZwift(device, ZERO_BRAKE_ZWIFT_SIMULATION);
      }
      if (this.lastSent?.kind !== 'simulation') {
        this.lastSent = undefined;
      }
      return;
    }
    const load = this.load;
    if (!load) {
      return;
    }
    // The masses come from the physics state; without one nothing is known to be told.
    const physical =
      this.mass === undefined
        ? undefined
        : quantizedZwift({
            kind: 'zwift-physical',
            gearRatio: load.virtualGear?.ratio ?? 0,
            riderMass: this.riderMass(),
            bikeMass: CONTROL_DEFAULTS.zwiftBikeMass,
          });
    if (
      physical &&
      (force || !sameCommand(this.lastZwiftPhysical, physical)) &&
      (force || now - this.lastZwiftPhysicalAt >= CONTROL_DEFAULTS.immediateIntervalMs)
    ) {
      this.lastZwiftPhysical = physical;
      this.lastZwiftPhysicalAt = now;
      this.outputs.send(device, physical);
    }
    const road = load.resistance;
    // The virtual freewheel (ADR 0135) lowers the incline, never the gear ratio: that stays real.
    const simulation = quantizedZwift({
      kind: 'zwift-simulation',
      windSpeed: road.windSpeed,
      gradient: clamp(
        blendedGradient(
          road.gradient +
            this.compensation(load.virtualGear?.ratio, road.gradient) +
            this.catchUp(load),
          load.freewheel,
        ),
        CONTROL_DEFAULTS.gradientRange,
      ),
      crr: road.rollingResistanceCoefficient,
      cw: road.windResistanceCoefficient,
    });
    if (
      force ||
      commandDue(
        !sameCommand(this.lastZwiftSimulation, simulation),
        freewheelUrgent(this.lastFreewheel, load.freewheel) ||
          // Back from a halt: the road at once.
          sameCommand(this.lastZwiftSimulation, ZERO_BRAKE_ZWIFT_SIMULATION) ||
          // The assist starts, ends or moves by half a per cent: at once, like a shift.
          Math.abs(this.catchUpAdded - this.catchUpSent) >= 0.005 ||
          this.catchUpAdded > 0 !== this.catchUpSent > 0,
        now - this.lastZwiftSimulationAt,
        INTERVALS,
      )
    ) {
      this.lastFreewheel = load.freewheel;
      this.catchUpSent = this.catchUpAdded;
      this.sendZwift(device, simulation);
    }
    // ERG ended: the FTMS side holds the Zwift simulation as its last command.
    if (this.lastSent?.kind !== 'simulation') {
      this.lastSent = undefined;
    }
  }

  private sendZwift(device: TrainerDevice, command: TrainerCommand): void {
    if (command.kind === 'zwift-simulation') {
      this.lastZwiftSimulation = command;
      this.lastZwiftSimulationAt = this.outputs.now();
    }
    this.outputs.send(device, command);
  }

  private sendMode(device: TrainerDevice, command: TrainerCommand): void {
    this.lastSent = command;
    if (command.kind === 'simulation') {
      this.lastSimulationAt = this.outputs.now();
    }
    this.outputs.send(device, command);
  }

  private setControl(control: TrainerControl): void {
    this.control = control;
    this.publish();
  }

  /**
   * What the HUD shows of the compensation, coarse on purpose (the acceleration to 0.5 m/s², the
   * gradient to 0.5 %): the event is deduplicated on its payload and must not fire every batch. In
   * mode 1 the option does nothing and shows nothing.
   */
  private compensationStatus(applies: boolean): {
    applies: boolean;
    active: boolean;
    acceleration: number;
    added: number;
  } {
    if (!applies) {
      return { applies: false, active: false, acceleration: 0, added: 0 };
    }
    return {
      applies: true,
      active: this.addedGradient > 0,
      acceleration: Math.round(this.acceleration * 2) / 2,
      added: Math.round(this.addedGradient * 200) / 200,
    };
  }

  private publish(): void {
    const device = this.device;
    if (!device || this.control === undefined) {
      return;
    }
    const mode = this.mode();
    const payload: TrainerControlChangedPayload = {
      deviceId: device.deviceId,
      mode,
      control: this.control,
      features: { ...this.features },
      // Only once the rider chose the trainer's shifting: with ridrs shifting, the events are those of mode 1.
      ...(this.zwift.status.chosen === 'trainer' ? { shifting: this.zwift.status } : {}),
      ...(this.compensating
        ? { compensation: this.compensationStatus(mode === 'zwift-simulation') }
        : {}),
      ...(mode === 'erg' && this.target !== null ? { targetPower: this.target } : {}),
    };
    const key = JSON.stringify(payload);
    if (key !== this.published) {
      this.published = key;
      this.outputs.controlChanged(payload);
    }
  }

  private reportFailure(opCode: number, reason: string): void {
    const now = this.outputs.now();
    const kind = `0x${opCode.toString(16).padStart(2, '0')}`;
    const last = this.failuresReportedAt.get(kind);
    if (last !== undefined && now - last < CONTROL_DEFAULTS.failureReportIntervalMs) {
      return;
    }
    this.failuresReportedAt.set(kind, now);
    this.outputs.failed(
      `The trainer "${this.device?.deviceName ?? ''}" refused the command ${kind}: ${reason}`,
      { deviceId: this.device?.deviceId, opCode, reason },
    );
  }
}
