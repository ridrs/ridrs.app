// SPDX-License-Identifier: AGPL-3.0-or-later

import { integrate } from './integrator.ts';

/**
 * The virtual freewheel (ADR 0135): a real bicycle's rear hub lets the bike roll faster than the
 * pedals turn, and the rider's power drives the bike only while the pedals keep up with it. A
 * trainer cannot do that by itself, so the app owns the virtual speed and tells the trainer when
 * the pedals are slower than the bike (`freewheel`: minimum load, the rider's power does not drive
 * the virtual bike) and when they have caught up (`engaged`: the real load comes back in a ramp
 * and the power counts again).
 *
 * What "caught up" means depends on who shifts. With the trainer shifting itself (mode 2) the
 * pedals' speed in the virtual gear is the speed of the trainer's virtual wheel and a tight
 * criterion holds. With ridrs shifting (mode 1) the real gear is fixed at 34/14 and the cadence a
 * rider pedals at is only loosely tied to the virtual speed (in the recording of the Amalfi ride
 * the pedal speed is 0.5 - 1.0 of the virtual speed at 100 W and more), so the criterion is
 * relative and wide, and measured power counts as a sign of pedalling.
 *
 * The parameters are the ones the scenario study picked (`docs/research/freewheel-parameter-study.md`).
 */

export interface FreewheelParams {
  /** The pedals have caught up when at most this much slower than the bike, m/s. */
  readonly engageMargin: number;
  /** The same as a fraction of the bike's speed; the larger of the two counts. */
  readonly engageRelative: number;
  /** They fall behind again below the margin minus this, m/s. */
  readonly hysteresis: number;
  /** The same as a fraction of the bike's speed; the larger of the two counts. */
  readonly hysteresisRelative: number;
  /** The real load comes back linearly in this time, s. */
  readonly rampSeconds: number;
  /** While engaged the virtual speed is pulled to the pedal speed at this rate, 1/s; 0: not. */
  readonly alignmentGain: number;
  /** Only while the pedals differ from the bike by more than this fraction of its speed. */
  readonly alignmentDeadband: number;
  /**
   * How the rider's measured power counts: `ignore`; `and`: engaged needs the power as well as the
   * pedals; `or`: either is enough.
   */
  readonly power: 'ignore' | 'and' | 'or';
  /** W of the smoothed rider power that count as pushing. */
  readonly powerThreshold: number;
  /** s, time constant of the power's smoothing. */
  readonly powerSmoothing: number;
}

export interface FreewheelDefaults {
  /** With ridrs shifting over FTMS (mode 1). */
  readonly appShifting: FreewheelParams;
  /** With the trainer shifting itself over the Zwift protocol (mode 2). */
  readonly trainerShifting: FreewheelParams;
  /** The load command while freewheeling: the lowest gradient the trainer is sent (ADR 0056). */
  readonly freewheelGradient: number;
  /** The cadence below which the pedals are not trusted to align the speed, rpm. */
  readonly minimumCadence: number;
  /**
   * W of rider power the trainer still reports while the cadence reads below `minimumCadence`
   * after it was above `dropoutCadence`: a dropout of the cadence report, not a stopped crank
   * (a stopped crank gives no power), and the option is inactive for it.
   */
  readonly dropoutPower: number;
  /** rpm the cadence must have had last for a reading of 0 to be taken for a dropout. */
  readonly dropoutCadence: number;
  /** s a gear change keeps the old ratio: the cadence held still belongs to it. */
  readonly ratioHold: number;
  /** Rolling circumference of the wheel the pedal speed is estimated with, m. */
  readonly wheelCircumference: number;
}

export const FREEWHEEL_DEFAULTS: FreewheelDefaults = Object.freeze({
  appShifting: Object.freeze({
    engageMargin: 3,
    engageRelative: 0.5,
    hysteresis: 1.5,
    hysteresisRelative: 0.05,
    rampSeconds: 3,
    alignmentGain: 0,
    alignmentDeadband: 0.2,
    power: 'ignore',
    powerThreshold: 30,
    powerSmoothing: 1.5,
  } as const),
  trainerShifting: Object.freeze({
    engageMargin: 0,
    // Checked on the hardware ride of 2026-11-17 (ADR 0135): steady pedalling stays within 13 % of
    // the bike, but the KICKR's cadence lags in starts, upshifts and resumes, where 20 or 35 %
    // put a rider pushing 150 W and more into the freewheel. 50 % did not.
    engageRelative: 0.5,
    hysteresis: 0,
    hysteresisRelative: 0.05,
    rampSeconds: 3,
    alignmentGain: 0,
    alignmentDeadband: 0.2,
    power: 'ignore',
    powerThreshold: 30,
    powerSmoothing: 1.5,
  } as const),
  freewheelGradient: -0.1,
  minimumCadence: 20,
  dropoutPower: 30,
  dropoutCadence: 40,
  ratioHold: 1.5,
  wheelCircumference: 2.105,
});

/** What the state machine remembers. */
export interface FreewheelState {
  readonly state: 'engaged' | 'freewheel';
  /** 0: the trainer is commanded its minimum load; 1: the real load. */
  readonly load: number;
  /** W, the rider's power smoothed over `powerSmoothing`. */
  readonly power: number;
  /** rpm, the last cadence that was not below the minimum. */
  readonly cadence: number;
  /**
   * The rider stopped pushing (cadence and power both low) since that cadence: a reading of 0 with
   * power is then a crank starting again, not a dropout. A KICKR CORE in the Zwift mode reports
   * power 1 - 2 s before the cadence when the rider pedals again after a coast (29 times in the
   * hardware ride of 2026-11-17, against 4 isolated dropouts while pedalling).
   */
  readonly stopped: boolean;
  /** The gear ratio the cadence held belongs to, and what is left of the hold after a gear change. */
  readonly ratio: number;
  readonly hold: number;
  readonly heldRatio: number;
}

/** A ride starts engaged with the real load: at standstill the pedals cannot be slower. */
export const FREEWHEEL_START: FreewheelState = Object.freeze({
  state: 'engaged',
  load: 1,
  power: 0,
  cadence: 0,
  stopped: false,
  ratio: 0,
  hold: 0,
  heldRatio: 0,
});

/** The real gear of the trainer, 34/14: the ratio assumed while no gear source is there. */
export const REAL_GEAR_RATIO = 34 / 14;

/** m/s the bike would roll at with the pedals turning at `cadenceRpm` in a gear of `ratio`. */
export function pedalSpeed(cadenceRpm: number, ratio: number, circumference: number): number {
  return (Math.max(0, cadenceRpm) / 60) * ratio * circumference;
}

/**
 * One step of the state machine. Freewheel from the moment the pedals fall behind the bike by more
 * than the margin and the hysteresis (or, by the power rule, the rider does not push); engaged
 * again as soon as they are within the margin (and push); then the load ramps in.
 */
export function stepFreewheel(
  params: FreewheelParams,
  previous: FreewheelState,
  input: {
    readonly virtualSpeed: number;
    readonly pedalSpeed: number;
    /** W, the rider's measured power; 0 when there is none. */
    readonly riderPower: number;
    readonly dt: number;
  },
): FreewheelState {
  const { virtualSpeed: v, pedalSpeed: pedals, dt } = input;
  const power =
    previous.power + (input.riderPower - previous.power) * Math.min(1, dt / params.powerSmoothing);
  const margin = Math.max(params.engageMargin, params.engageRelative * v);
  const hysteresis = Math.max(params.hysteresis, params.hysteresisRelative * v);
  const caught = pedals >= v - margin;
  const behind = pedals < v - margin - hysteresis;
  const pushing = power >= params.powerThreshold;
  const idle = power < params.powerThreshold * 0.5;
  if (previous.state === 'engaged') {
    const lose =
      params.power === 'ignore' ? behind : params.power === 'and' ? behind || idle : behind && idle;
    if (lose) {
      return { ...previous, state: 'freewheel', load: 0, power };
    }
    return {
      ...previous,
      state: 'engaged',
      load: Math.min(1, previous.load + dt / params.rampSeconds),
      power,
    };
  }
  const gain =
    params.power === 'ignore'
      ? caught
      : params.power === 'and'
        ? caught && pushing
        : caught || pushing;
  if (gain) {
    return { ...previous, state: 'engaged', load: Math.min(1, dt / params.rampSeconds), power };
  }
  return { ...previous, state: 'freewheel', load: 0, power };
}

/**
 * The speed pulled to the pedal speed; never negative. Only outside the deadband (a fraction of
 * the speed) and only by the part outside it, so that a pedal speed that merely differs a little,
 * as it does on a trainer with a fixed real gear, adds no phantom energy.
 */
export function alignSpeed(
  speed: number,
  pedals: number,
  gain: number,
  dt: number,
  deadband = 0,
): number {
  if (gain === 0) {
    return speed;
  }
  const gap = pedals - speed;
  const outside = Math.sign(gap) * Math.max(0, Math.abs(gap) - deadband * speed);
  return Math.max(0, speed + gain * outside * Math.min(1, dt));
}

export interface VirtualStepInput {
  /** Speed and distance of the previous state, m/s and m. */
  readonly speed: number;
  readonly distance: number;
  readonly mass: number;
  /** W, as the powertrain measured it. */
  readonly wheelPower: number;
  /** N, the signed resistance at the previous speed. */
  readonly resistance: number;
  readonly dt: number;
  /** The measured cadence in rpm and the gear ratio; absent: the option is inactive this step. */
  readonly cadence: number | undefined;
  readonly ratio: number;
  /** W, the rider's power for the power rule; 0 when there is none. */
  readonly riderPower: number;
}

export interface VirtualStepResult {
  readonly speed: number;
  readonly distance: number;
  readonly acceleration: number;
  readonly driveForce: number;
  /** W, what drove the bike: 0 while freewheeling. */
  readonly wheelPower: number;
  readonly pedalSpeed: number;
  readonly memory: FreewheelState;
}

/**
 * One step of the virtual speed with the freewheel on: the plugin and the study of ADR 0135 both
 * call it. While the pedals are slower than the bike the rider's power does not drive it: gravity,
 * rolling and air resistance alone move the mass. Engaged, the power counts again. Without a
 * cadence the option is inactive: the power counts and the load ramps back in.
 */
export function advanceWithFreewheel(
  params: FreewheelParams,
  constants: Pick<
    FreewheelDefaults,
    'wheelCircumference' | 'minimumCadence' | 'dropoutPower' | 'dropoutCadence' | 'ratioHold'
  >,
  memory: FreewheelState,
  input: VirtualStepInput,
): VirtualStepResult {
  const circumference = constants.wheelCircumference;
  const minimumCadence = constants.minimumCadence;
  // A dropout of the cadence report: it reads (nearly) 0 although the trainer still reports power
  // and the cadence was a pedalling one just before, with no stop of the rider since. Then the
  // cadence is not known.
  const dropout =
    input.cadence !== undefined &&
    input.cadence < minimumCadence &&
    input.riderPower >= constants.dropoutPower &&
    memory.cadence >= constants.dropoutCadence &&
    !memory.stopped;
  const cadence = dropout ? undefined : input.cadence;
  // A gear change: the cadence the trainer reports still belongs to the old ratio for a while.
  const changed = memory.ratio !== 0 && input.ratio !== memory.ratio;
  const hold = changed ? constants.ratioHold : Math.max(0, memory.hold - input.dt);
  // Several clicks within the hold keep the ratio the pedals still turn in: that of the first.
  const heldRatio =
    changed && memory.hold > 0
      ? memory.heldRatio
      : changed
        ? memory.ratio
        : memory.hold > 0
          ? memory.heldRatio
          : input.ratio;
  const ratio = hold > 0 ? heldRatio : input.ratio;
  const pedals = cadence === undefined ? 0 : pedalSpeed(cadence, ratio, circumference);
  const pedalling = input.cadence !== undefined && input.cadence >= minimumCadence;
  const seen = {
    cadence: pedalling ? input.cadence : memory.cadence,
    stopped: pedalling
      ? false
      : memory.stopped ||
        (input.cadence !== undefined && input.riderPower < constants.dropoutPower),
    ratio: input.ratio,
    hold,
    heldRatio,
  };
  const next: FreewheelState =
    cadence === undefined
      ? {
          ...seen,
          state: 'engaged',
          load: Math.min(1, memory.load + input.dt / params.rampSeconds),
          power:
            memory.power +
            (input.riderPower - memory.power) * Math.min(1, input.dt / params.powerSmoothing),
        }
      : {
          ...stepFreewheel(params, memory, {
            virtualSpeed: input.speed,
            pedalSpeed: pedals,
            riderPower: input.riderPower,
            dt: input.dt,
          }),
          ...seen,
        };
  const freewheeling = next.state === 'freewheel';
  const wheelPower = freewheeling ? 0 : input.wheelPower;
  const stepped = integrate({
    speed: input.speed,
    distance: input.distance,
    mass: input.mass,
    wheelPower,
    resistance: input.resistance,
    dt: input.dt,
  });
  let { speed, distance, acceleration } = stepped;
  if (!freewheeling && cadence !== undefined && cadence > minimumCadence) {
    const aligned = alignSpeed(
      speed,
      pedals,
      params.alignmentGain,
      input.dt,
      params.alignmentDeadband,
    );
    if (aligned !== speed) {
      speed = aligned;
      distance = input.distance + speed * input.dt;
      acceleration = (speed - input.speed) / input.dt;
    }
  }
  return {
    speed,
    distance,
    acceleration,
    driveForce: stepped.driveForce,
    wheelPower,
    pedalSpeed: pedals,
    memory: next,
  };
}

/**
 * The freewheel ramping out when the option is switched off during a ride: the load comes back
 * over the ramp instead of jumping; the speed is the plain integrator's.
 */
export function rampOut(
  params: FreewheelParams,
  memory: FreewheelState,
  dt: number,
): FreewheelState {
  return { ...memory, state: 'engaged', load: Math.min(1, memory.load + dt / params.rampSeconds) };
}
