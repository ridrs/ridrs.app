// SPDX-License-Identifier: AGPL-3.0-or-later

import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const workspace = (path: string) => `${repoRoot}${path}`;

/** The page the same-view tool renders in: the road view and the route world's video mapping. */
export default defineConfig({
  root: fileURLToPath(new URL('./page', import.meta.url)),
  clearScreen: false,
  logLevel: 'warn',
  resolve: {
    alias: {
      '@ridrs/contracts': workspace('packages/contracts/src/index.ts'),
      '@ridrs/ride': workspace('packages/ride/src/index.ts'),
      '@ridrs/road-view': workspace('packages/road-view/src/index.ts'),
      '@ridrs/video-playback': workspace('packages/video-playback/src/index.ts'),
    },
  },
  server: { fs: { allow: [repoRoot] } },
});
