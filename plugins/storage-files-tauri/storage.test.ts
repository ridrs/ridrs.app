// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from 'vitest';

const fs = vi.hoisted(() => ({
  names: [] as string[],
  present: new Set<string>(),
}));

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/plugin-fs', () => ({
  BaseDirectory: { AppData: 14 },
  exists: vi.fn(async (path: string) => path === 'recordings' || fs.present.has(path)),
  readDir: vi.fn(async () => fs.names.map((name) => ({ name, isFile: true }))),
  stat: vi.fn(async (path: string) => {
    if (!fs.present.has(path))
      throw 'failed to get metadata of path: No such file or directory (os error 2)';
    return { size: 7 };
  }),
  mkdir: vi.fn(),
  readFile: vi.fn(),
  remove: vi.fn(),
  writeFile: vi.fn(),
  writeTextFile: vi.fn(),
}));

const { tauriAppFiles } = await import('./index.ts');

describe('storage-files-tauri', () => {
  beforeEach(() => {
    fs.names = ['ride-x-screenshot_00.jpg', 'ride-x.ridrs.jsonl'];
    fs.present = new Set(['recordings/ride-x-screenshot_00.jpg', 'recordings/ride-x.ridrs.jsonl']);
  });

  it('lists the files that are still there when one is removed while it lists', async () => {
    // Sealing a recording removes its open file between reading the directory and its metadata.
    fs.present.delete('recordings/ride-x.ridrs.jsonl');
    expect(await tauriAppFiles.list('recordings')).toEqual([
      { path: 'recordings/ride-x-screenshot_00.jpg', bytes: 7 },
    ]);
  });

  it('fails when the metadata of a file that is there cannot be read', async () => {
    const { stat } = await import('@tauri-apps/plugin-fs');
    vi.mocked(stat).mockRejectedValueOnce('permission denied');
    await expect(tauriAppFiles.list('recordings')).rejects.toBe('permission denied');
  });
});
