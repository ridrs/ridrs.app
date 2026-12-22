// SPDX-License-Identifier: AGPL-3.0-or-later

import { invoke } from '@tauri-apps/api/core';
import { expect, it, vi } from 'vitest';
import { createTauriMediaFiles } from './media.ts';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), Channel: class {} }));

it('keeps a fully local sample playable without reporting a finite network measurement', async () => {
  const media = createTauriMediaFiles('/media');
  const stream = await media.stream(
    'videos/a.mp4',
    { url: 'https://example.invalid/a', size: 8000 },
    () => {},
  );
  vi.mocked(invoke).mockResolvedValueOnce(0).mockResolvedValueOnce(1500);
  const local = await stream.probe?.(4000);
  expect(local).toBe(Number.POSITIVE_INFINITY);
  expect(await stream.probe?.(8000)).toBe(1500);
});

it('reserves different save ids for separate providers and skips aborted saves', async () => {
  vi.mocked(invoke).mockClear();
  const save = (signal: AbortSignal) =>
    createTauriMediaFiles('/media').saveStream?.('videos/a.mp4', () => {}, signal);
  await expect(save(AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
  expect(invoke).not.toHaveBeenCalled();
  await save(new AbortController().signal);
  await save(new AbortController().signal);
  const ids = vi.mocked(invoke).mock.calls.map(([, args]) => (args as { job: string }).job);
  expect(ids).toHaveLength(2);
  expect(new Set(ids).size).toBe(2);
});
