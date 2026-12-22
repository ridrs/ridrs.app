// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  BATTERY_LEVEL_CHARACTERISTIC_UUID,
  BATTERY_SERVICE_UUID,
  type BleCentral,
  type BleCharacteristicTarget,
  type BleConnection,
  type BleRoute,
  type BleWriteOptions,
  bytesToHex,
  type DeviceConnectionState,
  deviceRawNotificationEvent,
  deviceRawReadEvent,
  deviceRawWriteEvent,
  deviceRawWriteFailedEvent,
  normalizeBleUuid,
} from '@ridrs/contracts';
import pRetry from 'p-retry';
import type { LinkCoreOptions, LinkPort, LinkWriteOptions } from './link.ts';
import type { Sighting } from './selection.ts';
import { WriteLine } from './write-line.ts';

const RECONNECT_BACKOFF = {
  retries: Number.POSITIVE_INFINITY,
  factor: 2,
  minTimeout: 1000,
  maxTimeout: 30_000,
  randomize: false,
} as const;
/**
 * A write that has not settled after this long stalls its connection (ADR 0184): the link drops
 * it and connects again. No device of ridrs needs this long for a write; macOS that stopped
 * sending writes without response failed each one only after `blec`'s 10 s.
 */
const WRITE_STALL_MS = 5000;

/** Any device may tell its battery level: the link reads it and follows it, for every kind. */
const BATTERY_LEVEL: BleCharacteristicTarget = {
  serviceUuid: BATTERY_SERVICE_UUID,
  characteristicUuid: BATTERY_LEVEL_CHARACTERISTIC_UUID,
};

interface Connected {
  readonly token: object;
  readonly deviceId: string;
  readonly route: BleRoute;
  readonly connection: BleConnection;
  /** Its writes, one after another (ADR 0184). */
  readonly writes: WriteLine;
  /** Ends its subscriptions and its writes. */
  readonly teardown: () => void;
}

/** A connection attempt in flight: over which link, and how to call it off. */
interface Attempt {
  readonly route: BleRoute;
  readonly controller: AbortController;
}

/** One subscription set, retry loop and write line for the currently selected device. */
export function createConnection(
  options: LinkCoreOptions,
  port: LinkPort,
  centrals: ReadonlyMap<BleRoute, BleCentral>,
  publishState: (state: DeviceConnectionState, characteristics?: readonly string[]) => void,
  reconcileScans: () => void,
  remember: (s: Sighting) => void,
) {
  const { ctx, label, characteristic } = options;
  // The adapter can return the same handle again while an old setup is unwinding.
  const owners = new WeakMap<BleConnection, object>();
  let generation = 0;
  let connected: Connected | undefined;
  let attempt: Attempt | undefined;
  const connectAndSubscribe = async (
    sighting: Sighting,
    route: BleRoute,
    central: BleCentral,
    id: string,
    signal: AbortSignal,
  ): Promise<void> => {
    const connection = await central.connect(id, { signal });
    const token = {};
    if (owners.has(connection)) signal.throwIfAborted();
    owners.set(connection, token);
    let lost = false;
    const check = () => {
      signal.throwIfAborted();
      ctx.signal.throwIfAborted();
      if (lost) throw new Error('device disconnected during setup');
    };
    const unsubscribes: (() => void)[] = [];
    const stopListening = connection.onDisconnected(() => {
      lost = true;
      if (connected?.token !== token) return;
      const previous = connected;
      connected = undefined;
      previous.teardown();
      if (!ctx.signal.aborted) connect(sighting, 'lost');
    });
    const teardown = () => {
      stopListening();
      for (const unsubscribe of unsubscribes) unsubscribe();
    };
    const subscribed: string[] = [];

    try {
      const raw =
        (target: BleCharacteristicTarget) =>
        (packet: Uint8Array): void => {
          if (!ctx.signal.aborted && connected?.token === token) {
            // The bytes are an input; they are decoded in the input's turn (below).
            ctx.inputs.accept(deviceRawNotificationEvent, {
              deviceId: sighting.deviceId,
              deviceName: sighting.name,
              serviceUuid: normalizeBleUuid(target.serviceUuid),
              characteristicUuid: normalizeBleUuid(target.characteristicUuid),
              data: bytesToHex(packet),
              receivedAt: ctx.clock.now(),
            });
          }
        };
      check();
      unsubscribes.push(await connection.subscribe(characteristic, raw(characteristic)));
      check();
      for (const target of options.optionalSubscriptions ?? []) {
        try {
          unsubscribes.push(await connection.subscribe(target, raw(target)));
          subscribed.push(normalizeBleUuid(target.characteristicUuid));
        } catch (error) {
          ctx.logger.info(
            { err: error, characteristic: target.characteristicUuid },
            `${label} has no ${target.characteristicUuid}`,
          );
        }
        check();
      }
      // The battery level: one byte in percent. A device without the Battery Service has none.
      const battery = (data: Uint8Array): void => {
        const level = data[0];
        if (level !== undefined && level <= 100 && !ctx.signal.aborted) {
          // The level is app state (ADR 0069): the ride does not need it.
          port.battery(sighting.deviceId, level);
        }
      };
      try {
        unsubscribes.push(
          await connection.subscribe(BATTERY_LEVEL, (data) => {
            if (connected?.token === token) {
              battery(data);
            }
          }),
        );
      } catch {
        // Not every device notifies its battery level; the read below still tells it.
      }
      check();
      const level = await connection.read(BATTERY_LEVEL).catch(() => undefined);
      check();
      if (level) battery(level);
      for (const target of options.reads ?? []) {
        // Read results come from BLE I/O: they enter the simulation as inputs.
        const result = await connection.read(target).then(
          (data) => ({ data: bytesToHex(data) }),
          (error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }),
        );
        check();
        ctx.inputs.accept(deviceRawReadEvent, {
          deviceId: sighting.deviceId,
          deviceName: sighting.name,
          serviceUuid: normalizeBleUuid(target.serviceUuid),
          characteristicUuid: normalizeBleUuid(target.characteristicUuid),
          ...result,
          receivedAt: ctx.clock.now(),
        });
      }
      if (options.handshake) {
        await connection.write(options.handshake.characteristic, options.handshake.data);
      }
      check();
    } catch (error) {
      teardown();
      if (owners.get(connection) === token) {
        owners.delete(connection);
        await connection.disconnect().catch(() => undefined);
      }
      throw error;
    }

    const writes = new WriteLine({
      stallMs: WRITE_STALL_MS,
      stalled: () => {
        if (connected?.token !== token || ctx.signal.aborted) {
          return;
        }
        // The link no longer gets writes through: lost, as if the device had gone (ADR 0184).
        ctx.logger.warn({ route }, `${label} write stalled: connecting again`);
        connected.teardown();
        connected = undefined;
        void connection.disconnect().catch(() => undefined);
        connect(sighting, 'lost');
      },
    });
    connected = {
      token,
      deviceId: sighting.deviceId,
      route,
      connection,
      writes,
      teardown: () => {
        owners.delete(connection);
        writes.close();
        teardown();
      },
    };
    publishState('connected', options.optionalSubscriptions ? subscribed : undefined);
    remember(sighting);
    reconcileScans();
  };

  /**
   * Connects the chosen device over its link, over and over with backoff until it works. After a
   * loss the first real attempt comes after the initial backoff delay.
   */
  const connect = (sighting: Sighting, why: 'first' | 'lost' | 'rider'): void => {
    const route = sighting.route;
    const central = route && centrals.get(route);
    if (!central || ctx.signal.aborted) {
      return;
    }
    generation++;
    const id = sighting.peripheralId;
    attempt?.controller.abort();
    const controller = new AbortController();
    const current: Attempt = { route, controller };
    attempt = current;
    publishState(why === 'lost' ? 'reconnecting' : 'connecting');
    reconcileScans();
    const abort = () => controller.abort();
    ctx.signal.addEventListener('abort', abort, { once: true });
    let failed = false;
    void pRetry(
      async (attemptNumber) => {
        // Attempt 1 stands for the connection that was just lost.
        if (why === 'lost' && attemptNumber === 1) {
          throw new Error('connection lost');
        }
        await connectAndSubscribe(sighting, route, central, id, controller.signal);
      },
      {
        ...RECONNECT_BACKOFF,
        signal: controller.signal,
        onFailedAttempt: () => {
          if (!failed && why !== 'lost' && !controller.signal.aborted) {
            failed = true;
            publishState('reconnecting');
          }
        },
      },
    )
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          ctx.logger.error({ err: error, route }, `${label} reconnection gave up unexpectedly`);
        }
      })
      .finally(() => {
        ctx.signal.removeEventListener('abort', abort);
        if (attempt === current) {
          attempt = undefined;
        }
      });
  };
  /** Ends the connection the link holds and the attempt in flight. */
  const release = async (): Promise<boolean> => {
    const request = ++generation;
    attempt?.controller.abort();
    attempt = undefined;
    const current = connected;
    connected = undefined;
    if (current) {
      current.teardown();
      await current.connection.disconnect().catch(() => undefined);
    }
    return generation === request;
  };
  const write = (
    device: { readonly deviceId: string; readonly deviceName: string },
    target: BleCharacteristicTarget,
    data: Uint8Array,
    writeOptions?: LinkWriteOptions,
  ): void => {
    const written = {
      // The device as the caller knows it from its inputs: a replay has no connection to ask.
      deviceId: device.deviceId,
      deviceName: device.deviceName,
      serviceUuid: normalizeBleUuid(target.serviceUuid),
      characteristicUuid: normalizeBleUuid(target.characteristicUuid),
      data: bytesToHex(data),
    };
    ctx.events.publish(deviceRawWriteEvent, {
      ...written,
      withResponse: writeOptions?.withResponse ?? false,
      writtenAt: ctx.clock.now(),
    });
    const current = connected?.deviceId === device.deviceId ? connected : undefined;
    if (!current) {
      return;
    }
    const { connection } = current;
    const central: BleWriteOptions =
      writeOptions?.withResponse === undefined ? {} : { withResponse: writeOptions.withResponse };
    current.writes.add({
      ...(writeOptions?.latest === undefined ? {} : { latest: writeOptions.latest }),
      send: () => connection.write(target, data, central),
      failed: (reason) => {
        if (!ctx.signal.aborted && connected === current) {
          // The failure is the result of BLE I/O: it enters as an input before anyone reports it.
          ctx.inputs.accept(deviceRawWriteFailedEvent, { ...written, reason });
        }
      },
    });
  };

  return { connect, release, write, route: () => connected?.route ?? attempt?.route };
}
