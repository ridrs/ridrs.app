// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, it } from 'vitest';
import { choiceDelay, preferred, type Sighting, twinOf } from './selection.ts';

const direct: Sighting = {
  route: 'local',
  deviceId: 'direct',
  peripheralId: 'd',
  name: 'Bike',
  rssi: -75,
  advertised: new Map(),
  serviceUuids: [],
  data: {},
  heardAt: 0,
};
const phone: Sighting = {
  ...direct,
  deviceId: 'phone',
  route: 'companion',
  peripheralId: 'p',
  rssi: -30,
};

it('prefers the last choice over the direct link and the direct link over RSSI', () => {
  const found = [phone, direct];
  expect(preferred(found, [], false)).toEqual([direct, phone]);
  expect(preferred(found, [phone], false)).toEqual([phone, direct]);
  expect(preferred(found, [phone], true)).toEqual([phone]);
  expect(choiceDelay(phone, [], true)).toBe(2000);
  expect(choiceDelay(phone, [], false)).toBe(0);
  expect(choiceDelay(direct, [phone], true)).toBe(5000);
  expect(choiceDelay(phone, [phone], true)).toBe(0);
});

it('pairs only an unambiguous sighting in each direction', () => {
  expect(twinOf([direct, phone], direct)).toBe(phone);
  expect(twinOf([direct, phone, { ...direct, deviceId: 'other' }], direct)).toBeUndefined();
});
