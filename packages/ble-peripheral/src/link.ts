// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type BleCentral,
  type BleCharacteristicTarget,
  type BleDiscoveredPeripheral,
  type BleRoute,
  type BleWriteOptions,
  type DeviceCandidate,
  type DeviceConnectionChangedPayload,
  type DeviceConnectionState,
  type DeviceKind,
  type DeviceUsedBefore,
  deviceConnectionChangedEvent,
  deviceRawNotificationEvent,
  hexToBytes,
  normalizeBleUuid,
  type PluginContext,
  REMEMBERED_DEVICES_MAX,
  type RememberedDevices,
} from '@ridrs/contracts';
import { advertisedAfter, advertisesNews } from './advertising.ts';
import { createConnection } from './connection.ts';
import type { DeviceMemory } from './memory.ts';
import { createScans } from './scans.ts';
import { choiceDelay, preferred, rememberedRank, type Sighting, twinOf } from './selection.ts';
import { registerDeviceLink } from './status.ts';

/** How many devices used before the status names besides the current one. */
const USED_BEFORE_SHOWN = 3;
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
 * What the link is after: the first device found, a device the rider chose, or none on its own
 * since the rider forgot the device, until a device setup opens again.
 */
type Want = 'first' | 'chosen' | 'none';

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
  const characteristicUuid = normalizeBleUuid(characteristic.characteristicUuid);
  const centrals = new Map<BleRoute, BleCentral>();
  for (const central of options.centrals) {
    centrals.set(routeOf(central), central);
  }

  const sightings: Sighting[] = [];
  const memory = options.memory;
  let want: Want = memory?.remembered?.forgotten ? 'none' : 'first';
  /** The devices used last, the one used last first: they connect on their own in that order. */
  let used: RememberedDevices['devices'] = memory?.remembered?.devices ?? [];
  const rankOf = (s: Sighting) => rememberedRank(used, s);
  /** A part of a device made of several parts remembers only its own device. */
  const keeps = options.onlyRemembered ? 1 : REMEMBERED_DEVICES_MAX;
  let chosen: Sighting | undefined;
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

  const takes = (sighting: Sighting): boolean =>
    options.accept?.(foundOf(sighting, twinOf(sightings, sighting))) ?? true;

  const publishState = (
    state: DeviceConnectionState,
    characteristics?: readonly string[],
  ): void => {
    const deviceId = chosen?.deviceId ?? '';
    const deviceName = chosen?.name ?? '';
    const route = connection.route() ?? lastRoute;
    lastRoute = route;
    lastState = state;
    ctx.logger.info({ deviceId, deviceName, state, route }, `${label} connection state: ${state}`);
    const change: DeviceConnectionChangedPayload = {
      deviceId,
      deviceName,
      kind,
      state,
      ...(route ? { route } : {}),
      ...(characteristics ? { characteristics: [...characteristics] } : {}),
    };
    port.state(change);
    publishUsedBefore();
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
    port.found(sightings.map((s) => foundOf(s, twinOf(sightings, s))));
    publishUsedBefore();
  };

  /**
   * Every link scans while a device setup is open, or while there is no device yet and the rider
   * did not forget the device.
   */
  const scanNeeded = (): boolean =>
    !ctx.signal.aborted && (discovery > 0 || (!chosen && want !== 'none'));

  const reconcileScans = () => scans.reconcile(scanNeeded());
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

  /**
   * Connects the best device found that the plugin takes: the one used last first (ADR 0117),
   * then the ones seen directly, then the strongest signal, then the first found. Unless it is
   * settled, it waits a moment for a better one (`final` once the wait is over).
   */
  const chooseFirst = (final = false): void => {
    if (ctx.signal.aborted || want !== 'first' || chosen) {
      return;
    }
    const best = preferred(sightings, used, options.onlyRemembered === true).find(takes);
    if (!best) return;
    const delay = choiceDelay(best, used, centrals.has('local'));
    if (!final && delay > 0) {
      choiceWait ??= setTimeout(() => {
        choiceWait = undefined;
        chooseFirst(true);
      }, delay);
      return;
    }
    clearTimeout(choiceWait);
    choiceWait = undefined;
    chosen = best;
    connection.connect(best, 'first');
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

  const scans = createScans(options, port, centrals, sightings, sighted, drop);
  const connection = createConnection(
    options,
    port,
    centrals,
    publishState,
    reconcileScans,
    remember,
  );
  const connectRequested = (deviceId: string): void => {
    const sighting = sightings.find((s) => s.deviceId === deviceId);
    // Several links of one plugin share out the devices: a device another one holds stays there.
    if (!sighting || !takes(sighting)) {
      return;
    }
    want = 'chosen';
    if (sighting === chosen && connection.route()) {
      return;
    }
    void connection.release().then((latest) => {
      if (!latest) return;
      if (ctx.signal.aborted) {
        return;
      }
      chosen = sighting;
      connection.connect(sighting, 'rider');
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
    void connection.release().then((latest) => {
      if (!latest) return;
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
    void connection.release().then((latest) => {
      if (!latest) return;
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

  // A device forgotten in an earlier run: nothing is looked for until a device setup opens.
  publishState(want === 'none' ? 'disconnected' : 'searching');
  reconcileScans();

  const link: BlePeripheralLink = {
    write: connection.write,
    async stop(): Promise<void> {
      clearTimeout(choiceWait);
      choiceWait = undefined;
      scans.stop();
      await connection.release();
      publishState('disconnected');
    },
  };
  return { link, control };
}
