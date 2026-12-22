// SPDX-License-Identifier: AGPL-3.0-or-later

import { hostContracts } from './contracts.ts';

export { hostContracts };

/**
 * Plugins that are bundled but not started in the app: the console output is for headless use;
 * the gauge HUD (`ui-hud-gauges`) takes the place of the plain HUD and shows power, heart rate,
 * cadence, speed, distance and the gradient itself, so the plain HUD and those widgets would
 * only repeat it. It also shows the virtual gear in its cadence gauge and shifts with the keys, in
 * place of the gear widget, and takes the ERG target's keys; the target power is not shown (the
 * dispatching widget that shows the gear or the target is not started; the target power plugin
 * still gives the ERG button), nor is the power-to-heart-rate ratio.
 */
export const nativeProfile = {
  ...hostContracts,
  disabledPlugins: [
    'output-console',
    'ui-hud',
    'ui-widget-power',
    'ui-widget-heart-rate',
    'ui-widget-cadence',
    'ui-widget-virtual-speed',
    'ui-widget-virtual-distance',
    'ui-widget-gradient',
    'ui-widget-virtual-gear',
    'ui-widget-erg-dispatch',
    'ui-widget-power-heart-rate-ratio',
  ],
} as const;

/** The Node host uses the same contracts, including those with no local provider. */
export const headlessProfile = {
  ...hostContracts,
  disabledPlugins: [
    // The CLI talks to local hardware through Noble. Pairing and the devices page need
    // the native companion bridge and a visible UI.
    'ui-devices',
    'ui-bridge-pairing',
    'transport-ble-tauri',
    'bridge-connector-tauri',
    // The bridge transport needs a connector; this host has none (the companion bridge is native-only).
    'transport-ble-bridge',
    // App files live in the Node data directory, outside the Tauri sandbox.
    'storage-files-tauri',
    // The system's save dialog; the headless app has none.
    'files-save-tauri',
    // intervals.icu needs HTTP, the browser sign-in and the secret store: native-only providers.
    'planner-intervals-icu',
    // Strava needs the same (ADR 0116).
    'planner-strava',
    // Media, downloads and archives in Rust (crates/ridrs-media); headless has the Node providers.
    'storage-media-tauri',
    'data-fetch-tauri',
    'data-archive-tauri',
    // Programs of the device through the app's Rust commands (ADR 0106); headless has the Node provider.
    'process-run-tauri',
    // In-between frames by the app's own program on a Mac (ADR 0110); headless computes none.
    'video-interpolate-tauri',
    // The route video's native layer on the Mac (ADR 0144); the headless app shows no video.
    'world-video-view-tauri',
    // The road window beside the video (ADR 0162); the headless app has no window.
    'world-road-window-tauri',
    // Godot's scenes under the web view (ADR 0166): the headless app has no window.
    'world-godot-tauri',
    // The system's open dialog for own video packages; the headless app has none.
    'data-pick-tauri',
    // Files dragged onto the window (ADR 0093); the headless app has no window.
    'data-drop-tauri',
    // The rider's screenshot of a ride, a snapshot of the WebView (ADR 0102); the headless app has none.
    'screenshot-tauri',
    // Pictures made smaller on a canvas of the WebView (ADR 0094); the headless app has none.
    'data-picture-webview',
    // These adapters require WebView IPC, native sign-in or the device's secret store.
    // Optional HTTP clients can still start and use their local data.
    'net-http-tauri',
    'net-websocket-tauri',
    'auth-sign-in-tauri',
    'storage-secrets-tauri',
  ],
} as const;
