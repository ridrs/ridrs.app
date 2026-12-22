// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Given, Then, When } from '@cucumber/cucumber';
import {
  activityStateChangedEvent,
  bytesToHex,
  type ControllerButton,
  controllerButtonsChangedEvent,
  type DeviceRawWritePayload,
  type DrivetrainGearChangedPayload,
  deviceRawWriteEvent,
  drivetrainGearChangedEvent,
  type EventEnvelope,
  FITNESS_MACHINE_CONTROL_POINT_CHARACTERISTIC_UUID,
  FTMS_SERVICE_UUID,
  type PhysicsStateBatch,
  type PluginContext,
  type PluginDefinition,
  physicsStateBatchEvent,
  type TerrainPreview,
  type TrainerCommand,
  type TrainerCommandPayload,
  type TrainerControlChangedPayload,
  trainerCatchUpChosenEvent,
  trainerCommandEvent,
  trainerCompensationChosenEvent,
  trainerControlChangedEvent,
  trainerFreewheelChosenEvent,
  trainerShiftingChosenEvent,
  trainerTargetPowerEvent,
  worldTerrainPreviewEvent,
  ZWIFT_RIDE_CONTROL_POINT_CHARACTERISTIC_UUID,
  ZWIFT_RIDE_NOTIFY_CHARACTERISTIC_UUID,
  ZWIFT_TRAINER_RESPONSE_CHARACTERISTIC_UUID,
  ZWIFT_TRAINER_SERVICE_UUID,
} from '@ridrs/contracts';
import { createSilentLogger } from '@ridrs/core';
import type { ReplayResult } from '@ridrs/replay';
import {
  BleSimulator,
  FTMS_OP_CODES,
  FTMS_RESULT_CODES,
  type SimulatedPeripheral,
  SimulatedTauriBridge,
  type SimulatedZwiftTrainer,
} from '@ridrs/testing';
import type { RidrsWorld } from '../support/world.ts';
import { splitCsv, useRealPlugins, useSimulatedCentral } from './devices-and-metrics.steps.ts';
import { addProbe, assertClose, stateAt, usePhysicsPlugins } from './physics.steps.ts';
import { publishThroughUiBridge } from './recording.steps.ts';

const PLUGINS_DIR = resolve(import.meta.dirname, '../../plugins');
const CONTROL_POINT = FITNESS_MACHINE_CONTROL_POINT_CHARACTERISTIC_UUID;

// ---- Helpers -------------------------------------------------------------------------------

function trainer(world: RidrsWorld): SimulatedPeripheral {
  assert.ok(world.trainer, 'Expected a simulated trainer');
  return world.trainer;
}

function control(world: RidrsWorld) {
  const point = trainer(world).ftmsControl;
  assert.ok(point, 'Expected a simulated trainer with a control point');
  return point;
}

/** What the trainer received on its control point, as lowercase hex, oldest first. */
function controlWrites(world: RidrsWorld): { hex: string; withResponse: boolean }[] {
  return trainer(world)
    .getWrites(FTMS_SERVICE_UUID, CONTROL_POINT)
    .map((w) => ({ hex: bytesToHex(w.data), withResponse: w.withResponse }));
}

const compact = (hex: string) => hex.replace(/\s+/g, '').toLowerCase();

function tappedPayloads<T>(world: RidrsWorld, type: string): T[] {
  return world.tapped.filter((e) => e.type === type).map((e) => e.payload as T);
}

function latestOf<T>(world: RidrsWorld, type: string): T {
  const envelope = world.tapped.filter((e) => e.type === type).at(-1);
  assert.ok(envelope, `Expected a "${type}" event`);
  world.lastEnvelope = envelope;
  return envelope.payload as T;
}

function commands(world: RidrsWorld): TrainerCommand[] {
  return tappedPayloads<TrainerCommandPayload>(world, trainerCommandEvent.id).map((p) => p.command);
}

const isSimulation = (hex: string) => hex.startsWith('11');

function latestLoad(world: RidrsWorld) {
  const batch = tappedPayloads<PhysicsStateBatch>(world, physicsStateBatchEvent.id).at(-1);
  const load = batch?.samples.at(-1)?.trainerLoad;
  assert.ok(load, 'Expected a trainer load in the latest step batch');
  return load;
}

function loadAt(world: RidrsWorld, time: string) {
  const load = stateAt(world, time).trainerLoad;
  assert.ok(load, `Expected a trainer load at "${time}"`);
  return load;
}

function contextOf(world: RidrsWorld, pluginId: string): PluginContext {
  const ctx = world.ensureHost().getPluginContext(pluginId);
  assert.ok(ctx, `Expected the plugin "${pluginId}" to be running`);
  return ctx;
}

/** The FTMS Indoor Bike Data packet of the fixtures, with this power and cadence. */
function indoorBikeData(watts: number, rpm = 90): string {
  const cadence = new Uint8Array(new Uint16Array([Math.round(rpm * 2)]).buffer);
  const power = new Uint8Array(new Int16Array([watts]).buffer);
  return `45 00 ${bytesToHex(cadence.subarray(0, 1))} ${bytesToHex(cadence.subarray(1, 2))} ${bytesToHex(power.subarray(0, 1))} ${bytesToHex(power.subarray(1, 2))}`;
}

async function tick(world: RidrsWorld, ms: number): Promise<void> {
  assert.ok(world.fakeClock, 'Time can only pass in @fake-timers scenarios');
  await world.fakeClock.tickAsync(ms);
}

// ---- The simulated trainer -----------------------------------------------------------------

Given(
  'a simulated BLE environment with an FTMS trainer {string} that supports simulation and target power',
  function (this: RidrsWorld, name: string) {
    this.bleSimulator = new BleSimulator({ clock: this.clock });
    this.trainer = this.bleSimulator.addFtmsTrainer(name, {
      control: { simulation: true, targetPower: true },
    });
  },
);

Given(
  'a simulated Tauri bridge with an FTMS trainer {string} that supports simulation and target power',
  function (this: RidrsWorld, name: string) {
    this.bleSimulator = new BleSimulator({ clock: this.clock });
    this.trainer = this.bleSimulator.addFtmsTrainer(name, {
      control: { simulation: true, targetPower: true },
    });
    this.tauriBridge = new SimulatedTauriBridge(this.bleSimulator, this.clock);
    this.tauriBridge.install();
  },
);

Given('the trainer {string} offers no control point', function (this: RidrsWorld, name: string) {
  assert.equal(trainer(this).name, name);
  trainer(this).removeCharacteristic(FTMS_SERVICE_UUID, CONTROL_POINT);
});

Given(
  'the trainer {string} supports neither simulation nor target power',
  function (this: RidrsWorld, name: string) {
    assert.equal(trainer(this).name, name);
    control(this).setFeatures({ simulation: false, targetPower: false });
  },
);

Given('the trainer {string} supports simulation only', function (this: RidrsWorld, name: string) {
  assert.equal(trainer(this).name, name);
  control(this).setFeatures({ simulation: true, targetPower: false });
});

Given(
  'the trainer {string} supports target power from {int} W to {int} W',
  function (this: RidrsWorld, name: string, min: number, max: number) {
    assert.equal(trainer(this).name, name);
    control(this).setPowerRange({ min, max });
  },
);

Given(
  'the trainer {string} refuses {string}',
  function (this: RidrsWorld, name: string, op: string) {
    assert.equal(trainer(this).name, name);
    const opCode = FTMS_OP_CODES[op as keyof typeof FTMS_OP_CODES];
    assert.ok(opCode !== undefined, `Unknown op code "${op}"`);
    control(this).answer(opCode, FTMS_RESULT_CODES['Control Not Permitted']);
  },
);

Given(
  'the trainer {string} answers {string} with {string}',
  function (this: RidrsWorld, name: string, op: string, result: string) {
    assert.equal(trainer(this).name, name);
    const opCode = FTMS_OP_CODES[op as keyof typeof FTMS_OP_CODES];
    const code = FTMS_RESULT_CODES[result as keyof typeof FTMS_RESULT_CODES];
    assert.ok(opCode !== undefined && code !== undefined, `Unknown "${op}" or "${result}"`);
    control(this).answer(opCode, code);
  },
);

When(
  'the trainer {string} sends {int} W every {float} s for {int} seconds',
  async function (this: RidrsWorld, name: string, watts: number, every: number, seconds: number) {
    assert.equal(trainer(this).name, name);
    const interval = Math.round(every * 1000);
    for (let elapsed = interval; elapsed <= seconds * 1000; elapsed += interval) {
      await tick(this, interval);
      trainer(this).notifyIndoorBikeData(indoorBikeData(watts));
      await this.settle();
    }
  },
);

When(
  'the trainer {string} sends {int} W and {int} rpm every {float} s for {int} seconds',
  async function (
    this: RidrsWorld,
    name: string,
    watts: number,
    rpm: number,
    every: number,
    seconds: number,
  ) {
    assert.equal(trainer(this).name, name);
    const interval = Math.round(every * 1000);
    for (let elapsed = interval; elapsed <= seconds * 1000; elapsed += interval) {
      await tick(this, interval);
      trainer(this).notifyIndoorBikeData(indoorBikeData(watts, rpm));
      await this.settle();
    }
  },
);

Given('the memory storage is used', function (this: RidrsWorld) {
  this.useMemoryStorage();
});

// ---- Setup ---------------------------------------------------------------------------------

Given(
  'the ridrs plugins {string} with the simulated BLE central and a probe plugin {string}',
  async function (this: RidrsWorld, pluginsCsv: string, probeId: string) {
    await useRealPlugins(this, splitCsv(pluginsCsv));
    await useSimulatedCentral(this);
    await addProbe(this, probeId);
  },
);

Given('the plugins {string} are loaded as well', function (this: RidrsWorld, idsCsv: string) {
  this.realPluginIds = [...new Set([...this.realPluginIds, ...splitCsv(idsCsv)])];
});

Given('the plugin {string} is not installed', function (this: RidrsWorld, id: string) {
  this.realPluginIds = this.realPluginIds.filter((p) => p !== id);
});

/** A device plugin that publishes the buttons of a handlebar controller, as the Zwift Ride does. */
Given('a test controller {string}', async function (this: RidrsWorld, id: string) {
  await addProbe(this, id, { types: ['device'] });
});

Given(
  'the simulated BLE central and a test controller {string}',
  async function (this: RidrsWorld, id: string) {
    await useSimulatedCentral(this);
    await addProbe(this, id, { types: ['device'] });
  },
);

Given(
  'a mock world {string} feeds a gradient that alternates between 0 % and 5 % every metre when the ride starts',
  async function (this: RidrsWorld, probeId: string) {
    const window: Omit<TerrainPreview, 'revision'> = {
      originDistance: 0,
      spacing: 1,
      samples: Array.from({ length: 2001 }, (_, d) => ({ gradient: d % 2 === 0 ? 0 : 0.05 })),
    };
    this.getBehavior(probeId).onStart.push((ctx) => {
      ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
        if (payload.state === 'running') {
          ctx.inputs.accept(worldTerrainPreviewEvent, { revision: 1, ...window });
        }
      });
    });
    await addProbe(this, probeId, { types: ['transport'] });
  },
);

// ---- The rider -----------------------------------------------------------------------------

async function buttons(world: RidrsWorld, id: string, held: ControllerButton[]): Promise<void> {
  contextOf(world, id).inputs.accept(controllerButtonsChangedEvent, {
    deviceId: id,
    buttons: held,
  });
  await world.settle();
}

When(
  /^"([^"]+)" presses "([^"]+)" (once|twice|\d+ times)$/,
  async function (this: RidrsWorld, id: string, button: string, how: string) {
    const times = how === 'once' ? 1 : how === 'twice' ? 2 : Number.parseInt(how, 10);
    for (let i = 0; i < times; i += 1) {
      await buttons(this, id, [button as ControllerButton]);
      await tick(this, 100);
      await buttons(this, id, []);
      await tick(this, 100);
    }
  },
);

When(
  '{string} presses down {string}',
  async function (this: RidrsWorld, id: string, button: string) {
    await buttons(this, id, [button as ControllerButton]);
    await tick(this, 100);
  },
);

When('{string} lets go of every button', async function (this: RidrsWorld, id: string) {
  await buttons(this, id, []);
  await tick(this, 100);
});

/** Both buttons held at once, as a rider presses two paddles: one first, the other while it is held. */
When(
  '{string} presses {string} and {string} together',
  async function (this: RidrsWorld, id: string, first: string, second: string) {
    const [a, b] = [first as ControllerButton, second as ControllerButton];
    await buttons(this, id, [a]);
    await tick(this, 30);
    await buttons(this, id, [a, b]);
    await tick(this, 100);
    await buttons(this, id, [b]);
    await tick(this, 20);
    await buttons(this, id, []);
    await tick(this, 100);
  },
);

When(
  '{string} taps {string} {int} times at once',
  async function (this: RidrsWorld, id: string, button: string, times: number) {
    for (let i = 0; i < times; i += 1) {
      await buttons(this, id, [button as ControllerButton]);
      await buttons(this, id, []);
    }
  },
);

When(
  '{string} holds {string} for {int} seconds',
  async function (this: RidrsWorld, id: string, button: string, seconds: number) {
    await buttons(this, id, [button as ControllerButton]);
    await tick(this, seconds * 1000);
    await buttons(this, id, []);
  },
);

async function setTarget(world: RidrsWorld, id: string, watts: number | null): Promise<void> {
  contextOf(world, id).inputs.accept(trainerTargetPowerEvent, { watts });
  await world.settle();
}

When(
  /^"([^"]+)" (?:sets|set) the target power to (\d+) W$/,
  async function (this: RidrsWorld, id: string, watts: string) {
    await setTarget(this, id, Number(watts));
  },
);

When('{string} leaves ERG', async function (this: RidrsWorld, id: string) {
  await setTarget(this, id, null);
});

// ---- Control point -------------------------------------------------------------------------

Then(
  'the trainer received the write {string} with response on {string}',
  function (this: RidrsWorld, hex: string, characteristic: string) {
    assert.equal(characteristic, CONTROL_POINT);
    const writes = controlWrites(this);
    assert.ok(
      writes.some((w) => w.hex === compact(hex) && w.withResponse),
      `Writes: ${JSON.stringify(writes)}`,
    );
  },
);

Then(
  'the trainer received the writes {string} with response on {string}',
  function (this: RidrsWorld, csv: string, characteristic: string) {
    assert.equal(characteristic, CONTROL_POINT);
    const writes = controlWrites(this);
    assert.ok(writes.every((w) => w.withResponse));
    assert.deepEqual(
      writes.map((w) => w.hex),
      splitCsv(csv).map(compact),
    );
  },
);

Then('the trainer received no writes', function (this: RidrsWorld) {
  assert.deepEqual(controlWrites(this), []);
});

Then('the trainer received {string} again', function (this: RidrsWorld, hex: string) {
  assert.ok(controlWrites(this).filter((w) => w.hex === compact(hex)).length >= 2);
});

Then('the trainer received the last simulation command again', function (this: RidrsWorld) {
  const writes = controlWrites(this).map((w) => w.hex);
  const control = writes.lastIndexOf('00');
  const before = writes.slice(0, control).filter(isSimulation).at(-1);
  assert.ok(before, 'Expected a simulation command before the reconnect');
  assert.ok(writes.slice(control).includes(before), `Writes: ${writes.join(', ')}`);
});

Then(
  'the trainer received {string} before the first simulation command',
  function (this: RidrsWorld, hex: string) {
    const writes = controlWrites(this).map((w) => w.hex);
    const first = writes.findIndex(isSimulation);
    assert.ok(first > 0, `Writes: ${writes.join(', ')}`);
    assert.ok(writes.slice(0, first).includes(compact(hex)), `Writes: ${writes.join(', ')}`);
  },
);

Then(
  /^the trainer received (at most )?(\d+) simulation commands?$/,
  function (this: RidrsWorld, atMost: string | undefined, count: string) {
    const sent = controlWrites(this).filter((w) => isSimulation(w.hex)).length;
    if (atMost) {
      assert.ok(sent > 0 && sent <= Number(count), `${sent} simulation commands`);
    } else {
      assert.equal(sent, Number(count));
    }
  },
);

Then(
  'the simulation commands were at least {int} ms apart',
  function (this: RidrsWorld, ms: number) {
    const times = tappedPayloads<DeviceRawWritePayload>(this, deviceRawWriteEvent.id)
      .filter((w) => isSimulation(w.data))
      .map((w) => w.writtenAt);
    assert.ok(
      times.slice(1).every((t, i) => t - (times[i] ?? 0) >= ms),
      times.join(', '),
    );
  },
);

function simulationsSince(world: RidrsWorld, seconds: number): DeviceRawWritePayload[] {
  const since = world.clock.now() - seconds * 1000;
  return tappedPayloads<DeviceRawWritePayload>(world, deviceRawWriteEvent.id).filter(
    (w) => isSimulation(w.data) && w.writtenAt > since,
  );
}

Then(
  'the trainer received no simulation command in the last {float} s',
  function (this: RidrsWorld, seconds: number) {
    assert.deepEqual(simulationsSince(this, seconds), []);
  },
);

Then(
  'the trainer received a simulation command in the last {float} s',
  function (this: RidrsWorld, seconds: number) {
    assert.equal(simulationsSince(this, seconds).length, 1);
  },
);

Then('the trainer received no target power command', function (this: RidrsWorld) {
  assert.ok(!controlWrites(this).some((w) => w.hex.startsWith('05')));
});

Then(
  'the trainer received no simulation command after the target power',
  function (this: RidrsWorld) {
    const writes = controlWrites(this).map((w) => w.hex);
    const target = writes.findIndex((w) => w.startsWith('05'));
    assert.ok(target >= 0, 'Expected a target power command');
    assert.deepEqual(writes.slice(target + 1).filter(isSimulation), []);
  },
);

Then("the trainer's last command leaves it neutral", function (this: RidrsWorld) {
  const last = controlWrites(this).at(-1)?.hex ?? '';
  // Set Indoor Bike Simulation Parameters with no wind and a grade of 0.
  assert.ok(last.startsWith('1100000000'), `Last write: ${last}`);
  assert.equal(control(this).targetPower, undefined);
  assert.equal(control(this).simulation?.gradient, 0);
});

Then(
  'the latest {string} event has the data {string}, the characteristic {string} and with response',
  function (this: RidrsWorld, type: string, data: string, characteristic: string) {
    const raw = latestOf<DeviceRawWritePayload>(this, type);
    assert.equal(raw.data, compact(data));
    assert.equal(raw.characteristicUuid, characteristic);
    assert.equal(raw.withResponse, true);
  },
);

Then('it was published before the trainer received the write', function (this: RidrsWorld) {
  const raw = this.lastEnvelope as EventEnvelope<DeviceRawWritePayload>;
  // The write arrives after the turn that published it: the event's time is no later.
  const write = trainer(this)
    .getWrites(FTMS_SERVICE_UUID, CONTROL_POINT)
    .find((w) => bytesToHex(w.data) === raw.payload.data);
  assert.ok(write, 'Expected the trainer to have received the write');
  const index = this.tapped.indexOf(raw);
  const control = this.tapped.findIndex(
    (e, i) => i > index && e.type === trainerControlChangedEvent.id,
  );
  // The trainer's answer (control granted) comes in a later turn than the raw write.
  assert.ok(control > index);
});

// ---- Control state -------------------------------------------------------------------------

function latestControl(world: RidrsWorld): TrainerControlChangedPayload {
  return latestOf<TrainerControlChangedPayload>(world, trainerControlChangedEvent.id);
}

Then(
  'the latest "trainer.control-changed" event has the control {string} and the features simulation and target power',
  function (this: RidrsWorld, controlState: string) {
    const latest = latestControl(this);
    assert.equal(latest.control, controlState);
    assert.deepEqual(latest.features, { simulation: true, targetPower: true });
  },
);

Then(
  'the latest "trainer.control-changed" event has the control {string} and the mode {string}',
  function (this: RidrsWorld, controlState: string, mode: string) {
    const latest = latestControl(this);
    assert.equal(latest.control, controlState);
    assert.equal(latest.mode, mode);
  },
);

Then(
  'the latest "trainer.control-changed" event has the control {string}',
  function (this: RidrsWorld, controlState: string) {
    assert.equal(latestControl(this).control, controlState);
  },
);

Then(
  'the latest "trainer.control-changed" event has the mode {string}',
  function (this: RidrsWorld, mode: string) {
    assert.equal(latestControl(this).mode, mode);
  },
);

// ---- Commands ------------------------------------------------------------------------------

function latestCommand(world: RidrsWorld): TrainerCommand {
  const command = commands(world).at(-1);
  assert.ok(command, 'Expected a "trainer.command" event');
  return command;
}

Then('the latest "trainer.command" is a simulation', function (this: RidrsWorld) {
  assert.equal(latestCommand(this).kind, 'simulation');
});

Then(
  'the latest "trainer.command" is a simulation with the gradient {float}',
  function (this: RidrsWorld, gradient: number) {
    const command = latestCommand(this);
    assert.equal(command.kind, 'simulation');
    assertClose(command.kind === 'simulation' ? command.gradient : undefined, gradient, 'gradient');
  },
);

Then(
  'the latest "trainer.command" is a simulation with the gradient of the trainer load with virtual gear',
  function (this: RidrsWorld) {
    const command = latestCommand(this);
    assert.equal(command.kind, 'simulation');
    const load = latestLoad(this);
    assert.ok(load.virtualGear, 'Expected a virtual gear in the trainer load');
    const gradient = command.kind === 'simulation' ? command.gradient : Number.NaN;
    // The command carries the load at its 0.01 % resolution.
    assert.ok(
      Math.abs(gradient - load.resistanceWithVirtualGear.gradient) <= 0.00005,
      `${gradient} vs ${load.resistanceWithVirtualGear.gradient}`,
    );
    assert.notEqual(load.resistanceWithVirtualGear.gradient, load.resistance.gradient);
  },
);

Then(
  'the latest "trainer.command" is a target power of {int} W',
  function (this: RidrsWorld, watts: number) {
    assert.deepEqual(latestCommand(this), { kind: 'target-power', watts });
  },
);

Then('the latest "trainer.command" is a zero-brake simulation', function (this: RidrsWorld) {
  assert.deepEqual(latestCommand(this), {
    kind: 'simulation',
    windSpeed: 0,
    gradient: 0,
    crr: 0,
    cw: 0,
  });
});

// ---- Trainer load --------------------------------------------------------------------------

Then(
  'the trainer load at {string} has the gradient {float}, the Crr {float} and the wind resistance coefficient {float}',
  function (this: RidrsWorld, time: string, gradient: number, crr: number, cw: number) {
    const { resistance } = loadAt(this, time);
    assertClose(resistance.gradient, gradient, 'gradient');
    assertClose(resistance.rollingResistanceCoefficient, crr, 'Crr');
    assertClose(resistance.windResistanceCoefficient, cw, 'cw');
    assert.equal(resistance.windSpeed, 0);
  },
);

Then(
  'the trainer load with virtual gear at {string} equals the trainer load',
  function (this: RidrsWorld, time: string) {
    const load = loadAt(this, time);
    assert.deepEqual(load.resistanceWithVirtualGear, load.resistance);
  },
);

Then(
  'the trainer load with virtual gear at {string} is higher than the trainer load',
  function (this: RidrsWorld, time: string) {
    const load = loadAt(this, time);
    assert.ok(load.resistanceWithVirtualGear.gradient > load.resistance.gradient);
  },
);

Then(
  'the trainer load at {string} names no virtual gear',
  function (this: RidrsWorld, time: string) {
    assert.equal(loadAt(this, time).virtualGear, undefined);
  },
);

Then(
  'the trainer load at {string} names the virtual gear {int}',
  function (this: RidrsWorld, time: string, index: number) {
    assert.equal(loadAt(this, time).virtualGear?.index, index);
  },
);

Then(
  'every sample of "physics.state-batch" has a trainer load with the gradient of its step',
  function (this: RidrsWorld) {
    const samples = tappedPayloads<PhysicsStateBatch>(this, physicsStateBatchEvent.id).flatMap(
      (b) => b.samples,
    );
    assert.ok(samples.some((s) => s.gradient > 0) && samples.some((s) => s.gradient === 0));
    for (const sample of samples) {
      assert.equal(sample.trainerLoad?.resistance.gradient, sample.gradient, `step ${sample.step}`);
    }
  },
);

/** Runs the plugin's lifecycle on a context that records every subscription and nothing else. */
Then('the plugin {string} subscribes to no event', async function (this: RidrsWorld, id: string) {
  const definition = (
    (await import(`../../plugins/${id}/index.ts`)) as { default: PluginDefinition }
  ).default;
  const subscribed: string[] = [];
  const inert = () => undefined;
  const ctx = {
    manifest: JSON.parse(readFileSync(resolve(PLUGINS_DIR, id, 'manifest.json'), 'utf8')),
    logger: createSilentLogger(),
    events: {
      publish: inert,
      subscribe: (event: { id: string }) => {
        subscribed.push(event.id);
        return { unsubscribe: inert };
      },
    },
    capabilities: { provide: inert, get: () => ({}), getAll: () => [], find: inert },
    temporal: { reader: (capability: { id: string }) => ({ series: capability.id }) },
    spatial: { reader: (capability: { id: string }) => ({ series: capability.id }) },
    signal: new AbortController().signal,
    reportDiagnostic: inert,
  } as unknown as PluginContext;
  await definition.initialize?.(ctx);
  await definition.start?.(ctx);
  assert.deepEqual(subscribed, []);
});

// ---- Gears ---------------------------------------------------------------------------------

Then(
  'the latest "drivetrain.gear-changed" event has the gear {int} of {int}',
  function (this: RidrsWorld, index: number, count: number) {
    const latest = latestOf<DrivetrainGearChangedPayload>(this, drivetrainGearChangedEvent.id);
    assert.equal(latest.index, index);
    assert.equal(latest.count, count);
  },
);

Then(
  '{int} {string} events were published',
  function (this: RidrsWorld, count: number, type: string) {
    assert.equal(tappedPayloads(this, type).length, count);
  },
);

// ---- Recording -----------------------------------------------------------------------------

function replayResult(world: RidrsWorld): ReplayResult {
  assert.equal(world.replayError, undefined, String(world.replayError));
  const last = world.replayResults.at(-1);
  assert.ok(last, 'Expected a replay');
  return last;
}

Then(
  /^the replay compared all of the (.+) events of the ride$/,
  function (this: RidrsWorld, list: string) {
    const types = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1] ?? '');
    const { streams } = replayResult(this);
    for (const type of types) {
      const of = streams.filter((s) => s.type === type);
      assert.ok(of.length > 0 && of.every((s) => s.recorded > 0), `No "${type}" events compared`);
      for (const stream of of) {
        assert.equal(stream.matched, stream.recorded, `${type} from ${stream.source}`);
        assert.equal(stream.replayed, stream.recorded, `${type} from ${stream.source}`);
      }
    }
  },
);

Given(
  'a recorded ride with the simulated trainer, a climb, 3 shifts and 20 s of ERG at 180 W',
  async function (this: RidrsWorld) {
    this.bleSimulator = new BleSimulator({ clock: this.clock });
    this.trainer = this.bleSimulator.addFtmsTrainer('SIM KICKR', {
      control: { simulation: true, targetPower: true },
    });
    await usePhysicsPlugins(this);
    this.realPluginIds = [
      ...new Set([
        ...this.realPluginIds,
        'device-ftms-trainer',
        'metric-cadence',
        'physics-trainer-load',
        'control-virtual-gears',
        'control-erg',
        'recording-session',
      ]),
    ];
    await useSimulatedCentral(this);
    await addProbe(this, 'test-ui');
    await addProbe(this, 'test-ride', { types: ['device'] });
    this.useMemoryStorage();
    const window = {
      originDistance: 0,
      spacing: 1,
      samples: Array.from({ length: 2001 }, () => ({ gradient: 0.05 })),
    };
    this.getBehavior('test-road').onStart.push((ctx) => {
      ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
        if (payload.state === 'running') {
          ctx.inputs.accept(worldTerrainPreviewEvent, { revision: 1, ...window });
        }
      });
    });
    await addProbe(this, 'test-road', { types: ['transport'] });

    await this.ensureHost().start();
    await this.settle();
    await tick(this, 2000);
    await publishThroughUiBridge(this, 'activity.start-requested');
    const send = async (seconds: number) => {
      for (let t = 0; t < seconds * 4; t += 1) {
        await tick(this, 250);
        trainer(this).notifyIndoorBikeData(indoorBikeData(200));
        await this.settle();
      }
    };
    await send(5);
    for (let i = 0; i < 3; i += 1) {
      await buttons(this, 'test-ride', ['shift-up-right']);
      await buttons(this, 'test-ride', []);
      await send(2);
    }
    await setTarget(this, 'test-ui', 180);
    await send(20);
    await setTarget(this, 'test-ui', null);
    await send(3);
    await publishThroughUiBridge(this, 'activity.finish-requested');
    await tick(this, 1000);
  },
);

Given(
  'a recorded ride with the virtual freewheel: pedalling, coasting, resuming, in both ways of shifting',
  async function (this: RidrsWorld) {
    this.bleSimulator = new BleSimulator({ clock: this.clock });
    this.trainer = this.bleSimulator.addFtmsTrainer('SIM KICKR', {
      control: { simulation: true, targetPower: true },
      zwift: {},
    });
    await usePhysicsPlugins(this);
    this.realPluginIds = [
      ...new Set([
        ...this.realPluginIds,
        'device-ftms-trainer',
        'metric-cadence',
        'metric-trainer-speed',
        'physics-trainer-load',
        'control-virtual-gears',
        'control-freewheel',
        'control-erg',
        'recording-session',
      ]),
    ];
    await useSimulatedCentral(this);
    await addProbe(this, 'test-ui');
    await addProbe(this, 'test-ride', { types: ['device'] });
    this.useMemoryStorage();
    this.getBehavior('test-road').onStart.push((ctx) => {
      ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
        if (payload.state === 'running') {
          ctx.inputs.accept(worldTerrainPreviewEvent, {
            revision: 1,
            originDistance: 0,
            spacing: 1,
            samples: Array.from({ length: 2001 }, () => ({ gradient: -0.04 })),
          });
        }
      });
    });
    await addProbe(this, 'test-road', { types: ['transport'] });

    await this.ensureHost().start();
    await this.settle();
    await tick(this, 2000);
    await publishThroughUiBridge(this, 'activity.start-requested');
    const send = async (seconds: number, watts: number, rpm: number) => {
      for (let t = 0; t < seconds * 4; t += 1) {
        await tick(this, 250);
        trainer(this).notifyIndoorBikeData(indoorBikeDataAt(watts, rpm));
        await this.settle();
      }
    };
    const choose = async (mode: 'app' | 'trainer', freewheel: boolean) => {
      contextOf(this, 'test-ride').inputs.accept(trainerShiftingChosenEvent, { mode });
      contextOf(this, 'test-ride').inputs.accept(trainerFreewheelChosenEvent, {
        enabled: freewheel,
      });
      contextOf(this, 'test-ride').inputs.accept(trainerCompensationChosenEvent, {
        enabled: freewheel,
      });
      await this.settle();
    };
    // The choices of the ride, handed over right after its start, as the settings do.
    await choose('app', true);
    await send(10, 200, 130);
    await send(15, 0, 0);
    await send(8, 150, 130);
    await choose('trainer', true);
    await send(5, 200, 130);
    await send(15, 0, 0);
    await send(8, 150, 130);
    await choose('trainer', false);
    await send(3, 150, 130);
    await publishThroughUiBridge(this, 'activity.finish-requested');
    await tick(this, 1000);
  },
);

// ---- Trainer-side virtual shifting over the Zwift protocol (ADR 0134) ------------------------

function zwiftTrainer(world: RidrsWorld): SimulatedZwiftTrainer {
  const service = trainer(world).zwiftTrainer;
  assert.ok(service, 'Expected a simulated trainer with the Zwift service');
  return service;
}

Given(
  'a simulated BLE environment with an FTMS trainer {string} that supports simulation and target power and offers the Zwift service',
  function (this: RidrsWorld, name: string) {
    this.bleSimulator = new BleSimulator({ clock: this.clock });
    this.trainer = this.bleSimulator.addFtmsTrainer(name, {
      control: { simulation: true, targetPower: true },
      zwift: {},
    });
  },
);

Given(
  'the Zwift service of the trainer {string} answers "RideOn" {string}',
  function (this: RidrsWorld, name: string, answers: string) {
    assert.equal(trainer(this).name, name);
    assert.ok(['any', 'versioned', 'none'].includes(answers), `Unknown answers "${answers}"`);
    zwiftTrainer(this).answer(answers as 'any' | 'versioned' | 'none');
  },
);

When(
  '{string} chooses {string} to shift the virtual gears',
  async function (this: RidrsWorld, id: string, mode: string) {
    assert.ok(mode === 'app' || mode === 'trainer', `Unknown mode "${mode}"`);
    contextOf(this, id).inputs.accept(trainerShiftingChosenEvent, { mode });
    await this.settle();
  },
);

When(
  'the Zwift service of the trainer sends riding data of {int} W, {int} rpm and {float} km\\/h',
  async function (this: RidrsWorld, power: number, cadence: number, speedKmh: number) {
    zwiftTrainer(this).notifyRidingData({ power, cadence, speedKmh });
    await this.settle();
  },
);

When(
  'the Zwift service of the trainer sends riding data with the raw speed {int} every {float} s for {int} seconds',
  async function (this: RidrsWorld, raw: number, every: number, seconds: number) {
    const interval = Math.round(every * 1000);
    for (let elapsed = interval; elapsed <= seconds * 1000; elapsed += interval) {
      await tick(this, interval);
      zwiftTrainer(this).notifyRidingData({ power: 150, cadence: 85, speedRaw: raw });
      await this.settle();
    }
  },
);

When(
  'the Zwift service of the trainer sends riding data of {float} km\\/h every {float} s for {int} seconds',
  async function (this: RidrsWorld, speedKmh: number, every: number, seconds: number) {
    const interval = Math.round(every * 1000);
    for (let elapsed = interval; elapsed <= seconds * 1000; elapsed += interval) {
      await tick(this, interval);
      zwiftTrainer(this).notifyRidingData({ power: 150, cadence: 85, speedKmh });
      await this.settle();
    }
  },
);

Then('the Zwift service received no write', function (this: RidrsWorld) {
  assert.deepEqual(zwiftTrainer(this).rideOns, []);
  assert.deepEqual(zwiftTrainer(this).commands, []);
});

Then(
  'the Zwift service received the "RideOn" bytes {string}',
  function (this: RidrsWorld, hex: string) {
    assert.ok(
      zwiftTrainer(this).rideOns.includes(compact(hex)),
      `RideOn writes: ${zwiftTrainer(this).rideOns.join(', ')}`,
    );
  },
);

Then('the Zwift service received {int} "RideOn" writes', function (this: RidrsWorld, n: number) {
  assert.equal(zwiftTrainer(this).rideOns.length, n);
});

Then(
  'the Zwift service holds the simulation incline {float} %, Crr {float} and CWa {float} kg\\/m',
  function (this: RidrsWorld, incline: number, crr: number, cw: number) {
    const simulation = zwiftTrainer(this).latest('simulation');
    assert.ok(simulation, 'Expected a simulation command');
    assertClose(simulation.inclinePercent, incline, 'incline');
    assertClose(simulation.crr, crr, 'Crr');
    assertClose(simulation.cw, cw, 'CWa');
  },
);

Then(
  'the Zwift service holds the gear ratio of the virtual gear and the mass of the trainer load',
  function (this: RidrsWorld) {
    const physical = zwiftTrainer(this).latest('physical');
    assert.ok(physical, 'Expected the physical parameters');
    const ratio = latestLoad(this).virtualGear?.ratio;
    assert.ok(ratio, 'Expected a virtual gear in the trainer load');
    assert.ok(Math.abs(physical.gearRatio - ratio) <= 0.00005, `${physical.gearRatio} vs ${ratio}`);
    const mass = tappedPayloads<{ mass: number }>(this, 'physics.state').at(-1)?.mass;
    assert.ok(mass, 'Expected the mass in the physics state');
    assertClose(physical.riderMass + physical.bikeMass, mass, 'mass');
  },
);

Then('the Zwift service holds the gear ratio {float}', function (this: RidrsWorld, ratio: number) {
  assert.equal(zwiftTrainer(this).latest('physical')?.gearRatio, ratio);
});

Then('the trainer received no FTMS simulation command', function (this: RidrsWorld) {
  assert.deepEqual(
    controlWrites(this).filter((w) => isSimulation(w.hex)),
    [],
  );
});

Then(
  'the latest "trainer.command" is a Zwift simulation with the gradient {float}',
  function (this: RidrsWorld, gradient: number) {
    const command = latestCommand(this);
    assert.equal(command.kind, 'zwift-simulation');
    assertClose(
      command.kind === 'zwift-simulation' ? command.gradient : undefined,
      gradient,
      'gradient',
    );
  },
);

Then(
  'the latest "trainer.control-changed" event has the shifting chosen {string}, active {string} and Zwift {string}',
  function (this: RidrsWorld, chosen: string, active: string, zwift: string) {
    assert.deepEqual(latestControl(this).shifting, { chosen, active, zwift });
  },
);

Then(
  'the latest "trainer.control-changed" event has the mode {string} and the shifting active {string}',
  function (this: RidrsWorld, mode: string, active: string) {
    const latest = latestControl(this);
    assert.equal(latest.mode, mode);
    assert.equal(latest.shifting?.active, active);
  },
);

Then(
  'the latest "trainer.zwift-data" event is {string} with the wheel speed {float} m\\/s read as {string}',
  function (this: RidrsWorld, kind: string, speed: number, unit: string) {
    const data = latestOf<{ kind: string; speed?: number; speedUnit?: string }>(
      this,
      'trainer.zwift-data',
    );
    assert.equal(data.kind, kind);
    assertClose(data.speed, speed, 'speed');
    assert.equal(data.speedUnit, unit);
  },
);

Then(
  'the latest "trainer.zwift-data" event did not trust the speed: {string}',
  function (this: RidrsWorld, note: string) {
    const data = latestOf<{ speed?: number; speedNote?: string }>(this, 'trainer.zwift-data');
    assert.equal(data.speed, undefined);
    assert.ok(data.speedNote?.includes(note), `note: ${data.speedNote}`);
  },
);

Then('the virtual speed is {float} m\\/s', function (this: RidrsWorld, speed: number) {
  const state = tappedPayloads<{ speed: number }>(this, 'physics.state').at(-1);
  assert.ok(state, 'Expected a physics state');
  assert.ok(Math.abs(state.speed - speed) <= 0.3, `virtual speed ${state.speed} vs ${speed}`);
});

Then('the virtual speed is below {float} m\\/s', function (this: RidrsWorld, speed: number) {
  const state = tappedPayloads<{ speed: number }>(this, 'physics.state').at(-1);
  assert.ok(state, 'Expected a physics state');
  assert.ok(
    state.speed > 0 && state.speed < speed,
    `virtual speed ${state.speed}, expected 0 … ${speed}`,
  );
});

Then(
  'the virtual speed is not the trainer speed of {float} m\\/s',
  function (this: RidrsWorld, speed: number) {
    const state = tappedPayloads<{ speed: number }>(this, 'physics.state').at(-1);
    assert.ok(state, 'Expected a physics state');
    assert.ok(Math.abs(state.speed - speed) > 1, `virtual speed ${state.speed} vs ${speed}`);
  },
);

Given('the trainer {string} has no Zwift service', function (this: RidrsWorld, name: string) {
  assert.equal(trainer(this).name, name);
  for (const characteristic of [
    ZWIFT_RIDE_NOTIFY_CHARACTERISTIC_UUID,
    ZWIFT_RIDE_CONTROL_POINT_CHARACTERISTIC_UUID,
    ZWIFT_TRAINER_RESPONSE_CHARACTERISTIC_UUID,
  ]) {
    trainer(this).removeCharacteristic(ZWIFT_TRAINER_SERVICE_UUID, characteristic);
  }
});

Then(
  /^the trainer received (\d+) connection attempts?$/,
  function (this: RidrsWorld, attempts: string) {
    assert.equal(trainer(this).getConnectAttemptTimes().length, Number(attempts));
  },
);

Then('the trainer received an FTMS simulation command', function (this: RidrsWorld) {
  assert.ok(
    controlWrites(this).some((w) => isSimulation(w.hex)),
    'Expected an FTMS simulation',
  );
});

Then(
  'the latest "trainer.shifting-chosen" event has the mode {string}',
  async function (this: RidrsWorld, mode: string) {
    await this.settle();
    assert.equal(latestOf<{ mode: string }>(this, 'trainer.shifting-chosen').mode, mode);
  },
);

Then('the trainer speed metric is unavailable', function (this: RidrsWorld) {
  const latest = tappedPayloads<{ status: string }>(this, 'metric.trainer-speed').at(-1);
  assert.ok(latest === undefined || latest.status === 'unavailable', JSON.stringify(latest));
});

Then(
  'the latest "trainer.control-changed" event has no shifting status',
  function (this: RidrsWorld) {
    assert.equal(latestControl(this).shifting, undefined);
  },
);

// ---- The virtual freewheel (ADR 0135) ----------------------------------------------------------

type FreewheelPayload = { state: string; load: number; pedalSpeed: number; gradient: number };

function latestState(world: RidrsWorld) {
  const state = tappedPayloads<{
    speed: number;
    wheelPower: number;
    freewheel?: FreewheelPayload;
    trainerLoad?: { freewheel?: FreewheelPayload };
  }>(world, 'physics.state').at(-1);
  assert.ok(state, 'Expected a physics state');
  return state;
}

When(
  '{string} switches the virtual freewheel {string}',
  async function (this: RidrsWorld, id: string, onOff: string) {
    assert.ok(onOff === 'on' || onOff === 'off', `Unknown "${onOff}"`);
    contextOf(this, id).inputs.accept(trainerFreewheelChosenEvent, { enabled: onOff === 'on' });
    await this.settle();
  },
);

Then('the latest physics state has no freewheel', function (this: RidrsWorld) {
  assert.equal(latestState(this).freewheel, undefined);
});

Then(
  'the latest physics state has the freewheel {string} at the load {float}',
  function (this: RidrsWorld, state: string, load: number) {
    const freewheel = latestState(this).freewheel;
    assert.ok(freewheel, 'Expected a freewheel decision');
    assert.equal(freewheel.state, state);
    assert.ok(Math.abs(freewheel.load - load) <= 0.1, `load ${freewheel.load} vs ${load}`);
  },
);

Then(
  'the latest physics state has the wheel power {float} W',
  function (this: RidrsWorld, watts: number) {
    assert.equal(latestState(this).wheelPower, watts);
  },
);

Then(
  'the trainer load of the latest physics state has the freewheel gradient {float}',
  function (this: RidrsWorld, gradient: number) {
    const freewheel = latestState(this).trainerLoad?.freewheel;
    assert.ok(freewheel, 'Expected the freewheel in the trainer load');
    assertClose(freewheel.gradient, gradient, 'gradient');
  },
);

Then('the latest physics state has pedals slower than the ride', function (this: RidrsWorld) {
  const state = latestState(this);
  assert.ok(
    state.freewheel && state.freewheel.pedalSpeed < state.speed,
    JSON.stringify(state.freewheel),
  );
});

/** The FTMS Indoor Bike Data packet with this cadence (0.5 rpm) and power. */
function indoorBikeDataAt(watts: number, cadenceRpm: number): string {
  const cadence = new Uint8Array(new Uint16Array([Math.round(cadenceRpm * 2)]).buffer);
  const power = new Uint8Array(new Int16Array([watts]).buffer);
  return `45 00 ${bytesToHex(cadence)} ${bytesToHex(power)}`;
}

When(
  'the trainer {string} sends {int} W at {int} rpm every {float} s for {int} seconds',
  async function (
    this: RidrsWorld,
    name: string,
    watts: number,
    rpm: number,
    every: number,
    seconds: number,
  ) {
    assert.equal(trainer(this).name, name);
    const interval = Math.round(every * 1000);
    for (let elapsed = interval; elapsed <= seconds * 1000; elapsed += interval) {
      await tick(this, interval);
      trainer(this).notifyIndoorBikeData(indoorBikeDataAt(watts, rpm));
      await this.settle();
    }
  },
);

When(
  'the trainer {string} sends {int} W at {int} rpm and its Zwift service a wheel speed of {float} km\\/h every {float} s for {int} seconds',
  async function (
    this: RidrsWorld,
    name: string,
    watts: number,
    rpm: number,
    speedKmh: number,
    every: number,
    seconds: number,
  ) {
    assert.equal(trainer(this).name, name);
    const interval = Math.round(every * 1000);
    for (let elapsed = interval; elapsed <= seconds * 1000; elapsed += interval) {
      await tick(this, interval);
      trainer(this).notifyIndoorBikeData(indoorBikeDataAt(watts, rpm));
      zwiftTrainer(this).notifyRidingData({ power: watts, cadence: rpm, speedKmh });
      await this.settle();
    }
  },
);

Then(
  'the latest {string} is a simulation with a gradient above {float}',
  function (this: RidrsWorld, _type: string, gradient: number) {
    const command = latestCommand(this);
    assert.equal(command.kind, 'simulation');
    assert.ok(
      command.kind === 'simulation' && command.gradient > gradient,
      JSON.stringify(command),
    );
  },
);

Then(
  'the latest "trainer.control-changed" event has the mode {string} and no freewheel gradient',
  function (this: RidrsWorld, mode: string) {
    assert.equal(latestControl(this).mode, mode);
    const command = latestCommand(this);
    assert.ok(
      command.kind === 'simulation' && command.gradient > -0.099,
      `the load is back: ${JSON.stringify(command)}`,
    );
  },
);

Then(
  'the latest "trainer.freewheel-chosen" event has the enabled {string}',
  async function (this: RidrsWorld, enabled: string) {
    await this.settle();
    assert.equal(
      String(latestOf<{ enabled: boolean }>(this, 'trainer.freewheel-chosen').enabled),
      enabled,
    );
  },
);

/** From which step the continuity of the virtual speed is watched, per world. */
const watchedFrom = new WeakMap<RidrsWorld, number>();

function stepsOfSpeed(world: RidrsWorld): { step: number; speed: number }[] {
  return tappedPayloads<{ samples: { step: number; speed: number }[] }>(
    world,
    'physics.state-batch',
  ).flatMap((batch) => batch.samples);
}

When('the continuity of the virtual speed is watched from here', function (this: RidrsWorld) {
  watchedFrom.set(this, stepsOfSpeed(this).at(-1)?.step ?? 0);
});

Then(
  'the virtual speed never changed by more than {float} m\\/s in one step',
  function (this: RidrsWorld, limit: number) {
    const from = watchedFrom.get(this) ?? 0;
    let previous: number | undefined;
    let worst = 0;
    for (const sample of stepsOfSpeed(this)) {
      if (sample.step < from) continue;
      if (previous !== undefined) worst = Math.max(worst, Math.abs(sample.speed - previous));
      previous = sample.speed;
    }
    assert.ok(worst <= limit, `the largest step of the virtual speed was ${worst} m/s`);
  },
);

When(
  '{string} switches the inertia compensation {string}',
  async function (this: RidrsWorld, id: string, onOff: string) {
    assert.ok(onOff === 'on' || onOff === 'off', `Unknown "${onOff}"`);
    contextOf(this, id).inputs.accept(trainerCompensationChosenEvent, { enabled: onOff === 'on' });
    await this.settle();
  },
);

Then(
  'the latest "trainer.command" is a simulation above the gradient of the trainer load with virtual gear',
  function (this: RidrsWorld) {
    const command = latestCommand(this);
    assert.equal(command.kind, 'simulation');
    const load = latestLoad(this);
    assert.ok(load.virtualGear, 'Expected a virtual gear in the trainer load');
    const gradient = command.kind === 'simulation' ? command.gradient : Number.NaN;
    assert.ok(
      gradient > load.resistanceWithVirtualGear.gradient + 0.002,
      `${gradient} against ${load.resistanceWithVirtualGear.gradient}`,
    );
  },
);

Then(
  'the latest "trainer.command" is a Zwift simulation above the gradient of the trainer load',
  function (this: RidrsWorld) {
    const command = commands(this)
      .filter((c) => c.kind === 'zwift-simulation')
      .at(-1);
    assert.ok(command, 'Expected a Zwift simulation command');
    assert.equal(command.kind, 'zwift-simulation');
    const gradient = command.kind === 'zwift-simulation' ? command.gradient : Number.NaN;
    const road = latestLoad(this).resistance.gradient;
    assert.ok(gradient > road + 0.002, `${gradient} against ${road}`);
  },
);

Then(
  'the latest "trainer.command" is a Zwift simulation with the gradient of the trainer load',
  function (this: RidrsWorld) {
    const command = commands(this)
      .filter((c) => c.kind === 'zwift-simulation')
      .at(-1);
    assert.ok(command, 'Expected a Zwift simulation command');
    assert.equal(command.kind, 'zwift-simulation');
    assertClose(
      command.kind === 'zwift-simulation' ? command.gradient : undefined,
      latestLoad(this).resistance.gradient,
      'gradient',
    );
  },
);

When(
  '{string} switches the catch-up assist {string}',
  async function (this: RidrsWorld, id: string, onOff: string) {
    assert.ok(onOff === 'on' || onOff === 'off', `Unknown "${onOff}"`);
    contextOf(this, id).inputs.accept(trainerCatchUpChosenEvent, { enabled: onOff === 'on' });
    await this.settle();
  },
);

/** The gradients of the Zwift simulations sent since the last gear change, above the road's of the newest trainer load (constant roads only). */
function zwiftSimulationExcessSinceShift(world: RidrsWorld): number[] {
  const road = latestLoad(world).resistance.gradient;
  const sent = commands(world);
  const shift = sent.findLastIndex((command) => command.kind === 'zwift-physical');
  return sent
    .slice(shift + 1)
    .flatMap((command) => (command.kind === 'zwift-simulation' ? [command.gradient - road] : []));
}

Then(
  'no Zwift simulation since the shift was more than {int} % above the gradient of the trainer load',
  function (this: RidrsWorld, percent: number) {
    const excess = zwiftSimulationExcessSinceShift(this);
    assert.ok(excess.length > 0, 'Expected Zwift simulation commands');
    const most = Math.max(...excess);
    assert.ok(most <= percent / 100 + 1e-4, `${most} above the road`);
  },
);

Then(
  'the latest "trainer.command" is a Zwift simulation with the gradient the virtual freewheel asks for',
  function (this: RidrsWorld) {
    const command = commands(this)
      .filter((c) => c.kind === 'zwift-simulation')
      .at(-1);
    assert.ok(command?.kind === 'zwift-simulation', 'Expected a Zwift simulation command');
    const load = latestLoad(this);
    const freewheel = load.freewheel;
    assert.ok(freewheel, 'Expected the virtual freewheel in the trainer load');
    // The freewheel's own blend of the road's gradient and its lowest one (ADR 0135), nothing added.
    const wanted =
      freewheel.gradient + freewheel.load * (load.resistance.gradient - freewheel.gradient);
    assertClose(command.gradient, wanted, 'gradient');
  },
);

Then('no Zwift simulation was sent during the ride', function (this: RidrsWorld) {
  assert.deepEqual(
    commands(this).filter((c) => c.kind === 'zwift-simulation'),
    [],
  );
});

Then(
  'the latest "trainer.catch-up-chosen" event has the enabled {string}',
  async function (this: RidrsWorld, enabled: string) {
    await this.settle();
    assert.equal(
      String(latestOf<{ enabled: boolean }>(this, 'trainer.catch-up-chosen').enabled),
      enabled,
    );
  },
);

Then(
  'the latest "trainer.compensation-chosen" event has the enabled {string}',
  async function (this: RidrsWorld, enabled: string) {
    await this.settle();
    assert.equal(
      String(latestOf<{ enabled: boolean }>(this, 'trainer.compensation-chosen').enabled),
      enabled,
    );
  },
);

Then(
  'the input {string} has been handed over {int} times',
  async function (this: RidrsWorld, type: string, count: number) {
    await this.settle();
    assert.equal(tappedPayloads(this, type).length, count);
  },
);

Given(
  '{string} reports that the trainer shifts the virtual gears itself',
  async function (this: RidrsWorld, id: string) {
    contextOf(this, id).inputs.accept(trainerControlChangedEvent, {
      deviceId: 'trainer-1',
      mode: 'zwift-simulation',
      control: 'granted',
      features: { simulation: true, targetPower: true },
      shifting: { chosen: 'trainer', active: 'trainer', zwift: 'ready' },
    });
    await this.settle();
  },
);

Given(
  '{string} reports that ridrs shifts the virtual gears',
  async function (this: RidrsWorld, id: string) {
    contextOf(this, id).inputs.accept(trainerControlChangedEvent, {
      deviceId: 'trainer-1',
      mode: 'simulation',
      control: 'granted',
      features: { simulation: true, targetPower: true },
      shifting: { chosen: 'app', active: 'app', zwift: 'idle' },
    });
    await this.settle();
  },
);

// ---- A trainer that stops taking writes (ADR 0184) -----------------------------------------

/** How many control-point writes the trainer had received when it started to hold them. */
const heldFrom = new WeakMap<RidrsWorld, number>();

function writesSinceHeld(world: RidrsWorld): { hex: string; withResponse: boolean }[] {
  const from = heldFrom.get(world);
  assert.ok(from !== undefined, 'The trainer never held its writes');
  return controlWrites(world).slice(from);
}

Given(
  'the trainer {string} holds every write from now on',
  async function (this: RidrsWorld, name: string) {
    assert.equal(trainer(this).name, name);
    await this.settle();
    heldFrom.set(this, controlWrites(this).length);
    trainer(this).holdWrites();
  },
);

When(
  'the trainer {string} lets the held writes through',
  async function (this: RidrsWorld, name: string) {
    assert.equal(trainer(this).name, name);
    trainer(this).releaseWrites();
    await this.settle();
    await tick(this, 0);
    await this.settle();
  },
);

Then(
  'the trainer received the writes {string} with response on {string} since it held them',
  function (this: RidrsWorld, csv: string, characteristic: string) {
    assert.equal(characteristic, CONTROL_POINT);
    const writes = writesSinceHeld(this);
    assert.ok(writes.every((w) => w.withResponse));
    assert.deepEqual(
      writes.map((w) => w.hex),
      splitCsv(csv).map(compact),
    );
  },
);

Then(
  'the trainer received the write {string} with response on {string} since it held them',
  function (this: RidrsWorld, hex: string, characteristic: string) {
    assert.equal(characteristic, CONTROL_POINT);
    const writes = writesSinceHeld(this);
    assert.ok(
      writes.some((w) => w.hex === compact(hex) && w.withResponse),
      `Writes: ${JSON.stringify(writes)}`,
    );
  },
);

Then(
  'the trainer received no write {string} since it held them',
  function (this: RidrsWorld, hex: string) {
    const writes = writesSinceHeld(this);
    assert.ok(!writes.some((w) => w.hex === compact(hex)), `Writes: ${JSON.stringify(writes)}`);
  },
);

Then(
  'the last write the trainer received since it held them is a simulation command',
  function (this: RidrsWorld) {
    const writes = writesSinceHeld(this).map((w) => w.hex);
    const last = writes.at(-1);
    assert.ok(last !== undefined && isSimulation(last), `Writes: ${writes.join(', ')}`);
  },
);

Then('a {string} event was published once', function (this: RidrsWorld, type: string) {
  assert.equal(
    this.tapped.filter((e) => e.type === type).length,
    1,
    JSON.stringify(this.tapped.filter((e) => e.type === type).map((e) => e.payload)),
  );
});

Then('no write failure from the closed trainer link reached the ride', function (this: RidrsWorld) {
  assert.deepEqual(
    this.tapped.filter((e) => e.type === 'device.raw-write-failed').map((e) => e.payload),
    [],
  );
});
