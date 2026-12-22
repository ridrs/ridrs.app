// SPDX-License-Identifier: AGPL-3.0-or-later

import type { BleCentral, BleConnection, PluginContext } from '@ridrs/contracts';
import { expect, it, vi } from 'vitest';
import { createConnection } from './connection.ts';
import type { Sighting } from './selection.ts';

const bike: Sighting = {
  route: 'local',
  peripheralId: 'bike',
  deviceId: 'bike',
  name: 'Bike',
  rssi: -40,
  serviceUuids: ['1826'],
  heardAt: 0,
  advertised: new Map(),
  data: {},
};
const characteristic = { serviceUuid: '1826', characteristicUuid: '2ad2' };
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Keep callbacks that a platform has already queued before unsubscribe. Reuse the
 * platform handle on reconnect to check that the subscription itself owns the input. */
function platform() {
  const inputs = vi.fn();
  const battery = vi.fn();
  const states = vi.fn();
  const notifications: ((value: Uint8Array) => void)[] = [];
  const losses: (() => void)[] = [];
  const handle: BleConnection = {
    peripheralId: bike.peripheralId,
    subscribe: async (target, receive) => {
      if (target === characteristic) notifications.push(receive);
      return () => {};
    },
    onDisconnected: (lost) => {
      losses.push(lost);
      return () => {};
    },
    disconnect: vi.fn(async () => {}),
    write: vi.fn(async () => {}),
    read: vi.fn(async () => Uint8Array.of(87)),
  };
  const central: BleCentral = { async *scan() {}, connect: async () => handle };
  const ctx = {
    signal: new AbortController().signal,
    clock: { now: () => 123 },
    inputs: { accept: inputs },
    events: { publish: vi.fn() },
    logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
  } as unknown as PluginContext;
  const link = createConnection(
    {
      ctx,
      kind: 'trainer',
      label: 'trainer',
      centrals: [central],
      characteristic,
      onNotification: vi.fn(),
    },
    { state: vi.fn(), found: vi.fn(), battery, scans: vi.fn() },
    new Map([['local', central]]),
    states,
    vi.fn(),
    vi.fn(),
  );
  return { link, handle, inputs, battery, states, notifications, losses };
}

it('accepts only the current subscription even when a handle is reused', async () => {
  const { link, notifications, losses, inputs, states } = platform();
  link.connect(bike, 'first');
  await flush();
  await link.release();
  link.connect(bike, 'rider');
  await flush();
  expect(notifications).toHaveLength(2);
  losses[0]?.();
  notifications[0]?.(Uint8Array.of(1));
  notifications[1]?.(Uint8Array.of(2));
  expect(inputs).toHaveBeenCalledTimes(1);
  expect(inputs.mock.calls[0]?.[1]).toMatchObject({ data: '02', receivedAt: 123 });
  expect(states.mock.calls.map((c) => c[0])).toEqual([
    'connecting',
    'connected',
    'connecting',
    'connected',
  ]);
  await link.release();
});

it('stops setup when a pending battery read comes back after release', async () => {
  const { link, handle, battery, states } = platform();
  let deliver = (_value: Uint8Array) => {};
  vi.mocked(handle.read).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        deliver = resolve;
      }),
  );
  link.connect(bike, 'first');
  await flush();
  expect(handle.read).toHaveBeenCalledTimes(1);
  await link.release();
  deliver(Uint8Array.of(99));
  await flush();
  expect(battery).not.toHaveBeenCalled();
  expect(states.mock.calls.map((c) => c[0])).toEqual(['connecting']);
  expect(handle.disconnect).toHaveBeenCalledTimes(1);
});

it('a late write rejection from a former connection cannot enter the ride', async () => {
  const { link, handle, inputs } = platform();
  let fail = () => {};
  vi.mocked(handle.write).mockImplementationOnce(
    () =>
      new Promise((_, reject) => {
        fail = () => reject(new Error('old'));
      }),
  );
  link.connect(bike, 'first');
  await flush();
  link.write({ deviceId: bike.deviceId, deviceName: bike.name }, characteristic, Uint8Array.of(1));
  expect(handle.write).toHaveBeenCalledTimes(1);
  await link.release();
  link.connect(bike, 'rider');
  await flush();
  fail();
  await flush();
  expect(inputs).not.toHaveBeenCalled();
  await link.release();
});

it('a retired setup cannot disconnect a handle reused by its successor', async () => {
  const { link, handle, states } = platform();
  let deliver = (_value: Uint8Array) => {};
  vi.mocked(handle.read).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        deliver = resolve;
      }),
  );
  link.connect(bike, 'first');
  await flush();
  await link.release();
  link.connect(bike, 'rider');
  await flush();
  expect(states).toHaveBeenLastCalledWith('connected', undefined);
  deliver(Uint8Array.of(99));
  await flush();
  expect(handle.disconnect).not.toHaveBeenCalled();
  await link.release();
  expect(handle.disconnect).toHaveBeenCalledTimes(1);
});
