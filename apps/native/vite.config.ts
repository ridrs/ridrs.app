// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { debugBridge } from './debug-bridge/plugin.ts';
import { nativeCatalogue } from './native-catalogue.ts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const host = process.env.TAURI_DEV_HOST;
const workspace = (path: string) => `${repoRoot}${path}`;
const ridrsVersion = (
  JSON.parse(readFileSync(workspace('package.json'), 'utf8')) as { version: string }
).version;

export default defineConfig({
  clearScreen: false,
  // The debug bridge is only in the dev server, and not when it is open to the network.
  plugins: [nativeCatalogue(), react(), debugBridge({ repoRoot, enabled: !host })],
  resolve: {
    alias: {
      '@ridrs/ble-bridge': workspace('packages/ble-bridge/src/index.ts'),
      '@ridrs/ble-tauri': workspace('packages/ble-tauri/src/index.ts'),
      '@ridrs/contracts': workspace('packages/contracts/src/index.ts'),
      '@ridrs/core': workspace('packages/core/src/index.ts'),
      '@ridrs/host-profiles': workspace('packages/host-profiles/src/index.ts'),
      '@ridrs/fit': workspace('packages/fit/src/index.ts'),
      '@ridrs/workout': workspace('packages/workout/src/index.ts'),
      '@ridrs/ride': workspace('packages/ride/src/index.ts'),
      '@ridrs/presentation': workspace('packages/presentation/src/index.ts'),
      '@ridrs/road-view': workspace('packages/road-view/src/index.ts'),
      '@ridrs/video-playback': workspace('packages/video-playback/src/index.ts'),
      '@ridrs/recording': workspace('packages/recording/src/index.ts'),
      '@ridrs/remote-provider': workspace('packages/remote-provider/src/index.ts'),
      '@ridrs/ui-bridge': workspace('packages/ui-bridge/src/index.ts'),
      '@ridrs/ui-preview': workspace('packages/ui-preview/src/index.ts'),
      // Before the package itself: an alias also matches the package's subpaths.
      '@ridrs/ui-sdk/react': workspace('packages/ui-sdk/src/react.ts'),
      '@ridrs/ui-sdk': workspace('packages/ui-sdk/src/index.ts'),
      '@ridrs/ui-selection/turns': workspace('packages/ui-selection/src/turns/index.ts'),
      '@ridrs/ui-selection': workspace('packages/ui-selection/src/index.ts'),
      '@ridrs/ui-shell': workspace('packages/ui-shell/src/index.ts'),
    },
    // One React for the shell's plugins, wherever their package resolves it from.
    dedupe: ['react', 'react-dom'],
  },
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: 'ws', host, port: 1421 } : undefined,
    fs: { allow: [repoRoot] },
    watch: { ignored: ['**/src-tauri/**'] },
  },
  envPrefix: ['VITE_', 'TAURI_ENV_*'],
  define: { __RIDRS_VERSION__: JSON.stringify(ridrsVersion) },
  build: {
    target: 'es2022',
    sourcemap: true,
    // The road window's page (ADR 0162) beside the app's.
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('index.html', import.meta.url)),
        road: fileURLToPath(new URL('road.html', import.meta.url)),
      },
    },
  },
});
