// SPDX-License-Identifier: AGPL-3.0-or-later

import { type TrainerControlChangedPayload, trainerControlChangedEvent } from '@ridrs/contracts';
import type { UiContext } from '@ridrs/ui-sdk';
import { useEffect, useState } from 'react';
import { useDeviceRequests } from './links.ts';
import { type DeviceRow, linkOf, type Tone } from './devices.ts';
import { type Messages, useText } from './i18n/index.ts';
import { KindIcon, LinkIcon, TrashIcon } from './theme.tsx';
import {
  BUTTON,
  ACTIONS,
  ICON_BUTTON,
  REMOVE,
  DetailsCard,
  LOW_BATTERY,
  type Fact,
} from './device-card.tsx';
import { DiscoveredDevices, useDiscoveredDevices } from './discover-devices.tsx';

/**
 * The battery of each part of a device made of several, while it is connected: the card's top
 * shows the weakest.
 */
function batteryFacts(row: DeviceRow, text: Messages): Fact[] {
  if (row.state !== 'connected') {
    return [];
  }
  return row.batteries.flatMap(({ part, level }) =>
    part === undefined
      ? []
      : [
          {
            icon: 'battery' as const,
            term: text.batteryOf[part],
            value: `${level} %`,
            ...(level <= LOW_BATTERY ? { tone: 'warn' as const } : {}),
          },
        ],
  );
}

/** States in which the device is held or tried: Remove ends that. */
const HELD = new Set(['connecting', 'connected', 'reconnecting']);

/**
 * How ridrs controls the trainer, in a word or two: facts only (ADR 0056). A trainer ridrs cannot
 * control says nothing about control.
 */
function controlFact(control: TrainerControlChangedPayload, text: Messages): Fact | undefined {
  if (control.control === 'unsupported') {
    return undefined;
  }
  const words = text.controlValues;
  const value =
    control.mode === 'erg'
      ? words.erg(String(control.targetPower ?? ''))
      : control.control === 'granted'
        ? control.mode === 'simulation'
          ? words.simulation
          : control.mode === 'zwift-simulation'
            ? words.zwiftSimulation
            : words.ready
        : words[control.control];
  const tone: Tone =
    control.control === 'granted' ? 'ok' : control.control === 'requested' ? 'busy' : 'warn';
  return { icon: 'status', term: text.control, value, tone };
}

/** The trainer's control state, as its device plugin published it last for the device. */
function useTrainerControl(
  ctx: UiContext,
  deviceId: string,
  kind: string,
): TrainerControlChangedPayload | undefined {
  const [control, setControl] = useState<TrainerControlChangedPayload>();
  useEffect(
    () =>
      kind === 'trainer'
        ? ctx.events.subscribe(trainerControlChangedEvent, ({ payload }) => setControl(payload))
        : undefined,
    [ctx, kind],
  );
  return control?.deviceId === deviceId ? control : undefined;
}

export function DeviceDetails({
  ctx,
  row,
  companion,
  onClose,
}: {
  readonly ctx: UiContext;
  readonly row: DeviceRow;
  /** Whether ridrs is connected to the companion: nothing connects with it before. */
  readonly companion: boolean;
  /** Remove closes the details at once, Connect once the device asked for is connected. */
  readonly onClose: () => void;
}) {
  const text = useText();
  const kind = row.deviceKind;
  const known = row.deviceId !== '';
  const route = row.route ?? 'local';
  const control = useTrainerControl(ctx, row.deviceId, kind);
  const controlled = control && row.state === 'connected' ? controlFact(control, text) : undefined;
  // The signal of the device itself, as the devices found show theirs.
  const signal = row.candidates.find((c) => c.deviceId === row.deviceId)?.rssi;
  const reconnect = row.state === 'disconnected' && (route === 'local' || companion);
  const devices = useDiscoveredDevices(row);
  const { links } = devices;
  // The device the rider asked to connect: the details show how it goes and close once it is.
  const [awaited, setAwaited] = useState<string>();
  useEffect(() => {
    if (awaited !== undefined && row.deviceId === awaited && row.state === 'connected') {
      onClose();
    }
  }, [awaited, row.deviceId, row.state, onClose]);
  const requests = useDeviceRequests(ctx);
  const connect = (deviceId: string) => {
    requests.connect(kind, deviceId);
    setAwaited(deviceId);
  };
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      {/* Without a current device there is no card: the devices found follow the heading. */}
      {known && (
        <DetailsCard
          icon={<KindIcon kind={row.kind} />}
          device={row.detail}
          found={{
            deviceId: row.deviceId,
            deviceName: row.deviceName,
            routes: [route],
            ...(signal === undefined ? {} : { rssi: signal }),
          }}
          // The level a device told before it was lost may be long gone: shown while connected.
          battery={row.state === 'connected' ? row.battery : undefined}
          status={row}
          facts={[...(controlled ? [controlled] : []), ...batteryFacts(row, text)]}
          tip={row.tip}
        >
          {(HELD.has(row.state) || reconnect || links.length > 0) && (
            <div style={ACTIONS}>
              {/* Own keys: Connect never turns into Remove under the focus while it connects. */}
              {HELD.has(row.state) ? (
                <button
                  key="remove"
                  type="button"
                  style={REMOVE}
                  onClick={() => {
                    requests.forget(kind);
                    onClose();
                  }}
                >
                  <TrashIcon />
                  {text.remove}
                </button>
              ) : (
                reconnect && (
                  <button
                    key="connect"
                    type="button"
                    style={BUTTON}
                    onClick={() => connect(row.deviceId)}
                  >
                    {text.connectHow(text.connectWith[route])}
                  </button>
                )
              )}
              {links.map((link) => {
                const via = linkOf(link);
                const name = text.switchTo(text.over[via]);
                return (
                  // The icon names itself: the label keeps the button's name short.
                  <button
                    key={link.deviceId}
                    type="button"
                    aria-label={name}
                    style={{ ...BUTTON, ...ICON_BUTTON }}
                    onClick={() => connect(link.deviceId)}
                  >
                    <LinkIcon route={via} label={text.links[via]} />
                    {name}
                  </button>
                );
              })}
            </div>
          )}
        </DetailsCard>
      )}
      <DiscoveredDevices row={row} devices={devices} connect={connect} />
    </div>
  );
}
