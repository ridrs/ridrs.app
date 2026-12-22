// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { isMapKey } from './map-key.ts';

const press = (
  key: string,
  overrides: Partial<Parameters<typeof isMapKey>[0]> = {},
): Parameters<typeof isMapKey>[0] => ({
  key,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  defaultPrevented: false,
  target: null,
  ...overrides,
});

describe('isMapKey', () => {
  it('accepts m and M without modifiers outside text entry', () => {
    expect(isMapKey(press('m'))).toBe(true);
    expect(isMapKey(press('M'))).toBe(true);
    expect(isMapKey(press('m', { target: { tagName: 'BUTTON' } }))).toBe(true);
    expect(isMapKey(press('m', { target: { tagName: 'INPUT', type: 'button' } }))).toBe(true);
  });

  it('ignores other keys, modifiers, prevented events and text fields', () => {
    expect(isMapKey(press('g'))).toBe(false);
    expect(isMapKey(press('m', { metaKey: true }))).toBe(false);
    expect(isMapKey(press('m', { ctrlKey: true }))).toBe(false);
    expect(isMapKey(press('m', { altKey: true }))).toBe(false);
    expect(isMapKey(press('m', { defaultPrevented: true }))).toBe(false);
    expect(isMapKey(press('m', { target: { tagName: 'INPUT', type: 'text' } }))).toBe(false);
    expect(isMapKey(press('m', { target: { tagName: 'TEXTAREA' } }))).toBe(false);
    expect(isMapKey(press('m', { target: { tagName: 'DIV', isContentEditable: true } }))).toBe(
      false,
    );
  });
});
