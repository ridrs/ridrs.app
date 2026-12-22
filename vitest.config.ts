// SPDX-License-Identifier: AGPL-3.0-or-later

import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import { nativeCatalogue } from './apps/native/native-catalogue.ts';

export default defineConfig({
  plugins: [nativeCatalogue()],
  resolve: {
    alias: {
      '@ridrs/ble-bridge': resolve(import.meta.dirname, 'packages/ble-bridge/src/index.ts'),
      '@ridrs/ble-peripheral': resolve(import.meta.dirname, 'packages/ble-peripheral/src/index.ts'),
      '@ridrs/ble-simulator': resolve(import.meta.dirname, 'packages/ble-simulator/src/index.ts'),
      '@ridrs/ble-tauri': resolve(import.meta.dirname, 'packages/ble-tauri/src/index.ts'),
      '@ridrs/contracts': resolve(import.meta.dirname, 'packages/contracts/src/index.ts'),
      '@ridrs/core/node': resolve(import.meta.dirname, 'packages/core/src/node/index.ts'),
      '@ridrs/core': resolve(import.meta.dirname, 'packages/core/src/index.ts'),
      '@ridrs/host-profiles': resolve(import.meta.dirname, 'packages/host-profiles/src/index.ts'),
      '@ridrs/fit': resolve(import.meta.dirname, 'packages/fit/src/index.ts'),
      '@ridrs/workout': resolve(import.meta.dirname, 'packages/workout/src/index.ts'),
      '@ridrs/metric-source': resolve(import.meta.dirname, 'packages/metric-source/src/index.ts'),
      '@ridrs/presentation': resolve(import.meta.dirname, 'packages/presentation/src/index.ts'),
      '@ridrs/road-view': resolve(import.meta.dirname, 'packages/road-view/src/index.ts'),
      '@ridrs/same-view': resolve(import.meta.dirname, 'packages/same-view/src/index.ts'),
      '@ridrs/video-playback': resolve(import.meta.dirname, 'packages/video-playback/src/index.ts'),
      '@ridrs/recording': resolve(import.meta.dirname, 'packages/recording/src/index.ts'),
      '@ridrs/remote-provider': resolve(
        import.meta.dirname,
        'packages/remote-provider/src/index.ts',
      ),
      '@ridrs/replay': resolve(import.meta.dirname, 'packages/replay/src/index.ts'),
      '@ridrs/ride': resolve(import.meta.dirname, 'packages/ride/src/index.ts'),
      '@ridrs/temporal': resolve(import.meta.dirname, 'packages/temporal/src/index.ts'),
      '@ridrs/ui-sdk/react': resolve(import.meta.dirname, 'packages/ui-sdk/src/react.ts'),
      '@ridrs/ui-sdk': resolve(import.meta.dirname, 'packages/ui-sdk/src/index.ts'),
      '@ridrs/ui-selection/turns': resolve(
        import.meta.dirname,
        'packages/ui-selection/src/turns/index.ts',
      ),
      '@ridrs/ui-selection': resolve(import.meta.dirname, 'packages/ui-selection/src/index.ts'),
      '@ridrs/ui-shell': resolve(import.meta.dirname, 'packages/ui-shell/src/index.ts'),
    },
  },
  test: {
    include: [
      'apps/**/*.test.ts',
      'packages/**/*.test.ts',
      'plugins/**/*.test.ts',
      'tests/**/*.test.ts',
    ],
    exclude: ['**/node_modules/**', '**/src-tauri/**', 'apps/video2gpx/**'],
    environment: 'node',
  },
});
