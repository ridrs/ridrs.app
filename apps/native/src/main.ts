// SPDX-License-Identifier: AGPL-3.0-or-later

import { createBundledPluginSource, createConsoleLogger } from '@ridrs/core';
import { nativeProfile } from '@ridrs/host-profiles';
import { getVersion } from '@tauri-apps/api/app';
import { suppressBrowserChrome } from './browser-chrome.ts';
import { bundledPlugins } from './bundled-plugins.ts';
import { startRidrsApp } from './compose.ts';
import { createInstalledPluginSource, readPluginChoices } from './installed-plugins.ts';
import {
  androidBackButton,
  createKeepAwake,
  createNativeFullscreen,
  ensureBluetoothPermission,
} from './platform.ts';
import { enableOverlayTitleBar, hasOverlayTitleBar, NATIVE_TITLE_BAR_HEIGHT } from './title-bar.ts';

/**
 * The rider's screenshot of a ride takes the native snapshot of the web view, which only the Mac
 * app has so far (ADR 0102): elsewhere neither the button nor its service is started. The Mac
 * desktop app is the one with the overlay title bar.
 */
const SCREENSHOTS = ['screenshot-tauri', 'ui-ride-screenshot'];

async function main(): Promise<void> {
  const logger = createConsoleLogger({ app: 'ridrs-native' });
  const root = document.getElementById('ridrs');
  if (!root) {
    throw new Error('Missing #ridrs root element');
  }
  // The WebView identifies the device independently of window width. iPadOS can report MacIntel.
  if (
    /Android|iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  ) {
    root.dataset.mobile = 'true';
  }
  suppressBrowserChrome(document.documentElement, { allowInspect: import.meta.env.DEV });
  enableOverlayTitleBar(document.documentElement);

  // Before any plugin scans: without the grant Android finds no trainer.
  const granted = await ensureBluetoothPermission().catch((error: unknown) => {
    logger.warn({ err: String(error) }, 'Bluetooth permission check failed');
    return false;
  });
  if (!granted) {
    logger.warn('Bluetooth permission not granted; no trainer can be found');
  }

  const appVersion = await getVersion().catch(() => '0.0.0');
  // The plugins the rider switched off and the ones installed (ADR 0106), for this start.
  const choices = await readPluginChoices();
  const app = await startRidrsApp({
    sources: [createBundledPluginSource(bundledPlugins), createInstalledPluginSource()],
    root,
    logger,
    disabledPlugins: [
      ...(hasOverlayTitleBar()
        ? nativeProfile.disabledPlugins
        : [...nativeProfile.disabledPlugins, ...SCREENSHOTS]),
      ...choices.disabled,
    ],
    platform: {
      ridrsVersion: __RIDRS_VERSION__,
      runtime: 'tauri',
      os: navigator.platform || navigator.userAgent,
      appVersion,
    },
    keepAwake: createKeepAwake(),
    backButton: androidBackButton,
    fullscreen: createNativeFullscreen(),
    titleBar: hasOverlayTitleBar() ? NATIVE_TITLE_BAR_HEIGHT : 0,
  });
  window.addEventListener('pagehide', () => {
    void app.close();
  });
}

main().catch((error: unknown) => {
  console.error('ridrs failed to start', error);
});
