// SPDX-License-Identifier: AGPL-3.0-or-later

import { videoViewFlushService } from '@ridrs/contracts';
import { createBundledPluginSource, createSilentLogger, PluginHost } from '@ridrs/core';
import { nativeProfile } from '@ridrs/host-profiles';
import { clearMocks, mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import { expect, it, vi } from 'vitest';
import { expectedNative } from '../../../tests/support/expected-profiles.ts';
import { bundledPlugins } from './bundled-plugins.ts';

it('starts and restarts the native bundle with real plugin entries and simulated device IPC', async () => {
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
  const expectProfile = () => {
    const started = host
      .getKnownPlugins()
      .filter((plugin) => host.getPluginState(plugin.id) === 'started')
      .map((plugin) => plugin.id);
    expect(started.sort(), JSON.stringify(host.getDiagnostics())).toEqual(
      [...expectedNative].sort(),
    );
  };
  try {
    await host.start();
    expectProfile();
    await host.stop();
    await host.start();
    expectProfile();
    await expect(host.callService(videoViewFlushService.id, {})).resolves.toEqual({});
    expect(host.getDiagnostics().filter((d) => d.code === 'lifecycle-failure')).toEqual([]);
  } finally {
    await host.dispose();
    clearMocks();
    vi.unstubAllGlobals();
  }
}, 15000);
