// SPDX-License-Identifier: AGPL-3.0-or-later

import { dampedDistance } from '../../../packages/temporal/src/damping.ts';
/*
 * The reference simulation of the freewheel study (ADR 0135): what a rider feels and transfers on
 * a real road bicycle against the simulation (KICKR CORE + the ridrs app), second by second.
 *
 * Both worlds are driven by the same rider, who has an intent over time (target power, coasting,
 * the gear), possibly reacting to what he feels (his own speed, gradient and cadence), and a leg
 * model (torque limit, torque slew, cadence limit). All states are 1-D: crank speed `w` (rad/s)
 * and the speed of the body the crank drives through the freehub (the bike on the road, the
 * flywheel on the trainer). The freehub couples crank and body only while the crank would drive
 * the body (c·w >= u) and the rider pushes; else both turn on their own.
 *
 * Trainer model: fitted in plans/trainer-resistance-investigation.md (experiments/trainer-resistance):
 * flywheel speed 1.218 · cadence · 34/14 · 2.105 m / 60, brake force m_K g (G + Crr) + ½ cw v²
 * with m_K about 80 kg, a floor of about 9 N, an effective inertia of 80 - 90 kg at its own speed,
 * telemetry at 1 Hz (averaged over the second, late) and a command latency. `brakeBias` and the
 * rider's power surges are calibrated to the recording (calibration.ts).
 *
 * The app is not re-implemented: it calls the production functions (`integrate`,
 * `advanceWithFreewheel`, `loadWithVirtualGear`, `blendedGradient`, `freewheelUrgent` and, for the
 * trainer's speed in mode 2, `judgeZwiftSpeed`). Only `followWheel`, the mode 2 "off" variant
 * from before ADR 0149, is kept here (`follow-wheel.ts`).
 */
import {
  blendedGradient,
  commandDue,
  freewheelUrgent,
} from '../../../plugins/device-ftms-trainer/freewheel-command.ts';
import {
  COMPENSATION_DEFAULTS,
  type CompensationParams,
  compensationGradient,
  filterAcceleration,
} from '../../../plugins/device-ftms-trainer/inertia-compensation.ts';
import { judgeZwiftSpeed } from '../../../plugins/device-ftms-trainer/zwift-shifting.ts';
import { loadWithVirtualGear } from '../../../plugins/physics-trainer-load/trainer-load.ts';
import {
  advanceWithFreewheel,
  FREEWHEEL_DEFAULTS,
  FREEWHEEL_START,
  type FreewheelParams,
  type FreewheelState,
} from '../../../plugins/physics-virtual-speed/freewheel.ts';
import { integrate } from '../../../plugins/physics-virtual-speed/integrator.ts';
import { followWheel, wheelRampSeconds } from './follow-wheel.ts';

export const GRAVITY = 9.80665;
export const CIRCUMFERENCE = 2.105;
export const WHEEL_RADIUS = CIRCUMFERENCE / (2 * Math.PI);
export const REAL_RATIO = 34 / 14;
const RPM = 60 / (2 * Math.PI);

/** The real bicycle and rider (the defaults of the profile and the garage: 81 + 10 kg). */
export const BIKE = Object.freeze({
  mass: 91,
  crr: 0.004,
  cda: 0.32,
  airDensity: 1.2,
  efficiency: 0.975,
  /** The wheels' inertia as a mass at the rim, kg (two wheels of a road bike, about 1.5 kg). */
  wheelInertia: 1.5,
});

/** The leg model: what a rider can do, and how his power surges. */
export const RIDER = Object.freeze({
  maxTorque: 130,
  /** N·m/s the torque may rise and fall. */
  torqueRise: 700,
  torqueFall: 2500,
  /** Cadence above which power fades to 0 at +20 rpm. */
  maxCadence: 130,
  /** rad/s² the legs spin the free crank up. */
  spinUp: 22,
  /** s, the time constant of a stopped crank. */
  coastDecay: 0.5,
  /** The crank's own inertia against which the spin-up is made, kg·m². */
  crankInertia: 0.35,
  preferredCadence: 90,
  /** Fraction of the target power the power surges by, two sines (periods in s): calibrated. */
  surge: Object.freeze({ amplitudeA: 0.18, periodA: 6.7, amplitudeB: 0.1, periodB: 2.9 }),
});

export interface TrainerModel {
  /** kg in the brake law. */
  brakeMass: number;
  /** Multiplies the brake force of the FTMS law (calibrated to the recording; 1 is the fit). */
  brakeBias: number;
  /** kg-equivalent of the flywheel at its own speed. */
  inertiaMass: number;
  /** N at the flywheel. */
  floorForce: number;
  /** s, from the app's command to the brake. */
  latency: number;
  /** s, telemetry period of power, cadence and speed: each report is the mean of its period. */
  telemetryPeriod: number;
  /** s, how late a report arrives. */
  telemetryLatency: number;
  /** Whether the trainer emulates the virtual bike's inertia in mode 2. */
  inertiaEmulation: 'none' | 'ideal';
  /** The flywheel's turns per crank turn, relative to the gear ratio 34/14. */
  kappa: number;
  /** The KICKR reports its cadence from the flywheel, with this relative jitter: measured on the recording, 3 % (p1/p99 against its 7 s median), never more than 20 %. */
  cadenceNoise: number;
}

export const KICKR_CORE: TrainerModel = Object.freeze({
  brakeMass: 80,
  brakeBias: 1.2,
  inertiaMass: 85,
  floorForce: 9,
  latency: 0.4,
  telemetryPeriod: 1,
  telemetryLatency: 0.4,
  inertiaEmulation: 'none',
  kappa: 1.218,
  cadenceNoise: 0.03,
});

export interface Intent {
  /** Whether the rider pedals (else coasts with the crank stopped). */
  readonly pedal: boolean;
  /** W at the crank, as far as the legs allow. */
  readonly power: number;
  /** The virtual gear ratio the rider has selected. */
  readonly gear: number;
  /** Whether the power surges around the target (a recorded power already does). */
  readonly surge?: boolean;
  /**
   * A rider who pushes a feel, not a number: this crank torque (N·m, up to his cadence limit),
   * whatever the power then is. `power` only has to be positive.
   */
  readonly torque?: number;
}

/** What the rider feels in his own world: his speed, the road, his cadence. */
export interface RiderView {
  readonly speed: number;
  readonly gradient: number;
  /** rpm */
  readonly cadence: number;
}

export interface Rider {
  intent(time: number, view: RiderView): Intent;
}

export interface Scenario {
  readonly id: string;
  readonly title: string;
  /** The group it belongs to for the weights and the tables. */
  readonly group: ScenarioGroup;
  /** Relative weight in the cost within its group. */
  readonly weight: number;
  readonly duration: number;
  /** m/s at the start; both worlds start rolling at it with the crank turning along. */
  readonly speed0: number;
  /** Gradient as rise over run at a distance on the road. */
  gradientAt(distance: number): number;
  /** A new rider for one run: riders keep state (their last shift). */
  createRider(): Rider;
  /** Times at which the rider resumes pedalling after coasting: engagement is timed after them. */
  readonly resumes?: readonly number[];
  /**
   * rpm: the simulation starts with the crank (and so the flywheel) at this cadence instead of the
   * one that belongs to the speed in the gear: a trainer's cadence is not tied to the virtual speed.
   * The real road is always coupled.
   */
  readonly startCadence?: number;
  /** Spans of time in which the trainer's reports say a cadence of 0 although the rider pedals. */
  readonly cadenceDropouts?: readonly (readonly [number, number])[];
}

export type ScenarioGroup =
  | 'steady'
  | 'start-sprint'
  | 'transition'
  | 'coast'
  | 'shift'
  | 'gpx'
  | 'amalfi-synthetic'
  | 'amalfi-recording';

export interface Series {
  readonly dt: number;
  /** N·m the rider's legs deliver at the crank. */
  readonly torque: Float64Array;
  /** N·m the rider pushes against in steady state: the static load at the crank (0 when free). */
  readonly resist: Float64Array;
  readonly cadence: Float64Array;
  /** m/s, of the bike (real) or the app's virtual bike (simulation). */
  readonly speed: Float64Array;
  /** W the rider gives (at the crank, while it drives the body). */
  readonly power: Float64Array;
  /** W the rider gives into a crank that does not drive the virtual bike (freewheeling). */
  readonly lostPower: Float64Array;
  /** 1 while the pedals drive the body. */
  readonly engaged: Uint8Array;
  /** The load commanded to the trainer, as a gradient (simulation only). */
  readonly command: Float64Array;
  /** The pedal speed the app judged by (simulation only), m/s. */
  readonly pedalSpeed: Float64Array;
  readonly freewheel: Uint8Array;
  /** The rider's virtual gear ratio. */
  readonly gear: Float64Array;
  /** The cadence the app held (simulation only), rpm. */
  readonly reported: Float64Array;
}

function allocate(steps: number, dt: number): Series {
  return {
    dt,
    torque: new Float64Array(steps),
    resist: new Float64Array(steps),
    cadence: new Float64Array(steps),
    speed: new Float64Array(steps),
    power: new Float64Array(steps),
    lostPower: new Float64Array(steps),
    engaged: new Uint8Array(steps),
    command: new Float64Array(steps),
    pedalSpeed: new Float64Array(steps),
    freewheel: new Uint8Array(steps),
    gear: new Float64Array(steps),
    reported: new Float64Array(steps),
  };
}

/** Deterministic jitter in [-1, 1] for the n-th report. */
const jitter = (n: number): number => {
  const x = Math.sin(n * 78.233 + 1.7) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
};

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** The road force on a body of `mass` at speed `u` on gradient `g`: gravity, rolling, air. */
export function roadForce(u: number, g: number, mass: number): number {
  const theta = Math.atan(g);
  return (
    mass * GRAVITY * Math.sin(theta) +
    BIKE.crr * mass * GRAVITY * Math.cos(theta) +
    0.5 * BIKE.airDensity * BIKE.cda * u * u
  );
}

/** The speed at which `power` holds steady on gradient `g`, by bisection. */
export function steadySpeed(power: number, g: number): number {
  let lo = 0;
  let hi = 30;
  for (let i = 0; i < 60; i += 1) {
    const mid = (lo + hi) / 2;
    if ((power * BIKE.efficiency) / Math.max(mid, 0.5) > roadForce(mid, g, BIKE.mass)) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Tuned by `calibration.ts`; mutable only for that. */
export const RIDER_TUNING = {
  surgeScale: 1,
  /**
   * 0: the rider holds a power at whatever cadence the load gives; 1: he holds the torque of that
   * power at his preferred cadence. Riders are in between: they push a feel, not a number.
   */
  torqueHabit: 0.6,
  /** The preferred cadence drifts by this fraction around 90 rpm, period 37 s: a rider's feel moves. */
  cadenceDrift: 0.15,
};

/** The rider's power surging around his target: the same function of time in both worlds. */
function surged(power: number, time: number): number {
  const { amplitudeA, periodA, amplitudeB, periodB } = RIDER.surge;
  return (
    power *
    Math.max(
      0,
      1 +
        RIDER_TUNING.surgeScale *
          (amplitudeA * Math.sin((2 * Math.PI * time) / periodA) +
            amplitudeB * Math.sin((2 * Math.PI * time) / periodB + 1.3)),
    )
  );
}

/** The rider's leg: torque slewed toward what the intent asks at this crank speed. */
class Legs {
  torque = 0;
  desired(power: number, pedal: boolean, w: number, time: number, torque?: number): number {
    if (!pedal || power <= 0) return 0;
    const rpm = w * RPM;
    const fade = clamp((RIDER.maxCadence + 20 - rpm) / 20, 0, 1);
    if (torque !== undefined) return Math.min(torque * fade, RIDER.maxTorque);
    const preferred =
      (RIDER.preferredCadence / RPM) *
      (1 + RIDER_TUNING.cadenceDrift * Math.sin((2 * Math.PI * time) / 37));
    const h = RIDER_TUNING.torqueHabit;
    // Below his preferred cadence he holds the power (pushes harder as it falls); above it, he
    // holds the torque more than the power.
    const wEff = w < preferred ? Math.max(w, 3) : w ** (1 - h) * preferred ** h;
    return Math.min((power * fade) / wEff, RIDER.maxTorque);
  }
  update(
    power: number,
    pedal: boolean,
    w: number,
    dt: number,
    time: number,
    torque?: number,
  ): number {
    const want = this.desired(power, pedal, w, time, torque);
    const rate = want > this.torque ? RIDER.torqueRise : RIDER.torqueFall;
    this.torque += clamp(want - this.torque, -rate * dt, rate * dt);
    return this.torque;
  }
}

/** The shared free-crank behaviour: coasting stops it, pedalling spins it up toward the body. */
function freeCrank(
  w: number,
  pushing: boolean,
  bodyCrank: number,
  dt: number,
): { w: number; spin: number } {
  if (!pushing) {
    return { w: w * Math.exp(-dt / RIDER.coastDecay), spin: 0 };
  }
  const preferred = RIDER.preferredCadence / RPM;
  const target = Math.min(Math.max(preferred, bodyCrank * 1.02), (RIDER.maxCadence + 15) / RPM);
  const next = Math.min(target, w + RIDER.spinUp * dt);
  return { w: next, spin: RIDER.crankInertia * ((next - w) / dt) };
}

/** The real road: the bike's speed `u` rides on the crank through the freehub. */
export function simulateReal(scenario: Scenario, dt: number): Series {
  const steps = Math.round(scenario.duration / dt);
  const out = allocate(steps, dt);
  const legs = new Legs();
  const rider = scenario.createRider();
  const mass = BIKE.mass + BIKE.wheelInertia;
  let u = scenario.speed0;
  let s = 0;
  let w = 0;
  let engaged = false;
  let cadence = 0;
  for (let k = 0; k < steps; k += 1) {
    const t = k * dt;
    const g = scenario.gradientAt(s);
    const intent = rider.intent(t, { speed: u, gradient: g, cadence });
    if (k === 0 && intent.pedal) {
      w = u / (intent.gear * WHEEL_RADIUS);
      engaged = true;
    }
    const c = intent.gear * WHEEL_RADIUS;
    const power = intent.surge === false ? intent.power : surged(intent.power, t);
    const free = -roadForce(u, g, BIKE.mass) / mass;
    const pushing = intent.pedal && intent.power > 0;
    if (engaged && pushing) w = u / c;
    if (!pushing) engaged = false;
    let tau = 0;
    let spin = 0;
    let resist = 0;
    if (pushing && (engaged || c * w >= u)) {
      engaged = true;
      tau = legs.update(power, true, w, dt, t, intent.torque);
      const accel = (BIKE.efficiency * tau - roadForce(u, g, BIKE.mass) * c) / (mass * c * c);
      // The freehub lets go when holding the bike to the crank would slow it below what it does
      // rolling on its own (gravity running ahead of the legs), or when the legs spin out.
      if (accel * c < free - 1e-9 || w * RPM > RIDER.maxCadence + 20) {
        engaged = false;
      } else {
        w = Math.max(0, w + accel * dt);
        u = c * w;
        resist = Math.max(0, (roadForce(u, g, BIKE.mass) * c) / BIKE.efficiency);
      }
    }
    if (!engaged) {
      legs.torque = Math.max(0, legs.torque - RIDER.torqueFall * dt);
      u = Math.max(0, u + free * dt);
      const f = freeCrank(w, pushing, u / c, dt);
      w = f.w;
      spin = f.spin;
      if (pushing && c * w >= u) engaged = true;
    }
    s += u * dt;
    cadence = w * RPM;
    out.torque[k] = engaged ? tau : spin;
    out.resist[k] = engaged ? resist : 0;
    out.cadence[k] = cadence;
    out.speed[k] = u;
    out.power[k] = engaged ? tau * w : 0;
    out.engaged[k] = engaged ? 1 : 0;
    out.gear[k] = intent.gear;
  }
  return out;
}

export type Mode = 1 | 2;

export interface Config {
  readonly mode: Mode;
  /** The virtual freewheel option; off is the behaviour before it. */
  readonly freewheel: boolean;
  /** The state machine's parameters (production type). */
  readonly params: FreewheelParams;
  /** The gradient commanded while freewheeling. */
  readonly freewheelGradient: number;
  /** Mode 2: the gear ratio sent while freewheeling, `real` or the lightest the protocol takes. */
  readonly freewheelRatio: 'real' | 'lightest';
  /** The inertia compensation (ADR 0136); absent: off. */
  readonly compensation?: CompensationParams;
}

export const NO_ALIGNMENT: FreewheelParams = Object.freeze({
  engageMargin: 1.5,
  engageRelative: 0,
  hysteresis: 0.5,
  hysteresisRelative: 0,
  rampSeconds: 3,
  alignmentGain: 0,
  alignmentDeadband: 0.2,
  power: 'ignore',
  powerThreshold: 30,
  powerSmoothing: 1.5,
});

export const DEFAULT_CONFIG: Config = Object.freeze({
  mode: 1,
  freewheel: false,
  params: NO_ALIGNMENT,
  freewheelGradient: -0.1,
  freewheelRatio: 'real',
});

const GRADIENT_MIN = -0.1;
const GRADIENT_MAX = 0.2;
const CW = BIKE.airDensity * BIKE.cda;
/** The lightest gear ratio of the Zwift protocol (0.75), for the sweep of m6. */
const LIGHTEST_RATIO = 0.75;

interface Sample {
  readonly at: number;
  readonly power: number;
  readonly cadence: number;
  /** The flywheel's speed expressed as a virtual speed in the selected gear (trainer speed). */
  readonly flywheel: number;
}

interface Applied {
  readonly at: number;
  readonly gradient: number;
  readonly ratio: number;
}

/** The simulation: rider on the trainer, the trainer's flywheel and brake, and the app. */
export function simulateSim(
  scenario: Scenario,
  config: Config,
  trainer: TrainerModel,
  dt: number,
): Series {
  const steps = Math.round(scenario.duration / dt);
  const out = allocate(steps, dt);
  const legs = new Legs();
  const rider = scenario.createRider();
  const cK = trainer.kappa * REAL_RATIO * WHEEL_RADIUS;
  const inertiaCrank = trainer.inertiaMass * cK * cK;
  const floorTorque = trainer.floorForce * cK;

  let w = 0;
  let uK = 0;
  let engaged = false;
  let cadence = 0;
  // The app.
  let v = scenario.speed0;
  let s = 0;
  let fw: FreewheelState = FREEWHEEL_START;
  let lastSend = Number.NEGATIVE_INFINITY;
  let sentGradient = Number.NaN;
  let sentRatio = Number.NaN;
  let lastGear = Number.NaN;
  let lastSentFreewheel: { state: string; load: number } | undefined;
  let following = false;
  let accelFiltered = 0;
  let compensationHold = 0;
  let pedallingFor = 0;
  let compensatedGear: number | undefined;
  let rampLeft = 0;
  const applied: Applied[] = [{ at: -1, gradient: 0, ratio: 1 }];
  let current: Applied = applied[0] as Applied;
  let nextSample = trainer.telemetryPeriod;
  let sumPower = 0;
  let sumCadence = 0;
  let count = 0;
  let reports = 0;
  const queue: Sample[] = [];
  let seen: Sample = { at: 0, power: 0, cadence: 0, flywheel: 0 };
  let seenBefore = seen;
  let wheelSpeed: number | undefined;
  let trustedUnit: 'km/h' | 'm/s' | undefined = 'km/h';
  let lastWheelSpeed: number | undefined;

  for (let k = 0; k < steps; k += 1) {
    const t = k * dt;
    const road = scenario.gradientAt(s);
    const intent = rider.intent(t, { speed: v, gradient: road, cadence });
    if (k === 0) {
      // A rider who starts coasting has just been pedalling: the flywheel turns as at 90 rpm.
      w = intent.pedal
        ? scenario.startCadence !== undefined
          ? scenario.startCadence / RPM
          : scenario.speed0 / (intent.gear * WHEEL_RADIUS)
        : 0;
      uK = intent.pedal ? cK * w : cK * (RIDER.preferredCadence / RPM);
      engaged = intent.pedal;
      // What the trainer reported just before: the rider rides as he started.
      seen = {
        at: 0,
        power: intent.pedal ? intent.power : 0,
        cadence: w * RPM,
        flywheel: (uK / cK) * intent.gear * WHEEL_RADIUS,
      };
      seenBefore = seen;
      wheelSpeed = scenario.speed0;
      lastWheelSpeed = wheelSpeed;
    }
    const power = intent.surge === false ? intent.power : surged(intent.power, t);

    // --- The trainer's brake, with the command that reached it.
    while (applied.length > 0 && applied[0] && applied[0].at <= t - trainer.latency) {
      current = applied.shift() as Applied;
    }
    const gradient = current.gradient;
    const ratio = current.ratio;
    const pushing = intent.pedal && intent.power > 0;

    let torque = 0;
    let spin = 0;
    let resist = 0;
    const brakeForce1 = Math.max(
      trainer.floorForce,
      trainer.brakeBias *
        (trainer.brakeMass * GRAVITY * (gradient + BIKE.crr) + 0.5 * CW * uK * uK),
    );
    // The trainer's speed at the virtual wheel is the flywheel's (a crank that stands still does not stop it).
    const crankVirtual = Math.max(uK / cK, 0) * ratio * WHEEL_RADIUS;
    const brakeTorque2 = Math.max(
      floorTorque,
      (BIKE.mass * GRAVITY * (gradient + BIKE.crr) + 0.5 * CW * crankVirtual * crankVirtual) *
        ratio *
        WHEEL_RADIUS,
    );
    // The brake acts on the flywheel while it coasts too (BL-1 of the second review): in mode 2 it
    // is the load the trainer applies at the pedals' virtual speed, as force at the flywheel.
    const freeDecel =
      -(config.mode === 1 ? brakeForce1 : Math.max(trainer.floorForce, brakeTorque2 / cK)) /
      trainer.inertiaMass;
    if (engaged && pushing) w = uK / cK;
    if (!pushing) engaged = false;
    if (pushing && (engaged || cK * w >= uK)) {
      engaged = true;
      torque = legs.update(power, true, w, dt, t, intent.torque);
      const tauBrake = config.mode === 1 ? brakeForce1 * cK : brakeTorque2;
      const inertia =
        config.mode === 2 && trainer.inertiaEmulation === 'ideal'
          ? BIKE.mass * (ratio * WHEEL_RADIUS) ** 2
          : inertiaCrank;
      const dw = (torque - tauBrake) / inertia;
      // The same release as on the road: holding the flywheel to the crank would slow it below
      // its own roll-down, or the legs spin out. With the inertia emulated the trainer holds the
      // crank, not the flywheel's mass.
      const emulated = config.mode === 2 && trainer.inertiaEmulation === 'ideal';
      if ((!emulated && dw * cK < freeDecel - 1e-9) || w * RPM > RIDER.maxCadence + 20) {
        engaged = false;
      } else {
        w = Math.max(0, w + dw * dt);
        uK = cK * w;
        resist = tauBrake;
      }
    }
    if (!engaged) {
      legs.torque = Math.max(0, legs.torque - RIDER.torqueFall * dt);
      uK = Math.max(0, uK + freeDecel * dt);
      const f = freeCrank(w, pushing, uK / cK, dt);
      w = f.w;
      spin = f.spin;
      if (pushing && cK * w >= uK) engaged = true;
    }
    cadence = w * RPM;
    const crankPower = engaged ? torque * w : 0;

    // --- Telemetry: each report is the mean of its period, and arrives late; the app holds it.
    sumPower += crankPower;
    sumCadence += cadence;
    count += 1;
    if (t >= nextSample) {
      nextSample += trainer.telemetryPeriod;
      const dropout = scenario.cadenceDropouts?.some(([from, to]) => t >= from && t < to) ?? false;
      queue.push({
        at: t + trainer.telemetryLatency,
        power: sumPower / count,
        cadence: dropout ? 0 : (sumCadence / count) * (1 + trainer.cadenceNoise * jitter(reports)),
        flywheel: (uK / cK) * intent.gear * WHEEL_RADIUS,
      });
      reports += 1;
      sumPower = 0;
      sumCadence = 0;
      count = 0;
    }
    while (queue.length > 0 && (queue[0] as Sample).at <= t) {
      seenBefore = seen;
      seen = queue.shift() as Sample;
      // The trainer's riding data, judged as the plugin judges it.
      lastWheelSpeed = wheelSpeed;
      const judged = judgeZwiftSpeed(
        Math.round(seen.flywheel * 3.6 * 100),
        { power: seen.power, cadence: seen.cadence },
        intent.gear,
        trustedUnit,
      );
      trustedUnit = judged.unit ?? trustedUnit;
      wheelSpeed = judged.metersPerSecond;
    }

    // --- The app: the virtual bike.
    const vBefore = v;
    const wantGear = intent.gear;
    const appForce = roadForce(v, road, BIKE.mass);
    const wasFreewheel = fw.state === 'freewheel';
    let pedals = 0;
    let wheelPower = seen.power;
    if (config.freewheel) {
      const step = advanceWithFreewheel(config.params, FREEWHEEL_DEFAULTS, fw, {
        speed: v,
        distance: 0,
        mass: BIKE.mass,
        wheelPower: seen.power,
        resistance: appForce,
        dt,
        cadence: seen.cadence,
        ratio: wantGear,
        riderPower: seen.power,
      });
      fw = step.memory;
      v = step.speed;
      pedals = step.pedalSpeed;
      wheelPower = step.wheelPower;
    } else if (config.mode === 2) {
      // The virtual speed is the trainer's wheel, as `followWheel` takes it; a speed that is not
      // trusted leaves the integrator. The trend between reports is damped by the temporal
      // layer's own `dampedDistance`, as the series of `metric.trainer-speed` does.
      const age = Math.max(0, t - seen.at);
      const trend =
        wheelSpeed !== undefined && lastWheelSpeed !== undefined
          ? (wheelSpeed - lastWheelSpeed) / trainer.telemetryPeriod
          : 0;
      const wheel =
        wheelSpeed === undefined
          ? undefined
          : Math.max(0, wheelSpeed + trend * dampedDistance(age, trainer.telemetryPeriod));
      if (wheel !== undefined && !following) rampLeft = wheelRampSeconds(wheel - v);
      following = wheel !== undefined;
      const ramp = rampLeft;
      rampLeft = Math.max(0, rampLeft - dt);
      const step =
        wheel === undefined
          ? integrate({
              speed: v,
              distance: 0,
              mass: BIKE.mass,
              wheelPower: seen.power,
              resistance: appForce,
              dt,
            })
          : followWheel({
              speed: v,
              distance: 0,
              wheelSpeed: wheel,
              wheelPower: seen.power,
              rampLeft: ramp,
              dt,
            });
      v = step.speed;
    } else {
      v = integrate({
        speed: v,
        distance: 0,
        mass: BIKE.mass,
        wheelPower: seen.power,
        resistance: appForce,
        dt,
      }).speed;
    }
    s += v * dt;
    const freewheeling = config.freewheel && fw.state === 'freewheel';

    // --- The app's command to the trainer.
    const geared = loadWithVirtualGear(
      {
        gradient: road,
        rollingResistanceCoefficient: BIKE.crr,
        windResistanceCoefficient: CW,
        windSpeed: 0,
      },
      { gearFactor: wantGear / REAL_RATIO, mass: BIKE.mass, speed: v },
    ).gradient;
    // The inertia compensation (mode 2 only), from the filtered acceleration of the virtual bike:
    // after a change of the gear it is not counted for a while (the virtual speed jumps with the
    // gear in mode 2), never negative, not while freewheeling.
    if (wantGear !== compensatedGear) {
      compensationHold = COMPENSATION_DEFAULTS.holdSeconds;
      accelFiltered = 0;
      compensatedGear = wantGear;
    }
    if (compensationHold > 0) compensationHold -= dt;
    const pedalling =
      !(config.freewheel && (fw.state === 'freewheel' || fw.load < 1)) &&
      engaged &&
      crankPower >= COMPENSATION_DEFAULTS.minimumPower;
    if (pedalling) pedallingFor += dt;
    if (!pedalling) {
      accelFiltered = 0;
      pedallingFor = 0;
    } else if (compensationHold > 0 || pedallingFor < COMPENSATION_DEFAULTS.resumeSeconds) {
      // Not counted yet.
    } else {
      accelFiltered = filterAcceleration(
        accelFiltered,
        (v - vBefore) / dt,
        dt,
        config.compensation?.filterSeconds ?? 1,
      );
    }
    const compensation =
      config.compensation && config.mode === 2 && !freewheeling
        ? compensationGradient(config.compensation, {
            ratio: wantGear,
            mass: BIKE.mass,
            acceleration: accelFiltered,
            roadGradient: road,
          })
        : 0;
    const normal = (config.mode === 1 ? geared : road) + compensation;
    const decision = config.freewheel
      ? { state: fw.state, load: fw.load, pedalSpeed: pedals, gradient: config.freewheelGradient }
      : undefined;
    const want = clamp(blendedGradient(normal, decision), GRADIENT_MIN, GRADIENT_MAX);
    const wantRatio =
      config.mode === 2
        ? config.freewheelRatio === 'lightest' && freewheeling
          ? LIGHTEST_RATIO
          : wantGear
        : REAL_RATIO;
    const urgent =
      wantGear !== lastGear ||
      freewheelUrgent(lastSentFreewheel, decision) ||
      wasFreewheel !== freewheeling;
    const changed =
      Math.abs(want - sentGradient) > 1e-4 || wantRatio !== sentRatio || Number.isNaN(sentGradient);
    if (commandDue(changed, urgent, t - lastSend, { immediate: 0.25, regular: 1 })) {
      lastSend = t;
      sentGradient = want;
      sentRatio = wantRatio;
      lastSentFreewheel = decision;
      applied.push({ at: t, gradient: want, ratio: wantRatio });
    }
    lastGear = wantGear;

    out.torque[k] = engaged ? torque : spin;
    out.resist[k] = engaged ? resist : 0;
    out.cadence[k] = cadence;
    out.speed[k] = v;
    // What the rider gives into a crank that drives the flywheel but not the virtual bike.
    out.power[k] = freewheeling ? 0 : crankPower;
    out.lostPower[k] = freewheeling ? crankPower : 0;
    out.engaged[k] = engaged && !freewheeling ? 1 : 0;
    out.command[k] = sentGradient;
    out.pedalSpeed[k] = pedals;
    out.freewheel[k] = freewheeling ? 1 : 0;
    out.gear[k] = intent.gear;
    out.reported[k] = seen.cadence;
    void wheelPower;
    void seenBefore;
  }
  return out;
}
