// SPDX-License-Identifier: AGPL-3.0-or-later

import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createNodeAppFiles } from './index.ts';

describe('storage-files-node', () => {
  const roots: string[] = [];
  afterEach(async () => {
    for (const root of roots.splice(0)) {
      await rm(root, { recursive: true, force: true });
    }
  });

  async function files(root?: string) {
    const dir = root ?? (await mkdtemp(join(tmpdir(), 'ridrs-files-')));
    roots.push(dir);
    return createNodeAppFiles(dir);
  }

  it('lists the files that are still there when one is removed while it lists', async () => {
    // A link to nothing is listed, but has no metadata: a file removed after it was listed.
    const root = await mkdtemp(join(tmpdir(), 'ridrs-files-'));
    const appFiles = await files(root);
    await appFiles.write('recordings/a.jpg', Uint8Array.of(1));
    await mkdir(join(root, 'recordings'), { recursive: true });
    await symlink(join(root, 'recordings', 'gone'), join(root, 'recordings', 'b.ridrs.jsonl'));
    expect(await appFiles.list('recordings')).toEqual([{ path: 'recordings/a.jpg', bytes: 1 }]);
  });

  it('appends, writes, lists, reads and removes below the root', async () => {
    const appFiles = await files();
    expect(await appFiles.list('recordings')).toEqual([]);
    await appFiles.append('recordings/a.ridrs.jsonl', 'one\n');
    await appFiles.append('recordings/a.ridrs.jsonl', 'two\n');
    await appFiles.write('recordings/a.ridrs', Uint8Array.of(1, 2, 3));
    expect(await appFiles.list('recordings')).toEqual([
      { path: 'recordings/a.ridrs', bytes: 3 },
      { path: 'recordings/a.ridrs.jsonl', bytes: 8 },
    ]);
    expect(new TextDecoder().decode(await appFiles.read('recordings/a.ridrs.jsonl'))).toBe(
      'one\ntwo\n',
    );
    await appFiles.remove('recordings/a.ridrs.jsonl');
    expect((await appFiles.list('recordings')).map((e) => e.path)).toEqual(['recordings/a.ridrs']);
  });

  it.each(['../escape', '/etc/passwd', 'recordings//a', 'recordings/./a', 'C:/x', 'a\\b', ''])(
    'rejects the path "%s"',
    async (path) => {
      await expect((await files()).write(path, Uint8Array.of(1))).rejects.toMatchObject({
        code: 'invalid-path',
      });
    },
  );
});
