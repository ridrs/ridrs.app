// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { isSkipStepKey, type SkipKeyPress } from './skip-key.ts';

const press = (overrides: Partial<SkipKeyPress>): SkipKeyPress => ({
  key: 's',
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  defaultPrevented: false,
  target: null,
  ...overrides,
});

describe('isSkipStepKey', () => {
  it('takes s and S', () => {
    expect(isSkipStepKey(press({}))).toBe(true);
    expect(isSkipStepKey(press({ key: 'S' }))).toBe(true);
  });

  it('leaves other keys, modifiers and handled keys alone', () => {
    expect(isSkipStepKey(press({ key: 'r' }))).toBe(false);
    expect(isSkipStepKey(press({ metaKey: true }))).toBe(false);
    expect(isSkipStepKey(press({ ctrlKey: true }))).toBe(false);
    expect(isSkipStepKey(press({ altKey: true }))).toBe(false);
    expect(isSkipStepKey(press({ defaultPrevented: true }))).toBe(false);
  });

  it('leaves an s typed into a text field alone', () => {
    const field = { tagName: 'INPUT', type: 'text' } as unknown as EventTarget;
    const area = { tagName: 'TEXTAREA' } as unknown as EventTarget;
    const editable = { tagName: 'DIV', isContentEditable: true } as unknown as EventTarget;
    const button = { tagName: 'INPUT', type: 'button' } as unknown as EventTarget;
    expect(isSkipStepKey(press({ target: field }))).toBe(false);
    expect(isSkipStepKey(press({ target: area }))).toBe(false);
    expect(isSkipStepKey(press({ target: editable }))).toBe(false);
    expect(isSkipStepKey(press({ target: button }))).toBe(true);
  });
});
