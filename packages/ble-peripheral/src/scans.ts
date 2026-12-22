// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type BleCentral,
  type BleDiscoveredPeripheral,
  type BleRoute,
  normalizeBleUuid,
} from '@ridrs/contracts';
import type { LinkCoreOptions, LinkPort } from './link.ts';
import type { Sighting } from './selection.ts';

/**
 * A device a scan has not reported for this long has fallen silent and leaves the list. Scans
 * report every device they still hear every `BLE_SCAN_REPORT_INTERVAL_MS`.
 */
const SILENT_AFTER_MS = 15_000;
/** How often the link looks for devices that fell silent. */
const SILENCE_CHECK_MS = 1000;

export function createScans(
  options: LinkCoreOptions,
  port: LinkPort,
  centrals: ReadonlyMap<BleRoute, BleCentral>,
  sightings: Sighting[],
  sighted: (route: BleRoute, peripheral: BleDiscoveredPeripheral) => void,
  drop: (gone: readonly Sighting[]) => void,
) {
  const { ctx, label, characteristic } = options;
  const serviceUuid = normalizeBleUuid(characteristic.serviceUuid);
  const scans = new Map<BleRoute, AbortController>();
  /** Running while any link scans: drops the devices that fell silent. */
  let silenceCheck: ReturnType<typeof setInterval> | undefined;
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

  function updateTimer() {
    if (scans.size > 0) silenceCheck ??= setInterval(dropSilent, SILENCE_CHECK_MS);
    else {
      clearInterval(silenceCheck);
      silenceCheck = undefined;
    }
  }

  const reconcile = (needed: boolean) => {
    for (const [route, central] of centrals) {
      const running = scans.get(route);
      if (needed && !running) {
        startScan(route, central);
      } else if (!needed && running) {
        scans.delete(route);
        running.abort();
      }
    }

    updateTimer();
    publishScans();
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
          updateTimer();
          if (!ctx.signal.aborted) {
            publishScans();
          }
        }
      });
  };

  function stop() {
    for (const scan of scans.values()) scan.abort();
    scans.clear();
    updateTimer();
  }
  ctx.signal.addEventListener('abort', stop, { once: true });
  return { reconcile, stop };
}
