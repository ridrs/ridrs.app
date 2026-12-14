// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  BATTERY_LEVEL_CHARACTERISTIC_UUID,
  BATTERY_SERVICE_UUID,
  type BleCentral,
  type BleCharacteristicTarget,
  type BleConnection,
  type BleDiscoveredPeripheral,
  type BleRoute,
  type BleWriteOptions,
  bytesToHex,
  type DeviceCandidate,
  type DeviceConnectionChangedPayload,
  type DeviceConnectionState,
  type DeviceKind,
  type DeviceUsedBefore,
  deviceConnectionChangedEvent,
  deviceRawNotificationEvent,
  deviceRawReadEvent,
  deviceRawWriteEvent,
  deviceRawWriteFailedEvent,
  hexToBytes,
  normalizeBleUuid,
  type PluginContext,
  REMEMBERED_DEVICES_MAX,
  type RememberedDevices,
} from '@ridrs/contracts';
import pRetry from 'p-retry';
import {
  type Advertised,
  advertisedAfter,
  advertisedApart,
  advertisesNews,
} from './advertising.ts';
import type { DeviceMemory } from './memory.ts';
import { registerDeviceLink } from './status.ts';
import { WriteLine } from './write-line.ts';

const RECONNECT_BACKOFF = {
  retries: Number.POSITIVE_INFINITY,
  factor: 2,
  minTimeout: 1000,
  maxTimeout: 30_000,
  randomize: false,
} as const;

/**
 * How long a device that only the companion saw waits for this device's Bluetooth to see it too,
 * before it connects through the companion: the direct link is always preferred.
 */
const DIRECT_LINK_WAIT_MS = 2000;

/**
 * How long a device found waits for a device used later to show up, while the link remembers
 * devices (ADR 0117): the device used last connects at once, any other only after this.
 */
const USED_BEFORE_WAIT_MS = 5000;

/** How many devices used before the status names besides the current one. */
const USED_BEFORE_SHOWN = 3;

/**
 * A device a scan has not reported for this long has fallen silent and leaves the list. Scans
 * report every device they still hear every `BLE_SCAN_REPORT_INTERVAL_MS`.
 */
const SILENT_AFTER_MS = 15_000;
/** How often the link looks for devices that fell silent. */
const SILENCE_CHECK_MS = 1000;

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

export interface BlePeripheralLinkOptions {
  readonly ctx: PluginContext;
  /** Every `ble.central`: this device's Bluetooth and the companion, each its own link. */
  readonly centrals: readonly BleCentral[];
  /** The service to scan for and the characteristic to subscribe to. */
  readonly characteristic: BleCharacteristicTarget;
  /** Kind of device for log messages, e.g. "trainer". */
  readonly label: string;
  /** What the device is for; every connection state carries it. */
  readonly kind: DeviceKind;
  /**
   * Written once on every connection, after subscribing, for devices that only start notifying
   * when greeted. The connection counts as `connected` only once it is written.
   */
  readonly handshake?: {
    readonly characteristic: BleCharacteristicTarget;
    readonly data: Uint8Array;
  };
  /**
   * Characteristics a device may not have (a control point), subscribed on every connection
   * after the main one; a failed one is left out. Their notifications and indications are raw
   * notifications like the main one's; `connected` names the ones subscribed (`characteristics`).
   */
  readonly optionalSubscriptions?: readonly BleCharacteristicTarget[];
  /**
   * Read on every connection before it counts as `connected`; each result, a failure too, enters
   * as a `device.raw-read` input.
   */
  readonly reads?: readonly BleCharacteristicTarget[];
  /**
   * Raw notification bytes; decoding stays with the device plugin. Every packet is published as
   * `device.raw-notification` first, malformed ones too.
   */
  readonly onNotification: (
    peripheral: BleDiscoveredPeripheral,
    packet: Uint8Array,
    characteristicUuid: string,
  ) => void;
  /**
   * What the link remembers across runs (ADR 0054, ADR 0117); without it, the choices last for
   * this run. The device used last that is in reach connects on its own, else the best device
   * found; a forgotten device stays forgotten.
   */
  readonly memory?: DeviceMemory;
}

/** How the link writes: the central's options, and what the write stands for. */
export interface LinkWriteOptions extends BleWriteOptions {
  /**
   * The kind of state the write sets, when only the newest of the kind matters (a trainer's gear
   * or load, ADR 0184): a write of the same kind still waiting is dropped for this one.
   */
  readonly latest?: string;
}

export interface BlePeripheralLink {
  /**
   * Writes to the connected device, in a turn: publishes `device.raw-write` at once, then writes
   * when a connection is there (a replay has none), one write after another (ADR 0184). A failed
   * write enters as a `device.raw-write-failed` input; a write that hangs drops the connection,
   * which connects again.
   */
  write(
    device: { readonly deviceId: string; readonly deviceName: string },
    target: BleCharacteristicTarget,
    data: Uint8Array,
    options?: LinkWriteOptions,
  ): void;
  /** Unsubscribes, disconnects and publishes `disconnected`. */
  stop(): Promise<void>;
}

/**
 * A device a link found, as it reports it: the candidate, with its link, its id on the link and its
 * advertisement as last seen (which part of a device it is, when it says).
 */
export interface FoundDevice extends DeviceCandidate {
  readonly route: BleRoute;
  readonly peripheralId: string;
  /** Its id on its link, its name and its advertising data as last seen. */
  readonly peripheral: BleDiscoveredPeripheral;
}

/** Where a link reports what it does; the link of a device of one part reports to its status. */
export interface LinkPort {
  state(payload: DeviceConnectionChangedPayload): void;
  found(devices: readonly FoundDevice[]): void;
  scans(routes: readonly BleRoute[]): void;
  battery(deviceId: string, level: number): void;
  /** The devices used before besides the current one; a link without memory names none. */
  usedBefore?(devices: readonly DeviceUsedBefore[]): void;
}

/** What a device made of several parts asks of the link of one part. */
export interface LinkControl {
  connect(deviceId: string): void;
  /** Lets the device go and stops looking on its own, also when it holds none yet. */
  forget(): void;
  discover(active: boolean): void;
  /** Lets the device go, and connects the best device found it takes, as with nothing remembered. */
  seek(): void;
}

export interface LinkCoreOptions extends BlePeripheralLinkOptions {
  /** Whether to take a found device; asked every time. Every device by default. */
  readonly accept?: (device: FoundDevice) => boolean;
  /** Whether the link decodes its raw inputs itself (default); else its owner does. */
  readonly decode?: boolean;
  /**
   * While the link remembers a device, only a remembered device connects on its own, never the
   * best one found: a part of a device made of several parts waits for its own.
   */
  readonly onlyRemembered?: boolean;
}

/**
 * A device seen over one link. A device both links see is two devices, one per link: the rider
 * switches links by connecting the other one.
 */
interface Sighting {
  /** The id the device is known by in ridrs: the link's own id, unless the other link has it. */
  readonly deviceId: string;
  readonly route: BleRoute;
  /** The device's id on its link. */
  readonly peripheralId: string;
  /** Empty until the link reports it: some devices only send it in a scan response. */
  name: string;
  readonly serviceUuids: readonly string[];
  /** The signal strength the link last reported, in dBm. */
  rssi: number | undefined;
  /** Its advertising data as the link reported it: tells devices of one name apart. */
  advertised: Advertised;
  /** Its manufacturer and service data as last reported. */
  data: Pick<BleDiscoveredPeripheral, 'manufacturerData' | 'serviceData'>;
  /** When its link last reported it, or started to scan again. */
  heardAt: number;
}

/**
 * What the link is after: the first device found, a device the rider chose, or none on its own
 * since the rider forgot the device, until a device setup opens again.
 */
type Want = 'first' | 'chosen' | 'none';

interface Connected {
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

function routeOf(central: BleCentral): BleRoute {
  return central.route ?? 'local';
}

function dataOf(p: BleDiscoveredPeripheral): Sighting['data'] {
  return {
    ...(p.manufacturerData ? { manufacturerData: p.manufacturerData } : {}),
    ...(p.serviceData ? { serviceData: p.serviceData } : {}),
  };
}

/**
 * The connection lifecycle shared by device plugins: scan for one service over every link,
 * connect to the first device found (one seen directly first, then the strongest signal; a device
 * the companion saw waits a moment for this device's Bluetooth), subscribe to one characteristic,
 * reconnect over the same link with backoff, and publish every state as
 * `device.connection-changed` and every device found, one per link that sees it, as
 * `device.candidates-changed`. The rider can connect another device found, the same one over the
 * other link too, or forget it: then no device connects on its own until a device setup opens
 * again. With a memory these choices outlast the run (ADR 0054). Ends when the plugin's abort
 * signal fires.
 */
export function startBlePeripheralLink(options: BlePeripheralLinkOptions): BlePeripheralLink {
  const { ctx, kind } = options;
  /** What the rider asks of this link; set once the link exists. */
  let control: LinkControl | undefined;
  const board = registerDeviceLink(ctx, kind, {
    connect: (deviceId) => control?.connect(deviceId),
    forget: () => control?.forget(),
    discover: (active) => control?.discover(active),
  });
  const started = createLink(
    options,
    {
      state: (payload) => {
        // Connection results come from BLE I/O: they enter the simulation as inputs.
        ctx.inputs.accept(deviceConnectionChangedEvent, payload);
        // The app's view of the link is app state (ADR 0069).
        board.connection(payload);
      },
      found: (devices) => board.found(devices.map(candidateOf)),
      scans: (routes) => board.scans(routes),
      battery: (deviceId, level) => board.batteries(deviceId, [{ level }]),
      usedBefore: (devices) => board.usedBefore(devices),
    },
    // Without a device, the rider's Remove does nothing.
    { forgetsOnlyAHeldDevice: true },
  );
  control = started.control;
  return started.link;
}

/** The candidate of a device found, for the device status. */
function candidateOf(found: FoundDevice): DeviceCandidate {
  return {
    deviceId: found.deviceId,
    deviceName: found.deviceName,
    routes: [...found.routes],
    ...(found.rssi === undefined ? {} : { rssi: found.rssi }),
    ...(found.sameDeviceAs === undefined ? {} : { sameDeviceAs: found.sameDeviceAs }),
  };
}

/**
 * The connection lifecycle of `startBlePeripheralLink`, reporting to `port`: a device of one part
 * reports to its status, a device made of several parts runs one per part (`startBlePartsLink`).
 */
export function createLink(
  options: LinkCoreOptions,
  port: LinkPort,
  behaviour: { readonly forgetsOnlyAHeldDevice?: boolean } = {},
): { readonly link: BlePeripheralLink; readonly control: LinkControl } {
  const { ctx, characteristic, label, kind } = options;
  const serviceUuid = normalizeBleUuid(characteristic.serviceUuid);
  const characteristicUuid = normalizeBleUuid(characteristic.characteristicUuid);
  const centrals = new Map<BleRoute, BleCentral>();
  for (const central of options.centrals) {
    centrals.set(routeOf(central), central);
  }

  const sightings: Sighting[] = [];
  const scans = new Map<BleRoute, AbortController>();
  const memory = options.memory;
  let want: Want = memory?.remembered?.forgotten ? 'none' : 'first';
  /** The devices used last, the one used last first: they connect on their own in that order. */
  let used: RememberedDevices['devices'] = memory?.remembered?.devices ?? [];
  /** Where a device stands among the devices used last; -1 for one never used. */
  const rankOf = (s: { readonly route: BleRoute; readonly peripheralId: string }): number =>
    used.findIndex((u) => u.route === s.route && u.peripheralId === s.peripheralId);
  /** A part of a device made of several parts remembers only its own device. */
  const keeps = options.onlyRemembered ? 1 : REMEMBERED_DEVICES_MAX;
  let chosen: Sighting | undefined;
  let connected: Connected | undefined;
  let attempt: Attempt | undefined;
  /** The link that carried the device last; connection states name it. */
  let lastRoute: BleRoute | undefined;
  /** The state published last; published again when the device's name arrives. */
  let lastState: DeviceConnectionState = 'searching';
  /** Open device setups; while there is one, every link keeps looking for devices. */
  let discovery = 0;
  /**
   * Running while the best device found waits for a better one: for the direct link, when only
   * the companion saw it, or for a device used later.
   */
  let choiceWait: ReturnType<typeof setTimeout> | undefined;
  /** Running while any link scans: drops the devices that fell silent. */
  let silenceCheck: ReturnType<typeof setInterval> | undefined;

  const takes = (sighting: Sighting): boolean =>
    options.accept?.(foundOf(sighting, twinOf(sighting))) ?? true;

  const publishState = (
    state: DeviceConnectionState,
    characteristics?: readonly string[],
  ): void => {
    const deviceId = chosen?.deviceId ?? '';
    const deviceName = chosen?.name ?? '';
    const route = connected?.route ?? attempt?.route ?? lastRoute;
    lastRoute = route;
    lastState = state;
    ctx.logger.info({ deviceId, deviceName, state, route }, `${label} connection state: ${state}`);
    const connection: DeviceConnectionChangedPayload = {
      deviceId,
      deviceName,
      kind,
      state,
      ...(route ? { route } : {}),
      ...(characteristics ? { characteristics: [...characteristics] } : {}),
    };
    port.state(connection);
    publishUsedBefore();
  };

  /** The same device over the other link: same name, nothing in their data tells them apart. */
  const alike = (a: Sighting, b: Sighting): boolean =>
    a.route !== b.route &&
    a.name !== '' &&
    a.name === b.name &&
    !advertisedApart(a.advertised, b.advertised);

  /** The one device over the other link that is this one, when it is the only one either way. */
  const twinOf = (sighting: Sighting): Sighting | undefined => {
    const [twin, ...more] = sightings.filter((o) => alike(sighting, o));
    if (!twin || more.length > 0) {
      return undefined;
    }
    return sightings.filter((o) => alike(twin, o)).length === 1 ? twin : undefined;
  };

  const foundOf = (s: Sighting, twin: Sighting | undefined): FoundDevice => ({
    deviceId: s.deviceId,
    deviceName: s.name,
    routes: [s.route],
    ...(s.rssi === undefined ? {} : { rssi: s.rssi }),
    ...(twin ? { sameDeviceAs: twin.deviceId } : {}),
    route: s.route,
    peripheralId: s.peripheralId,
    peripheral: {
      peripheralId: s.peripheralId,
      name: s.name,
      serviceUuids: s.serviceUuids,
      ...(s.rssi === undefined ? {} : { rssi: s.rssi }),
      ...s.data,
    },
  });

  /** The devices used before named last; published again only when they change. */
  let usedShown = '';

  /** The devices used last besides the current one, with their id while they are found. */
  const publishUsedBefore = (): void => {
    if (!port.usedBefore) {
      return;
    }
    const devices: DeviceUsedBefore[] = used
      .filter(
        (u) => !(chosen && u.route === chosen.route && u.peripheralId === chosen.peripheralId),
      )
      .slice(0, USED_BEFORE_SHOWN)
      .map((u) => {
        const found = sightings.find(
          (s) => s.route === u.route && s.peripheralId === u.peripheralId,
        );
        return {
          deviceName: found?.name || u.name,
          route: u.route,
          ...(found ? { deviceId: found.deviceId } : {}),
        };
      });
    const json = JSON.stringify(devices);
    if (json !== usedShown) {
      usedShown = json;
      // The devices used before are app state (ADR 0069): the ride does not need them.
      port.usedBefore(devices);
    }
  };

  // Devices found are app state (ADR 0069): the ride does not need them.
  const publishCandidates = (): void => {
    port.found(sightings.map((s) => foundOf(s, twinOf(s))));
    publishUsedBefore();
  };

  /** The links named as scanning last; published again only when they change. */
  let scanning = '';

  /** The links that scan now: a scan ended or failed is no longer one of them. */
  const publishScans = (): void => {
    const routes = [...scans.keys()];
    if (routes.join() === scanning) {
      return;
    }
    scanning = routes.join();
    // Which links look for devices is app state (ADR 0069): the ride does not need it.
    port.scans(routes);
  };

  /**
   * Every link scans while a device setup is open, or while there is no device yet and the rider
   * did not forget the device.
   */
  const scanNeeded = (): boolean =>
    !ctx.signal.aborted && (discovery > 0 || (!chosen && want !== 'none'));

  const reconcileScans = (): void => {
    for (const [route, central] of centrals) {
      const running = scans.get(route);
      const needed = scanNeeded();
      if (needed && !running) {
        startScan(route, central);
      } else if (!needed && running) {
        scans.delete(route);
        running.abort();
      }
    }
    if (scans.size > 0) {
      silenceCheck ??= setInterval(dropSilent, SILENCE_CHECK_MS);
    } else {
      clearInterval(silenceCheck);
      silenceCheck = undefined;
    }
    publishScans();
  };

  /** A device leaves the list, unless it is the one the link holds: that one reconnects. */
  const drop = (gone: readonly Sighting[]): void => {
    const dropped = gone.filter((s) => s !== chosen);
    if (dropped.length === 0) {
      return;
    }
    for (const sighting of dropped) {
      sightings.splice(sightings.indexOf(sighting), 1);
    }
    publishCandidates();
  };

  /** Only a scan that runs hears its devices: the others' devices keep their place. */
  const dropSilent = (): void => {
    const now = ctx.clock.now();
    drop(sightings.filter((s) => scans.has(s.route) && now - s.heardAt >= SILENT_AFTER_MS));
  };

  const startScan = (route: BleRoute, central: BleCentral): void => {
    const controller = new AbortController();
    const abort = () => controller.abort();
    ctx.signal.addEventListener('abort', abort, { once: true });
    scans.set(route, controller);
    // Not heard while no scan ran: the new scan gets its full time to hear them again.
    const now = ctx.clock.now();
    for (const sighting of sightings) {
      if (sighting.route === route) {
        sighting.heardAt = now;
      }
    }
    void (async () => {
      for await (const peripheral of central.scan({
        serviceUuids: [serviceUuid],
        signal: controller.signal,
      })) {
        if (controller.signal.aborted) {
          break;
        }
        if (peripheral.vanished) {
          drop(
            sightings.filter(
              (s) => s.route === route && s.peripheralId === peripheral.peripheralId,
            ),
          );
          continue;
        }
        // Centrals may report more than asked for: never take another plugin's device.
        if (peripheral.serviceUuids.some((uuid) => normalizeBleUuid(uuid) === serviceUuid)) {
          sighted(route, peripheral);
        }
      }
    })()
      .catch((error: unknown) => {
        if (!controller.signal.aborted && !ctx.signal.aborted) {
          ctx.logger.error({ err: error, route }, `${label} search failed`);
        }
      })
      .finally(() => {
        ctx.signal.removeEventListener('abort', abort);
        if (scans.get(route) === controller) {
          scans.delete(route);
          if (!ctx.signal.aborted) {
            publishScans();
          }
        }
      });
  };

  /** One device seen over one link; over the other link, the same device is another one. */
  const sighted = (route: BleRoute, peripheral: BleDiscoveredPeripheral): void => {
    const known = sightings.find(
      (s) => s.route === route && s.peripheralId === peripheral.peripheralId,
    );
    if (known) {
      known.heardAt = ctx.clock.now();
      // Seen again: only its name, when it had none yet, and its signal can be news.
      let news = false;
      if (!known.name && peripheral.name) {
        named(known, peripheral.name);
        news = true;
      }
      if (peripheral.rssi !== undefined && known.rssi !== peripheral.rssi) {
        known.rssi = peripheral.rssi;
        news = true;
      }
      if (advertisesNews(known.advertised, peripheral)) {
        known.advertised = advertisedAfter(known.advertised, peripheral);
        news = true;
      }
      if (peripheral.manufacturerData || peripheral.serviceData) {
        known.data = { ...known.data, ...dataOf(peripheral) };
      }
      if (news) {
        publishCandidates();
      }
      return;
    }
    // Requests name a device by id alone: one the other link uses already takes the link's name.
    const idTaken = sightings.some((s) => s.deviceId === peripheral.peripheralId);
    sightings.push({
      deviceId: idTaken ? `${route}:${peripheral.peripheralId}` : peripheral.peripheralId,
      route,
      peripheralId: peripheral.peripheralId,
      name: peripheral.name,
      serviceUuids: peripheral.serviceUuids.map(normalizeBleUuid),
      rssi: peripheral.rssi,
      advertised: advertisedAfter(undefined, peripheral),
      data: dataOf(peripheral),
      heardAt: ctx.clock.now(),
    });
    publishCandidates();
    chooseFirst();
  };

  /** A device seen without its name took it. */
  const named = (sighting: Sighting, name: string): void => {
    sighting.name = name;
    if (sighting === chosen) {
      // The connection states carry the name.
      publishState(lastState);
    }
  };

  /** Where a device found stands among the devices used last; a device never used comes after. */
  const usedRank = (s: Sighting): number => {
    const rank = rankOf(s);
    return rank === -1 ? Number.POSITIVE_INFINITY : rank;
  };

  /**
   * Whether the best device found connects at once: the device used last always; with none
   * remembered, one seen directly, or any when there is no direct link to wait for.
   */
  const settled = (best: Sighting): boolean =>
    used.length > 0 ? rankOf(best) === 0 : best.route === 'local' || !centrals.has('local');

  /**
   * Connects the best device found that the plugin takes: the one used last first (ADR 0117),
   * then the ones seen directly, then the strongest signal, then the first found. Unless it is
   * settled, it waits a moment for a better one (`final` once the wait is over).
   */
  const chooseFirst = (final = false): void => {
    if (ctx.signal.aborted || want !== 'first' || chosen) {
      return;
    }
    const strict = options.onlyRemembered === true && used.length > 0;
    // Asked in this order, and only until one is taken: taking a device may hold it for the link.
    const best = sightings
      .filter((s) => !strict || rankOf(s) !== -1)
      .toSorted(
        (a, b) =>
          usedRank(a) - usedRank(b) ||
          Number(b.route === 'local') - Number(a.route === 'local') ||
          (b.rssi ?? Number.NEGATIVE_INFINITY) - (a.rssi ?? Number.NEGATIVE_INFINITY),
      )
      .find(takes);
    if (!best) {
      return;
    }
    if (!final && !settled(best)) {
      choiceWait ??= setTimeout(
        () => {
          choiceWait = undefined;
          chooseFirst(true);
        },
        used.length > 0 ? USED_BEFORE_WAIT_MS : DIRECT_LINK_WAIT_MS,
      );
      return;
    }
    clearTimeout(choiceWait);
    choiceWait = undefined;
    chosen = best;
    connect('first');
  };

  const connectAndSubscribe = async (
    sighting: Sighting,
    route: BleRoute,
    central: BleCentral,
    id: string,
    signal: AbortSignal,
  ): Promise<void> => {
    const connection = await central.connect(id, { signal });
    let teardown: (() => void) | undefined;
    const subscribed: string[] = [];

    try {
      const raw =
        (target: BleCharacteristicTarget) =>
        (packet: Uint8Array): void => {
          if (!ctx.signal.aborted && connected?.connection === connection) {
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
      const unsubscribes = [await connection.subscribe(characteristic, raw(characteristic))];
      const stopListening = connection.onDisconnected(() => {
        if (connected?.connection !== connection) {
          return;
        }
        connected.teardown();
        connected = undefined;
        if (!ctx.signal.aborted) {
          // Lost: the same link tries again; ridrs never switches links on its own.
          connect('lost');
        }
      });
      teardown = () => {
        stopListening();
        for (const unsubscribe of unsubscribes) {
          unsubscribe();
        }
      };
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
            if (connected?.connection === connection) {
              battery(data);
            }
          }),
        );
      } catch {
        // Not every device notifies its battery level; the read below still tells it.
      }
      await connection.read(BATTERY_LEVEL).then(battery, () => undefined);
      for (const target of options.reads ?? []) {
        // Read results come from BLE I/O: they enter the simulation as inputs.
        const result = await connection.read(target).then(
          (data) => ({ data: bytesToHex(data) }),
          (error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }),
        );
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
    } catch (error) {
      teardown?.();
      await connection.disconnect().catch(() => undefined);
      throw error;
    }

    if (signal.aborted || ctx.signal.aborted) {
      teardown();
      await connection.disconnect();
      return;
    }
    const unsubscribe = teardown;
    const writes = new WriteLine({
      stallMs: WRITE_STALL_MS,
      stalled: () => {
        if (connected?.connection !== connection || ctx.signal.aborted) {
          return;
        }
        // The link no longer gets writes through: lost, as if the device had gone (ADR 0184).
        ctx.logger.warn({ route }, `${label} write stalled: connecting again`);
        connected.teardown();
        connected = undefined;
        void connection.disconnect().catch(() => undefined);
        connect('lost');
      },
    });
    connected = {
      route,
      connection,
      writes,
      teardown: () => {
        writes.close();
        unsubscribe();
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
  const connect = (why: 'first' | 'lost' | 'rider'): void => {
    const sighting = chosen;
    const route = sighting?.route;
    const central = route && centrals.get(route);
    if (!sighting || !route || !central) {
      return;
    }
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

  /** The device that connected leads the devices used last: it connects first after a restart. */
  const remember = (sighting: Sighting): void => {
    const rank = rankOf(sighting);
    const name = sighting.name || used[rank]?.name || '';
    if (rank === 0 && used[0]?.name === name) {
      return;
    }
    used = [
      { route: sighting.route, peripheralId: sighting.peripheralId, name },
      ...used.filter((_, i) => i !== rank),
    ].slice(0, keeps);
    memory?.save({ forgotten: false, devices: used });
    publishUsedBefore();
  };

  /** Ends the connection the link holds and the attempt in flight. */
  const release = async (): Promise<void> => {
    attempt?.controller.abort();
    attempt = undefined;
    const current = connected;
    connected = undefined;
    if (current) {
      current.teardown();
      await current.connection.disconnect().catch(() => undefined);
    }
  };

  const connectRequested = (deviceId: string): void => {
    const sighting = sightings.find((s) => s.deviceId === deviceId);
    // Several links of one plugin share out the devices: a device another one holds stays there.
    if (!sighting || !takes(sighting)) {
      return;
    }
    want = 'chosen';
    if (sighting === chosen && (connected || attempt)) {
      return;
    }
    void release().then(() => {
      if (ctx.signal.aborted) {
        return;
      }
      chosen = sighting;
      connect('rider');
    });
  };

  /** Lets the device go: no device connects on its own until a device setup opens again. */
  const forgetRequested = (): void => {
    if (!chosen) {
      if (!behaviour.forgetsOnlyAHeldDevice && want !== 'none') {
        // Nothing held yet: the link only stops taking a device on its own.
        want = 'none';
        if (options.onlyRemembered) {
          used = [];
        }
        clearTimeout(choiceWait);
        choiceWait = undefined;
        memory?.save({ forgotten: true, devices: used });
        publishState(discovery > 0 ? 'searching' : 'disconnected');
        reconcileScans();
      }
      return;
    }
    want = 'none';
    // The device forgotten leaves the devices used last: it no longer connects first.
    const rank = rankOf(chosen);
    used = options.onlyRemembered ? [] : used.filter((_, i) => i !== rank);
    chosen = undefined;
    memory?.save({ forgotten: true, devices: used });
    void release().then(() => {
      // The rider may have connected a device meanwhile.
      if (ctx.signal.aborted || chosen) {
        return;
      }
      lastRoute = undefined;
      publishState(discovery > 0 ? 'searching' : 'disconnected');
      reconcileScans();
    });
  };

  /** A device setup opened: after a forgotten device, the best device found connects again. */
  const discoveryStarted = (): void => {
    if (want !== 'none') {
      return;
    }
    want = 'first';
    if (!chosen) {
      publishState('searching');
    }
    chooseFirst();
  };

  /** The last device setup closed: with the device forgotten, the link stops looking. */
  const discoveryEnded = (): void => {
    if (want === 'none' && !chosen && lastState === 'searching') {
      publishState('disconnected');
    }
  };

  /** Lets the device go and takes the best device found, as with nothing remembered. */
  const seekRequested = (): void => {
    want = 'first';
    used = [];
    if (!chosen) {
      chooseFirst();
      return;
    }
    chosen = undefined;
    void release().then(() => {
      if (ctx.signal.aborted || chosen) {
        return;
      }
      lastRoute = undefined;
      publishState('searching');
      reconcileScans();
      chooseFirst();
    });
  };

  // The rider's requests and the open device setups are services (ADR 0069): never recorded,
  // never done again when a ride continues.
  const control: LinkControl = {
    connect: connectRequested,
    forget: forgetRequested,
    seek: seekRequested,
    discover: (active: boolean): void => {
      const before = discovery;
      discovery = Math.max(0, discovery + (active ? 1 : -1));
      if (before === 0 && discovery > 0) {
        discoveryStarted();
      } else if (before > 0 && discovery === 0) {
        discoveryEnded();
      }
      reconcileScans();
    },
  };

  // Decoding runs in the turn of the raw input, live and on replay alike: a replay injects the
  // recorded raw inputs with this plugin as their source.
  const heard = new Set([
    characteristicUuid,
    ...(options.optionalSubscriptions ?? []).map((t) => normalizeBleUuid(t.characteristicUuid)),
  ]);
  ctx.events.subscribe(deviceRawNotificationEvent, ({ source, payload }) => {
    if (
      options.decode === false ||
      source !== ctx.manifest.id ||
      !heard.has(payload.characteristicUuid)
    ) {
      return;
    }
    options.onNotification(
      {
        peripheralId: payload.deviceId,
        name: payload.deviceName,
        serviceUuids: [payload.serviceUuid],
      },
      hexToBytes(payload.data),
      payload.characteristicUuid,
    );
  });

  ctx.signal.addEventListener('abort', () => clearInterval(silenceCheck), { once: true });

  // A device forgotten in an earlier run: nothing is looked for until a device setup opens.
  publishState(want === 'none' ? 'disconnected' : 'searching');
  reconcileScans();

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
    const current = connected && chosen?.deviceId === device.deviceId ? connected : undefined;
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
        if (!ctx.signal.aborted) {
          // The failure is the result of BLE I/O: it enters as an input before anyone reports it.
          ctx.inputs.accept(deviceRawWriteFailedEvent, { ...written, reason });
        }
      },
    });
  };

  const link: BlePeripheralLink = {
    write,
    async stop(): Promise<void> {
      clearTimeout(choiceWait);
      choiceWait = undefined;
      clearInterval(silenceCheck);
      silenceCheck = undefined;
      for (const scan of scans.values()) {
        scan.abort();
      }
      scans.clear();
      await release();
      publishState('disconnected');
    },
  };
  return { link, control };
}
