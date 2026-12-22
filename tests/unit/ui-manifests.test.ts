// SPDX-License-Identifier: AGPL-3.0-or-later

import { globSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../..');
// Skip dependency trees before walking them. All three checks see the same files.
const files = ['plugins', 'tests/fixtures/plugins'].flatMap((dir) =>
  globSync(['**/*manifest.json', '**/*.ts', '**/*.tsx'], {
    cwd: join(ROOT, dir),
    exclude: ['**/node_modules/**'],
  }).map((path) => join(dir, path)),
);

/** Every plugin manifest of the repository: the real plugins and the test fixtures. */
function manifests(): Array<{
  path: string;
  manifest: { ui?: { events?: { publish?: string[] } } };
}> {
  return files
    .filter((path) => path.endsWith('manifest.json'))
    .map((path) => ({
      path,
      manifest: JSON.parse(readFileSync(join(ROOT, path), 'utf8')),
    }));
}

describe('UI manifests', () => {
  it('finds the UI plugins', () => {
    expect(manifests().filter(({ manifest }) => manifest.ui).length).toBeGreaterThan(5);
  });

  // Rendering never drives or writes the simulation: the GUI reaches the core only through user
  // input events. A repository rule, not core logic - the core knows no concrete event names.
  it('never publish a physics event', () => {
    const offenders = manifests().flatMap(({ path, manifest }) =>
      (manifest.ui?.events?.publish ?? [])
        .filter((event) => event.startsWith('physics.'))
        .map((event) => `${path}: ${event}`),
    );
    expect(offenders).toEqual([]);
  });
});

describe('UI plugin clients', () => {
  // The shell owns the one render clock; plugins reach it through ctx.frames.
  it('never create a frame clock', () => {
    const offenders = files
      .filter((path) => /\.tsx?$/.test(path))
      .filter((path) => readFileSync(join(ROOT, path), 'utf8').includes('new FrameClock'));
    expect(offenders).toEqual([]);
  });
});
