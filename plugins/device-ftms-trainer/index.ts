// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type BlePeripheralLink,
  loadDeviceMemory,
  startBlePeripheralLink,
} from '@ridrs/ble-peripheral';
import {
  type ActivityEquipmentPayload,
  activityEquipmentEvent,
  activityStateChangedEvent,
  type BleCharacteristicTarget,
  type BleDiscoveredPeripheral,
  bleCentralCapability,
  configSnapshotCapability,
  definePlugin,
  deviceConnectionChangedEvent,
  deviceRawReadEvent,
  deviceRawWriteFailedEvent,
  FITNESS_MACHINE_CONTROL_POINT_CHARACTERISTIC_UUID,
  FITNESS_MACHINE_FEATURE_CHARACTERISTIC_UUID,
  FTMS_SERVICE_UUID,
  hexToBytes,
  INDOOR_BIKE_DATA_CHARACTERISTIC_UUID,
  measurementCadenceEvent,
  measurementPowerEvent,
  measurementTrainerSpeedEvent,
  normalizeBleUuid,
  type PluginContext,
  physicsStateBatchEvent,
  physicsStateEvent,
  SUPPORTED_POWER_RANGE_CHARACTERISTIC_UUID,
  type TrainerCommand,
  trainerCatchUpChosenEvent,
  trainerCommandEvent,
  trainerCompensationChosenEvent,
  trainerControlChangedEvent,
  trainerShiftingChosenEvent,
  trainerTargetPowerEvent,
  trainerZwiftDataEvent,
  workoutHaltChangedEvent,
  ZWIFT_RIDE_CONTROL_POINT_CHARACTERISTIC_UUID,
  ZWIFT_RIDE_NOTIFY_CHARACTERISTIC_UUID,
  ZWIFT_TRAINER_RESPONSE_CHARACTERISTIC_UUID,
  ZWIFT_TRAINER_SERVICE_UUID,
} from '@ridrs/contracts';
import { CONTROL_DEFAULTS, FtmsTrainerControl } from './control.ts';
import { encodeCommand } from './control-point.ts';
import { parseFtmsIndoorBikeData } from './parser.ts';
import { encodeZwiftCommand, isZwiftCommand, quantizedZwift } from './zwift.ts';

const links = new WeakMap<PluginContext, BlePeripheralLink>();

const CONTROL_POINT: BleCharacteristicTarget = {
  serviceUuid: FTMS_SERVICE_UUID,
  characteristicUuid: FITNESS_MACHINE_CONTROL_POINT_CHARACTERISTIC_UUID,
};

/** The Zwift trainer service of a trainer that shifts by itself (ADR 0134). */
const ZWIFT_CONTROL_POINT: BleCharacteristicTarget = {
  serviceUuid: ZWIFT_TRAINER_SERVICE_UUID,
  characteristicUuid: ZWIFT_RIDE_CONTROL_POINT_CHARACTERISTIC_UUID,
};
const ZWIFT_NOTIFY: BleCharacteristicTarget = {
  serviceUuid: ZWIFT_TRAINER_SERVICE_UUID,
  characteristicUuid: ZWIFT_RIDE_NOTIFY_CHARACTERISTIC_UUID,
};
const ZWIFT_RESPONSE: BleCharacteristicTarget = {
  serviceUuid: ZWIFT_TRAINER_SERVICE_UUID,
  characteristicUuid: ZWIFT_TRAINER_RESPONSE_CHARACTERISTIC_UUID,
};
const ZWIFT_CHARACTERISTICS = new Set([
  normalizeBleUuid(ZWIFT_NOTIFY.characteristicUuid),
  normalizeBleUuid(ZWIFT_RESPONSE.characteristicUuid),
]);

function handleIndoorBikeData(
  ctx: PluginContext,
  peripheral: BleDiscoveredPeripheral,
  packet: Uint8Array,
): { readonly powerWatts?: number; readonly cadenceRpm?: number } | undefined {
  const receivedAt = ctx.clock.now();
  const parsed = parseFtmsIndoorBikeData(packet);

  if (!parsed.ok) {
    ctx.reportDiagnostic(
      'malformed-packet',
      `Malformed FTMS Indoor Bike Data packet from "${peripheral.name}" (${peripheral.peripheralId}): ${parsed.reason}`,
      { deviceId: peripheral.peripheralId },
    );
    return undefined;
  }

  // FTMS packets carry no measurement timestamp: receive time is the only honest time we have.
  const stamp = {
    deviceId: peripheral.peripheralId,
    measuredAt: receivedAt,
    receivedAt,
    timestampOrigin: 'receive',
  } as const;

  if (parsed.data.powerWatts !== undefined) {
    ctx.events.publish(measurementPowerEvent, { ...stamp, value: parsed.data.powerWatts });
  }
  if (parsed.data.cadenceRpm !== undefined) {
    ctx.events.publish(measurementCadenceEvent, { ...stamp, value: parsed.data.cadenceRpm });
  }
  return parsed.data;
}

/**
 * An FTMS trainer: a sensor of power and cadence, and, when it offers a control point, a trainer
 * ridrs controls (ADR 0056). Everything it decides comes from inputs (the connection, the read
 * Feature, the trainer's answers, the target power) and from the physics' step batches, so a
 * replay decides the same without a trainer.
 */

/**
 * The kind of state a command sets, when only the newest one matters (ADR 0184): the FTMS load
 * (simulation or target power, one mode at a time), the Zwift road, the Zwift gear and masses.
 * Taking control, starting and the handshake have none: each of them goes.
 */
function latestOf(command: TrainerCommand): { readonly latest?: string } {
  switch (command.kind) {
    case 'simulation':
    case 'target-power':
      return { latest: 'ftms-load' };
    case 'zwift-simulation':
    case 'zwift-physical':
      return { latest: command.kind };
    default:
      return {};
  }
}

export default definePlugin({
  initialize(ctx) {
    ctx.capabilities.provide(configSnapshotCapability, {
      section: ctx.manifest.id,
      snapshot: () => JSON.parse(JSON.stringify(CONTROL_DEFAULTS)),
    });
  },

  async start(ctx) {
    const memory = await loadDeviceMemory(ctx, 'device-trainer');
    const control = new FtmsTrainerControl({
      now: () => ctx.clock.now(),
      send: (device, command) => {
        ctx.events.publish(trainerCommandEvent, { deviceId: device.deviceId, command });
        if (isZwiftCommand(command)) {
          // The Zwift control point wants the same op code and protobuf as Zwift writes (zwift.ts).
          // Written without response: the KICKR CORE refuses a write with response on …0003
          // ("Writing is not permitted", 2026-11-17), as the Zwift Ride's control point does.
          ctx.logger.info(
            { deviceId: device.deviceId, command },
            `Zwift trainer command ${command.kind}`,
          );
          links
            .get(ctx)
            ?.write(device, ZWIFT_CONTROL_POINT, encodeZwiftCommand(quantizedZwift(command)), {
              withResponse: false,
              ...latestOf(command),
            });
          return;
        }
        links.get(ctx)?.write(device, CONTROL_POINT, encodeCommand(command), {
          withResponse: true,
          ...latestOf(command),
        });
      },
      after: (delayMs, callback) => {
        ctx.clock.scheduleAt(ctx.clock.now() + delayMs, callback);
      },
      zwiftData: (device, payload) => {
        ctx.logger.info({ deviceId: device.deviceId, ...payload }, 'Zwift trainer data');
        ctx.events.publish(trainerZwiftDataEvent, { deviceId: device.deviceId, ...payload });
      },
      trainerSpeed: (device, metersPerSecond) => {
        const at = ctx.clock.now();
        ctx.events.publish(measurementTrainerSpeedEvent, {
          deviceId: device.deviceId,
          value: metersPerSecond,
          measuredAt: at,
          receivedAt: at,
          timestampOrigin: 'receive',
        });
      },
      controlChanged: (payload) => ctx.events.publish(trainerControlChangedEvent, payload),
      failed: (message, details) =>
        ctx.reportDiagnostic('trainer-command-failed', message, details),
      lost: (message, details) => ctx.reportDiagnostic('trainer-control-lost', message, details),
    });

    ctx.events.subscribe(deviceRawReadEvent, ({ source, payload }) => {
      if (source === ctx.manifest.id) {
        control.readResult(
          payload.characteristicUuid,
          payload.data === undefined ? undefined : hexToBytes(payload.data),
        );
      }
    });
    ctx.events.subscribe(deviceConnectionChangedEvent, ({ source, payload }) => {
      if (source !== ctx.manifest.id) {
        return;
      }
      if (payload.state === 'connected') {
        control.connected(
          { deviceId: payload.deviceId, deviceName: payload.deviceName },
          payload.characteristics ?? [],
        );
      } else {
        control.disconnected();
      }
    });
    ctx.events.subscribe(deviceRawWriteFailedEvent, ({ source, payload }) => {
      if (source === ctx.manifest.id) {
        control.writeFailed(hexToBytes(payload.data), payload.reason, payload.characteristicUuid);
      }
    });
    // The bicycle frozen for a session; it arrives right before the session runs.
    let frozen: ActivityEquipmentPayload | undefined;
    ctx.events.subscribe(activityEquipmentEvent, ({ payload }) => {
      frozen = payload;
    });
    let session: string | undefined;
    ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
      if (payload.state === 'idle') {
        session = undefined;
        control.workoutHalted(false);
        return;
      }
      if (payload.state === 'finished') {
        session = undefined;
        control.workoutHalted(false);
        control.rideFinished();
        return;
      }
      if (payload.sessionId !== session) {
        session = payload.sessionId;
        control.workoutHalted(false);
      }
      if (payload.state === 'running') {
        const drivetrain =
          frozen?.sessionId === payload.sessionId ? frozen.bicycle.drivetrain : undefined;
        control.drivetrain(
          drivetrain && {
            lowest: Math.min(...drivetrain.chainrings) / Math.max(...drivetrain.sprockets),
            highest: Math.max(...drivetrain.chainrings) / Math.min(...drivetrain.sprockets),
          },
        );
        control.rideStarted();
      }
    });
    ctx.events.subscribe(trainerCompensationChosenEvent, ({ payload }) => {
      control.compensationChosen(payload.enabled);
    });
    ctx.events.subscribe(trainerCatchUpChosenEvent, ({ payload }) => {
      control.catchUpChosen(payload.enabled);
    });
    ctx.events.subscribe(trainerShiftingChosenEvent, ({ payload }) => {
      control.shiftingChosen(payload.mode);
    });
    ctx.events.subscribe(workoutHaltChangedEvent, ({ payload }) => {
      control.workoutHalted(payload.state !== 'running');
    });
    ctx.events.subscribe(trainerTargetPowerEvent, ({ payload }) => {
      control.targetPower(payload.watts);
    });
    // The mass the physics simulates, for the Zwift protocol's physical parameters (ADR 0134).
    ctx.events.subscribe(physicsStateEvent, ({ payload }) => {
      control.simulatedMass(payload.mass);
      control.wheelPowered(payload.wheelPower);
    });
    // A derived event of the physics, not a physics input: the load the trainer should feel.
    ctx.events.subscribe(physicsStateBatchEvent, ({ payload }) => {
      control.accelerated(
        payload.samples.map((sample) => ({
          acceleration: sample.acceleration,
          ratio: sample.trainerLoad?.virtualGear?.ratio,
          freewheeling:
            sample.trainerLoad?.freewheel !== undefined &&
            (sample.trainerLoad.freewheel.state === 'freewheel' ||
              sample.trainerLoad.freewheel.load < 1),
        })),
      );
      const last = payload.samples.at(-1);
      if (last) {
        control.moved(last.speed);
      }
      control.loaded(last?.trainerLoad);
    });

    links.set(
      ctx,
      startBlePeripheralLink({
        ctx,
        centrals: ctx.capabilities.getAll(bleCentralCapability),
        characteristic: {
          serviceUuid: FTMS_SERVICE_UUID,
          characteristicUuid: INDOOR_BIKE_DATA_CHARACTERISTIC_UUID,
        },
        optionalSubscriptions: [CONTROL_POINT, ZWIFT_NOTIFY, ZWIFT_RESPONSE],
        reads: [
          {
            serviceUuid: FTMS_SERVICE_UUID,
            characteristicUuid: FITNESS_MACHINE_FEATURE_CHARACTERISTIC_UUID,
          },
          {
            serviceUuid: FTMS_SERVICE_UUID,
            characteristicUuid: SUPPORTED_POWER_RANGE_CHARACTERISTIC_UUID,
          },
        ],
        label: 'trainer',
        kind: 'trainer',
        memory,
        onNotification: (peripheral, packet, characteristicUuid) => {
          if (characteristicUuid === FITNESS_MACHINE_CONTROL_POINT_CHARACTERISTIC_UUID) {
            control.response(packet);
          } else if (ZWIFT_CHARACTERISTICS.has(characteristicUuid)) {
            control.zwiftPacket(packet);
          } else {
            const data = handleIndoorBikeData(ctx, peripheral, packet);
            if (data) {
              control.ridden(data.cadenceRpm, data.powerWatts);
            }
          }
        },
      }),
    );
  },

  async stop(ctx) {
    await links.get(ctx)?.stop();
  },
});
