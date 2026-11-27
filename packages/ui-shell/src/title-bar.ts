// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Unsubscribe } from '@ridrs/ui-sdk';
import type { FullscreenPort } from './fullscreen-cursor.ts';

/** The custom property on the shell's root that says how high the window's title bar is. */
export const TITLE_BAR_PROPERTY = '--ridrs-title-bar';

export interface TitleBarOptions {
  /** How high the window's title bar over the page is in a window; 0 where it draws its own. */
  readonly height: number;
  /** The host window's fullscreen, where the DOM does not know it (Tauri on macOS). */
  readonly port?: FullscreenPort;
}

/**
 * Tells the screens how high the window's title bar over the page is, as `--ridrs-title-bar` on
 * `root`: its height in a window, 0 px in fullscreen, where the window has none.
 */
export function windowTitleBar(root: HTMLElement, options: TitleBarOptions): Unsubscribe {
  const document = root.ownerDocument;
  const { height, port } = options;
  let domFullscreen = Boolean(document.fullscreenElement);
  let hostFullscreen = false;
  let disposed = false;

  const sync = () => {
    const fullscreen = domFullscreen || hostFullscreen;
    root.style.setProperty(TITLE_BAR_PROPERTY, `${fullscreen ? 0 : height}px`);
  };

  const onDomFullscreenChange = () => {
    domFullscreen = Boolean(document.fullscreenElement);
    sync();
  };

  const onHostFullscreen = (fullscreen: boolean) => {
    if (!disposed) {
      hostFullscreen = fullscreen;
      sync();
    }
  };

  sync();
  document.addEventListener('fullscreenchange', onDomFullscreenChange);
  // A window without a title bar over the page has nothing to follow.
  const stopHost = height > 0 ? port?.onChange?.(onHostFullscreen) : undefined;
  if (height > 0 && port) {
    void Promise.resolve(port.isFullscreen())
      .then(onHostFullscreen)
      .catch(() => undefined);
  }

  return () => {
    disposed = true;
    stopHost?.();
    document.removeEventListener('fullscreenchange', onDomFullscreenChange);
    root.style.removeProperty(TITLE_BAR_PROPERTY);
  };
}
