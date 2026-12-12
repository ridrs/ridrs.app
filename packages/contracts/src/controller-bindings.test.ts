// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from 'vitest';
import {
  bindControllerButton,
  controllerBindingsSchema,
  DEFAULT_CONTROLLER_BINDINGS,
} from './controller-bindings.ts';

/** Bindings as they were kept before `nextStep` existed (ADR 0175). */
const KEPT_BEFORE = {
  up: 'up',
  down: 'down',
  left: 'left',
  right: 'right',
  confirm: 'a',
  back: 'b',
};

describe('controllerBindingsSchema', () => {
  it('takes the defaults, with Next step on Z', () => {
    expect(controllerBindingsSchema.parse(DEFAULT_CONTROLLER_BINDINGS)).toEqual(
      DEFAULT_CONTROLLER_BINDINGS,
    );
    expect(DEFAULT_CONTROLLER_BINDINGS.nextStep).toBe('z');
  });

  it('gives kept bindings without Next step its default button', () => {
    expect(controllerBindingsSchema.parse(KEPT_BEFORE)).toEqual({ ...KEPT_BEFORE, nextStep: 'z' });
  });

  it('gives Next step the first free button when Z is taken', () => {
    expect(controllerBindingsSchema.parse({ ...KEPT_BEFORE, back: 'z' })).toEqual({
      ...KEPT_BEFORE,
      back: 'z',
      nextStep: 'b',
    });
  });

  it('still refuses two commands on one button and unknown commands', () => {
    expect(
      controllerBindingsSchema.safeParse({ ...DEFAULT_CONTROLLER_BINDINGS, nextStep: 'a' }).success,
    ).toBe(false);
    expect(
      controllerBindingsSchema.safeParse({ ...DEFAULT_CONTROLLER_BINDINGS, jump: 'y' }).success,
    ).toBe(false);
  });

  it('swaps Next step like any command', () => {
    expect(bindControllerButton(DEFAULT_CONTROLLER_BINDINGS, 'nextStep', 'a')).toEqual({
      ...DEFAULT_CONTROLLER_BINDINGS,
      nextStep: 'a',
      confirm: 'z',
    });
  });
});
