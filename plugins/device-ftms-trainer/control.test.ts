// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  hexToBytes,
  type TrainerCommand,
  type TrainerControlChangedPayload,
  type TrainerLoadSample,
  type TrainerZwiftDataPayload,
  ZWIFT_RIDE_CONTROL_POINT_CHARACTERISTIC_UUID,
  ZWIFT_RIDE_NOTIFY_CHARACTERISTIC_UUID,
} from '@ridrs/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { FtmsTrainerControl } from './control.ts';

const DEVICE = { deviceId: 'kickr', deviceName: 'KICKR CORE' };

function loadAt(gradient: number, gear?: number): TrainerLoadSample {
  const resistance = {
    gradient,
    rollingResistanceCoefficient: 0.004,
    windResistanceCoefficient: 0.39,
    windSpeed: 0,
  };
  return {
    resistance,
    resistanceWithVirtualGear: { ...resistance, gradient: gradient + (gear ?? 0) / 100 },
    ...(gear === undefined ? {} : { virtualGear: { index: gear, ratio: gear / 5 } }),
  };
}

describe('trainer control', () => {
  let now = 0;
  let sent: TrainerCommand[];
  let control: FtmsTrainerControl;

  const simulations = () => sent.filter((c) => c.kind === 'simulation');

  beforeEach(() => {
    now = 0;
    sent = [];
    control = new FtmsTrainerControl({
      now: () => now,
      send: (_device, command) => sent.push(command),
      controlChanged: () => undefined,
      failed: () => undefined,
      lost: () => undefined,
      after: () => undefined,
      zwiftData: () => undefined,
      trainerSpeed: () => undefined,
    });
    control.readResult('2acc', hexToBytes('0240000008200000'));
    control.connected(DEVICE, ['2ad9']);
    control.response(hexToBytes('800001'));
    control.rideStarted();
  });

  it('requests control, then starts the trainer with the ride', () => {
    expect(sent).toEqual([{ kind: 'request-control' }, { kind: 'start' }]);
  });

  it('sends a changing load at most once a second', () => {
    const times: number[] = [];
    for (let step = 0; step <= 200; step += 1) {
      now = step * 50;
      const before = simulations().length;
      control.loaded(loadAt(step % 2 === 0 ? 0 : 0.05));
      if (simulations().length > before) {
        times.push(now);
      }
    }
    // 10 s: at most at 0, 1000, …, 10000 ms; never two within a second.
    expect(times.length).toBeGreaterThanOrEqual(9);
    expect(times.length).toBeLessThanOrEqual(11);
    expect(times.slice(1).every((t, i) => t - (times[i] ?? 0) >= 1000)).toBe(true);
  });

  it('sends an unchanged load once', () => {
    for (let step = 0; step <= 100; step += 1) {
      now = step * 50;
      control.loaded(loadAt(0.05));
    }
    expect(simulations()).toHaveLength(1);
  });

  it('sends a shift at once, at most 4 times a second', () => {
    control.loaded(loadAt(0.05, 12));
    now = 50;
    control.loaded(loadAt(0.05, 13));
    now = 100;
    control.loaded(loadAt(0.05, 14));
    now = 300;
    control.loaded(loadAt(0.05, 14));
    // At 0 and at 300 ms: 50 ms after the first was too soon, the gear of 300 ms went out then.
    expect(simulations().map((c) => c.kind === 'simulation' && c.gradient)).toEqual([0.17, 0.19]);
  });

  it('commands the lowest gradient while the virtual freewheel lets go, at once', () => {
    control.loaded(loadAt(0.05, 12));
    now = 250;
    control.loaded({
      ...loadAt(0.05, 12),
      freewheel: { state: 'freewheel', load: 0, pedalSpeed: 0, gradient: -0.1 },
    });
    // 250 ms after the last command, far inside the second: a freewheel transition goes out,
    // as a shift does, at most 4 a second.
    expect(simulations().map((c) => c.kind === 'simulation' && c.gradient)).toEqual([0.17, -0.1]);
  });

  it('ramps the real load back in, a step every 250 ms, and ends on the real one', () => {
    const real = loadAt(0.05, 12);
    const withLoad = (load: number): TrainerLoadSample => ({
      ...real,
      freewheel: { state: 'engaged', load, pedalSpeed: 9, gradient: -0.1 },
    });
    control.loaded({
      ...real,
      freewheel: { state: 'freewheel', load: 0, pedalSpeed: 0, gradient: -0.1 },
    });
    for (let i = 1; i <= 4; i += 1) {
      now = i * 250;
      control.loaded(withLoad(i / 4));
    }
    const gradients = simulations().map((c) => (c.kind === 'simulation' ? c.gradient : 0));
    // The real load: gear 12 adds 0.12 to the 0.05 of the road (`loadAt`).
    const expected = [-0.1, -0.1 + 0.25 * 0.27, -0.1 + 0.5 * 0.27, -0.1 + 0.75 * 0.27, 0.17];
    expect(gradients).toHaveLength(expected.length);
    gradients.forEach((g, i) => {
      expect(g).toBeCloseTo(expected[i] as number, 3);
    });
  });

  it('does not touch the commands while the option is off', () => {
    control.loaded(loadAt(0.05, 12));
    now = 100;
    control.loaded(loadAt(0.05, 12));
    expect(simulations()).toHaveLength(1);
  });

  describe('the inertia compensation (ADR 0136)', () => {
    const descent = (): TrainerLoadSample => ({
      ...loadAt(-0.05, 22),
      virtualGear: { index: 22, ratio: 4.545 },
    });
    const accelerate = (seconds: number, a: number) => {
      for (let i = 0; i < seconds * 100; i += 1)
        control.accelerated([{ acceleration: a, ratio: 4.545 }]);
    };

    it('adds nothing while it is off, however the bike accelerates', () => {
      control.simulatedMass(91);
      accelerate(8, 0.6);
      control.loaded(descent());
      const sent = simulations().map((c) => (c.kind === 'simulation' ? c.gradient : Number.NaN));
      expect(sent).toHaveLength(1);
      expect(sent[0]).toBeCloseTo(-0.05 + 0.22, 3);
    });

    it('does nothing with ridrs shifting (mode 1), however the bike accelerates', () => {
      control.simulatedMass(91);
      control.compensationChosen(true);
      accelerate(8, 0.6);
      control.loaded(descent());
      const sentNow = simulations().at(-1);
      expect(sentNow?.kind === 'simulation' && sentNow.gradient).toBeCloseTo(-0.05 + 0.22, 3);
    });
  });

  it('sends the ERG target clamped, and no load while in ERG', () => {
    control.readResult('2ad8', hexToBytes('3200e8030100'));
    control.targetPower(1500);
    now = 2000;
    control.loaded(loadAt(0.05));
    expect(sent.slice(2)).toEqual([{ kind: 'target-power', watts: 1000 }]);
  });

  it('sends zero-brake simulation at once while the workout is halted, then resumes the road load at once', () => {
    control.loaded(loadAt(0.08, 20));
    now = 300;
    control.targetPower(130);
    now = 600;
    control.workoutHalted(true);
    control.targetPower(null);
    now = 800;
    control.loaded(loadAt(0.08, 20));
    now = 1000;
    control.workoutHalted(false);
    expect(sent.slice(2)).toEqual([
      { kind: 'simulation', windSpeed: 0, gradient: 0.2, crr: 0.004, cw: 0.39 },
      { kind: 'target-power', watts: 130 },
      { kind: 'simulation', windSpeed: 0, gradient: 0, crr: 0, cw: 0 },
      { kind: 'simulation', windSpeed: 0, gradient: 0.2, crr: 0.004, cw: 0.39 },
    ]);
  });

  it('sends zero-brake simulation when halted even before the first physics load batch', () => {
    control.workoutHalted(true);
    expect(sent.slice(2)).toEqual([
      { kind: 'simulation', windSpeed: 0, gradient: 0, crr: 0, cw: 0 },
    ]);
  });
});

describe('trainer-side virtual shifting (ADR 0134)', () => {
  let now = 0;
  let sent: TrainerCommand[];
  let timers: { at: number; callback: () => void }[];
  let speeds: number[];
  let data: Omit<TrainerZwiftDataPayload, 'deviceId'>[];
  let published: TrainerControlChangedPayload[];
  let failures: string[];
  let control: FtmsTrainerControl;

  const zwiftCharacteristics = ['2ad9', ZWIFT_RIDE_NOTIFY_CHARACTERISTIC_UUID];
  const kinds = () => sent.map((c) => c.kind);
  const shifting = () => published.at(-1)?.shifting;

  function advance(ms: number): void {
    now += ms;
    for (const timer of timers.filter((t) => t.at <= now)) {
      timers = timers.filter((t) => t !== timer);
      timer.callback();
    }
  }

  function loadWithGear(): TrainerLoadSample {
    const resistance = {
      gradient: 0.05,
      rollingResistanceCoefficient: 0.004,
      windResistanceCoefficient: 0.39,
      windSpeed: 0,
    };
    return {
      resistance,
      resistanceWithVirtualGear: { ...resistance, gradient: 0.09 },
      virtualGear: { index: 12, ratio: 2.4286 },
    };
  }

  function connect(characteristics: readonly string[]): void {
    control.readResult('2acc', hexToBytes('0240000008200000'));
    control.connected(DEVICE, characteristics);
    control.response(hexToBytes('800001'));
  }

  beforeEach(() => {
    now = 0;
    sent = [];
    timers = [];
    speeds = [];
    data = [];
    published = [];
    failures = [];
    control = new FtmsTrainerControl({
      now: () => now,
      send: (_device, command) => sent.push(command),
      controlChanged: (payload) => published.push(payload),
      failed: (message) => failures.push(message),
      lost: () => undefined,
      after: (delayMs, callback) => timers.push({ at: now + delayMs, callback }),
      zwiftData: (_device, payload) => data.push(payload),
      trainerSpeed: (_device, metersPerSecond) => speeds.push(metersPerSecond),
    });
    control.simulatedMass(91);
  });

  describe('the inertia compensation (ADR 0136, mode 2 only)', () => {
    const descent = (ratio = 4.545): TrainerLoadSample => {
      const road = {
        gradient: -0.05,
        rollingResistanceCoefficient: 0.004,
        windResistanceCoefficient: 0.39,
        windSpeed: 0,
      };
      return {
        resistance: road,
        resistanceWithVirtualGear: road,
        virtualGear: { index: 22, ratio },
        freewheel: { state: 'engaged', load: 1, pedalSpeed: 10, gradient: -0.1 },
      };
    };
    const accelerate = (seconds: number, a: number, ratio = 4.545) => {
      for (let i = 0; i < seconds * 100; i += 1) control.accelerated([{ acceleration: a, ratio }]);
    };
    const latestGradient = () => {
      const command = sent.filter((c) => c.kind === 'zwift-simulation').at(-1);
      return command?.kind === 'zwift-simulation' ? command.gradient : Number.NaN;
    };
    const ready = () => {
      connect(zwiftCharacteristics);
      control.shiftingChosen('trainer');
      control.zwiftPacket(hexToBytes('526964654f6e'));
      control.rideStarted();
      control.compensationChosen(true);
    };

    it('adds a load on a descent while the bike accelerates, not while it slows', () => {
      ready();
      accelerate(8, 0.6);
      control.loaded(descent());
      expect(latestGradient()).toBeGreaterThan(-0.05 + 0.005);
      accelerate(12, -1);
      now = 4000;
      control.loaded(descent());
      expect(latestGradient()).toBeCloseTo(-0.05, 3);
    });

    it('adds nothing without the virtual freewheel', () => {
      ready();
      accelerate(8, 0.6);
      const { freewheel: _unused, ...plain } = descent();
      control.loaded(plain);
      expect(latestGradient()).toBeCloseTo(-0.05, 3);
    });

    it('counts the acceleration only while the rider drives, and not for a while after he resumes', () => {
      ready();
      control.wheelPowered(0);
      // Coasting: the virtual speed jumps as the trainer's speed is taken over: not his acceleration.
      accelerate(8, 1.4);
      now = 1000;
      control.loaded(descent());
      expect(latestGradient()).toBeCloseTo(-0.05, 3);
      // Resumes: still not for the resume time...
      control.wheelPowered(200);
      accelerate(1, 1.4);
      now = 2000;
      control.loaded(descent());
      expect(latestGradient()).toBeCloseTo(-0.05, 3);
      // ...then it counts.
      accelerate(8, 0.6);
      now = 4000;
      control.loaded(descent());
      expect(latestGradient()).toBeGreaterThan(-0.05 + 0.005);
    });

    it('starts clean when the freewheel disappears and comes back (the trainer shifting lost and gained mid-ride)', () => {
      ready();
      accelerate(8, 0.6);
      control.loaded(descent());
      expect(latestGradient()).toBeGreaterThan(-0.05 + 0.005);
      const { freewheel: _gone, ...plain } = descent();
      now = 2000;
      control.loaded(plain);
      now = 4000;
      control.loaded(descent());
      expect(latestGradient()).toBeCloseTo(-0.05, 3);
    });

    it('forgets everything at a new ride', () => {
      ready();
      accelerate(8, 0.6);
      control.rideStarted();
      now = 1000;
      control.loaded(descent());
      expect(latestGradient()).toBeCloseTo(-0.05, 3);
    });

    it('does not count the jump of the virtual speed at a shift, and not for a while after it', () => {
      ready();
      accelerate(8, 0.6);
      now = 1000;
      control.loaded(descent());
      // A shift: the virtual speed jumps (a 20 m/s^2 spike) and the ratio changes.
      control.accelerated([{ acceleration: 20, ratio: 5 }]);
      now = 2000;
      control.loaded(descent(5));
      expect(latestGradient()).toBeCloseTo(-0.05, 3);
    });
  });

  it('writes nothing to the Zwift service while the rider has ridrs shift', () => {
    connect(zwiftCharacteristics);
    control.rideStarted();
    control.loaded(loadWithGear());
    expect(kinds()).toEqual(['request-control', 'start', 'simulation']);
    expect(shifting()).toBeUndefined();
  });

  it('says that the trainer has no Zwift service, and keeps shifting itself', () => {
    connect(['2ad9']);
    control.shiftingChosen('trainer');
    control.rideStarted();
    control.loaded(loadWithGear());
    expect(shifting()).toEqual({ chosen: 'trainer', active: 'app', zwift: 'not-offered' });
    expect(kinds()).toEqual(['request-control', 'start', 'simulation']);
  });

  it('shakes hands, then sends the road without the gear, the ratio and the masses', () => {
    connect(zwiftCharacteristics);
    control.shiftingChosen('trainer');
    expect(sent.at(-1)).toEqual({ kind: 'zwift-ride-on', versioned: false });
    expect(shifting()?.zwift).toBe('handshaking');
    control.zwiftPacket(hexToBytes('526964654f6e0200'));
    expect(shifting()).toEqual({ chosen: 'trainer', active: 'trainer', zwift: 'ready' });
    control.rideStarted();
    control.loaded(loadWithGear());
    expect(sent.slice(-2)).toEqual([
      { kind: 'zwift-physical', gearRatio: 2.4286, riderMass: 81, bikeMass: 10 },
      {
        kind: 'zwift-simulation',
        gradient: 0.05,
        crr: 0.004,
        cw: 0.39,
        windSpeed: 0,
      },
    ]);
    // The gear transform of the app side (0.09) is nowhere.
    expect(kinds()).not.toContain('simulation');
    expect(published.at(-1)?.mode).toBe('zwift-simulation');
  });

  it('sends a shift at once and the unchanged road not again', () => {
    connect(zwiftCharacteristics);
    control.shiftingChosen('trainer');
    control.zwiftPacket(hexToBytes('526964654f6e'));
    control.rideStarted();
    control.loaded(loadWithGear());
    const before = sent.length;
    now = 500;
    control.loaded(loadWithGear());
    expect(sent).toHaveLength(before);
    now = 600;
    const shifted = loadWithGear();
    control.loaded({ ...shifted, virtualGear: { index: 13, ratio: 2.61 } });
    expect(sent.slice(before)).toEqual([
      { kind: 'zwift-physical', gearRatio: 2.61, riderMass: 81, bikeMass: 10 },
    ]);
  });

  it('tries the 8-byte "RideOn" after 2 s, and gives up after 4 s: ridrs shifts again', () => {
    connect(zwiftCharacteristics);
    control.shiftingChosen('trainer');
    advance(2000);
    expect(sent.at(-1)).toEqual({ kind: 'zwift-ride-on', versioned: true });
    advance(2000);
    expect(shifting()).toEqual({ chosen: 'trainer', active: 'app', zwift: 'no-answer' });
    control.rideStarted();
    control.loaded(loadWithGear());
    expect(sent.at(-1)).toMatchObject({ kind: 'simulation', gradient: 0.09 });
  });

  it('goes back to plain simulation over FTMS when the rider chooses ridrs during a ride', () => {
    connect(zwiftCharacteristics);
    control.shiftingChosen('trainer');
    control.zwiftPacket(hexToBytes('526964654f6e'));
    control.rideStarted();
    control.loaded(loadWithGear());
    control.shiftingChosen('app');
    expect(shifting()).toBeUndefined();
    expect(sent.slice(-2)).toEqual([
      { kind: 'zwift-physical', gearRatio: 0, riderMass: 81, bikeMass: 10 },
      expect.objectContaining({ kind: 'simulation', gradient: 0.09 }),
    ]);
  });

  const riding = (raw: string) => hexToBytes(`0308b401105a18${raw}`);

  it('takes the Zwift speed only when it fits cadence × ratio × circumference', () => {
    connect(zwiftCharacteristics);
    control.shiftingChosen('trainer');
    control.zwiftPacket(hexToBytes('526964654f6e'));
    // 90 rpm in the real gear 34/14: 7.65 m/s. Raw 2754 is 27.54 km/h = 7.65 m/s.
    control.zwiftPacket(riding('c215'));
    expect(data.at(-1)).toMatchObject({ kind: 'riding-data', speedRaw: 2754, speedUnit: 'km/h' });
    expect(speeds).toHaveLength(1);
    expect(speeds[0]).toBeCloseTo(7.65, 2);
    // The same raw value as m/s × 100 would be 27.5 m/s: no.
    // Raw 765 is 7.65 m/s: read as m/s.
    control.zwiftPacket(riding('fd05'));
    expect(data.at(-1)).toMatchObject({ speedUnit: 'm/s' });
    expect(speeds[1]).toBeCloseTo(7.65, 2);
  });

  it('does not take a speed of 0 while pedalling, or one that fits no unit', () => {
    connect(zwiftCharacteristics);
    control.shiftingChosen('trainer');
    control.zwiftPacket(hexToBytes('526964654f6e'));
    control.zwiftPacket(riding('00'));
    expect(data.at(-1)?.speedNote).toMatch(/0 while pedalling/);
    // 8.29 (raw 829) at 90 rpm is 8.29 m/s: fits, but raw 20000 fits nothing.
    control.zwiftPacket(riding('a09c01'));
    expect(data.at(-1)?.speedNote).toMatch(/fits no unit/);
    expect(speeds).toEqual([]);
  });

  it('never reports the FTMS speed as the ride speed', () => {
    connect(zwiftCharacteristics);
    control.shiftingChosen('trainer');
    control.zwiftPacket(hexToBytes('526964654f6e'));
    expect(speeds).toEqual([]);
  });

  it('sends the Zwift commands without FTMS control', () => {
    control.readResult('2acc', hexToBytes('0240000008200000'));
    control.connected(DEVICE, zwiftCharacteristics);
    control.response(hexToBytes('800005'));
    control.shiftingChosen('trainer');
    control.zwiftPacket(hexToBytes('526964654f6e'));
    control.rideStarted();
    control.loaded(loadWithGear());
    expect(kinds()).toContain('zwift-simulation');
    expect(published.at(-1)?.control).toBe('refused');
    expect(published.at(-1)?.mode).toBe('zwift-simulation');
  });

  it('does not send the physical parameters without a known mass', () => {
    const lonely = new FtmsTrainerControl({
      now: () => now,
      send: (_device, command) => sent.push(command),
      controlChanged: () => undefined,
      failed: () => undefined,
      lost: () => undefined,
      after: () => undefined,
      zwiftData: () => undefined,
      trainerSpeed: () => undefined,
    });
    lonely.readResult('2acc', hexToBytes('0240000008200000'));
    lonely.connected(DEVICE, zwiftCharacteristics);
    lonely.response(hexToBytes('800001'));
    lonely.shiftingChosen('trainer');
    lonely.zwiftPacket(hexToBytes('526964654f6e'));
    lonely.rideStarted();
    lonely.loaded(loadWithGear());
    expect(kinds()).toContain('zwift-simulation');
    expect(kinds()).not.toContain('zwift-physical');
  });

  it('tells a failed Zwift write by its characteristic, and falls back after three', () => {
    connect(zwiftCharacteristics);
    control.shiftingChosen('trainer');
    control.zwiftPacket(hexToBytes('526964654f6e'));
    const write = hexToBytes('04220800');
    for (let i = 0; i < 2; i += 1) {
      control.writeFailed(write, 'gatt error', ZWIFT_RIDE_CONTROL_POINT_CHARACTERISTIC_UUID);
    }
    expect(shifting()?.active).toBe('trainer');
    control.writeFailed(write, 'gatt error', ZWIFT_RIDE_CONTROL_POINT_CHARACTERISTIC_UUID);
    expect(shifting()).toEqual({ chosen: 'trainer', active: 'app', zwift: 'no-answer' });
    // Not an FTMS "Set Target Resistance" (0x04): no FTMS failure was reported.
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatch(/Zwift/);
  });

  it('sends a lower incline while freewheeling and keeps the real gear ratio', () => {
    connect(zwiftCharacteristics);
    control.shiftingChosen('trainer');
    control.zwiftPacket(hexToBytes('526964654f6e'));
    control.rideStarted();
    control.loaded(loadWithGear());
    const physicals = sent.filter((c) => c.kind === 'zwift-physical').length;
    now = 300;
    control.loaded({
      ...loadWithGear(),
      freewheel: { state: 'freewheel', load: 0, pedalSpeed: 0, gradient: -0.1 },
    });
    expect(sent.at(-1)).toMatchObject({ kind: 'zwift-simulation', gradient: -0.1 });
    expect(sent.filter((c) => c.kind === 'zwift-physical')).toHaveLength(physicals);
    now = 600;
    control.loaded({
      ...loadWithGear(),
      freewheel: { state: 'engaged', load: 0.5, pedalSpeed: 9, gradient: -0.1 },
    });
    expect(sent.at(-1)).toMatchObject({ kind: 'zwift-simulation', gradient: -0.025 });
  });

  it('shakes hands again after a new connection', () => {
    connect(zwiftCharacteristics);
    control.shiftingChosen('trainer');
    control.zwiftPacket(hexToBytes('526964654f6e'));
    control.disconnected();
    expect(shifting()?.active).toBe('app');
    sent = [];
    connect(zwiftCharacteristics);
    expect(sent.filter((c) => c.kind === 'zwift-ride-on')).toHaveLength(1);
  });
});
