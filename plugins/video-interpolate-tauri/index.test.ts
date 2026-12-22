// SPDX-License-Identifier: AGPL-3.0-or-later

import type { PluginContext, VideoInterpolator } from '@ridrs/contracts';
import { invoke } from '@tauri-apps/api/core';
import { expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), Channel: class {} }));

it('a reload cannot reuse a running interpolation id', async () => {
  vi.mocked(invoke).mockResolvedValue({ from: 0, to: 1 });
  const request = { video: 'videos/a.mp4', target: 'videos/b.mp4', from: 0, to: 1, factor: 2 };
  for (let page = 0; page < 2; page++) {
    vi.resetModules();
    const plugin = (await import('./index.ts')).default;
    const provide = vi.fn<(_: unknown, video: VideoInterpolator) => void>();
    await plugin.initialize?.({ capabilities: { provide } } as unknown as PluginContext);
    const video = provide.mock.calls[0]?.[1];
    if (!video) throw new Error('Missing video.interpolate provider');
    await expect(video.interpolate(request, () => {}, AbortSignal.abort())).rejects.toMatchObject({
      name: 'AbortError',
    });
    await video.interpolate(request, () => {}, new AbortController().signal);
  }
  const ids = vi.mocked(invoke).mock.calls.map(([, args]) => (args as { id: string }).id);
  expect(ids).toHaveLength(2);
  expect(new Set(ids).size).toBe(2);
});
