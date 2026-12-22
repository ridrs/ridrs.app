// SPDX-License-Identifier: AGPL-3.0-or-later

import type { BleDiscoveredPeripheral, BleRoute, RememberedDevices } from '@ridrs/contracts';
import { type Advertised, advertisedApart } from './advertising.ts';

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
/**
 * A device seen over one link. A device both links see is two devices, one per link: the rider
 * switches links by connecting the other one.
 */
export interface Sighting {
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
/** The same device over the other link: same name, nothing in their data tells them apart. */
const alike = (a: Sighting, b: Sighting): boolean =>
  a.route !== b.route &&
  a.name !== '' &&
  a.name === b.name &&
  !advertisedApart(a.advertised, b.advertised);

/** The one device over the other link that is this one, when it is the only one either way. */
export const twinOf = (
  sightings: readonly Sighting[],
  sighting: Sighting,
): Sighting | undefined => {
  const [twin, ...more] = sightings.filter((o) => alike(sighting, o));
  if (!twin || more.length > 0) {
    return undefined;
  }
  return sightings.filter((o) => alike(twin, o)).length === 1 ? twin : undefined;
};

type Used = RememberedDevices['devices'];

export function rememberedRank(used: Used, s: Pick<Sighting, 'route' | 'peripheralId'>): number {
  return used.findIndex((u) => u.route === s.route && u.peripheralId === s.peripheralId);
}

/** Preference is independent of taking a device, which can reserve a part for this link. */
export function preferred(
  sightings: readonly Sighting[],
  used: Used,
  onlyRemembered: boolean,
): Sighting[] {
  const rank = (s: Sighting) => {
    const index = rememberedRank(used, s);
    return index < 0 ? Infinity : index;
  };
  return sightings
    .filter((s) => !onlyRemembered || !used.length || rememberedRank(used, s) >= 0)
    .toSorted(
      (a, b) =>
        rank(a) - rank(b) ||
        Number(b.route === 'local') - Number(a.route === 'local') ||
        (b.rssi ?? -Infinity) - (a.rssi ?? -Infinity),
    );
}

export function choiceDelay(best: Sighting, used: Used, direct: boolean): number {
  if (used.length) return rememberedRank(used, best) === 0 ? 0 : USED_BEFORE_WAIT_MS;
  return best.route === 'local' || !direct ? 0 : DIRECT_LINK_WAIT_MS;
}
