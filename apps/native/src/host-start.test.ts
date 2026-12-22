// SPDX-License-Identifier: AGPL-3.0-or-later

import { createBundledPluginSource, createSilentLogger, PluginHost } from '@ridrs/core';
import { nativeProfile } from '@ridrs/host-profiles';
import { clearMocks, mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import { expect, it, vi } from 'vitest';
import { expectedNative } from '../../../tests/support/expected-profiles.ts';
import { bundledPlugins } from './bundled-plugins.ts';

it('starts the native bundle with real plugin entries and simulated device IPC', async () => {
  vi.stubGlobal('localStorage', undefined);
  vi.stubGlobal('window', Object.assign(new EventTarget(), { crypto: globalThis.crypto }));
  mockWindows('main');
  mockIPC(
    (command) => {
      if (command === 'media_root') return '/media';
      if (command === 'process_run') return 1;
      if (command.startsWith('plugin:http|')) throw new Error('offline');
      if (command === 'plugin:fs|exists') return false;
      return null;
    },
    { shouldMockEvents: true },
  );
  const host = new PluginHost({
    ...nativeProfile,
    sources: [createBundledPluginSource(bundledPlugins)],
    logger: createSilentLogger(),
  });
  try {
    await host.start();
    const started = host
      .getKnownPlugins()
      .map((p) => p.id)
      .filter((id) => host.getPluginState(id) === 'started');
    expect(started.sort(), JSON.stringify(host.getDiagnostics())).toEqual(
      [...expectedNative].sort(),
    );
  } finally {
    await host.dispose();
    clearMocks();
    vi.unstubAllGlobals();
  }
}, 15000);
