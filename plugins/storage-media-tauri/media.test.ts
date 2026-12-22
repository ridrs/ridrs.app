// SPDX-License-Identifier: AGPL-3.0-or-later

import { invoke } from '@tauri-apps/api/core';
import { expect, it, vi } from 'vitest';
import { createTauriMediaFiles } from './media.ts';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), Channel: class {} }));

it('keeps a fully local sample playable without reporting a finite network measurement', async () => {
  const media = createTauriMediaFiles('/media');
  const stream = await media.stream('videos/a.mp4', { url: 'https://example.invalid/a', size: 8000 }, () => {});
  vi.mocked(invoke).mockResolvedValueOnce(0).mockResolvedValueOnce(1500);
  const local = await stream.probe?.(4000);
  expect(local).toBe(Number.POSITIVE_INFINITY);
  expect(await stream.probe?.(8000)).toBe(1500);
});
