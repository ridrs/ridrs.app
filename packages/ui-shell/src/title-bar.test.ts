// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import type { FullscreenPort } from './fullscreen-cursor.ts';
import { TITLE_BAR_PROPERTY, windowTitleBar } from './title-bar.ts';

function hostWindow(initial: boolean) {
  let listener: ((fullscreen: boolean) => void) | undefined;
  const port: FullscreenPort = {
    isFullscreen: () => Promise.resolve(initial),
    onChange(next) {
      listener = next;
      return () => {
        listener = undefined;
      };
    },
  };
  return {
    port,
    set: (fullscreen: boolean) => listener?.(fullscreen),
    listening: () => listener !== undefined,
  };
}

const height = (root: HTMLElement) => root.style.getPropertyValue(TITLE_BAR_PROPERTY);

describe('windowTitleBar', () => {
  it("follows the host window's fullscreen, which the DOM does not know", async () => {
    const root = document.createElement('div');
    const host = hostWindow(true);
    windowTitleBar(root, { height: 40, port: host.port });
    await Promise.resolve();
    expect(height(root)).toBe('0px');
    host.set(false);
    expect(height(root)).toBe('40px');
    host.set(true);
    expect(height(root)).toBe('0px');
  });

  it('says 0 px and does not listen where the window draws its own title bar', () => {
    const root = document.createElement('div');
    const host = hostWindow(false);
    windowTitleBar(root, { height: 0, port: host.port });
    expect(height(root)).toBe('0px');
    expect(host.listening()).toBe(false);
  });

  it('stops listening and clears the property once stopped', () => {
    const root = document.createElement('div');
    const host = hostWindow(false);
    const stop = windowTitleBar(root, { height: 40, port: host.port });
    stop();
    expect(host.listening()).toBe(false);
    expect(height(root)).toBe('');
  });
});
