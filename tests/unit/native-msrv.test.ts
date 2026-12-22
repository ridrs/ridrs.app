// SPDX-License-Identifier: AGPL-3.0-or-later

import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

function minimum(directory: string) {
  const manifest = readFileSync(`${directory}/Cargo.toml`, 'utf8');
  return /^rust-version = "([^"]+)"$/m.exec(manifest)?.[1];
}

it('declares the tested Mac compiler floor on every shell and shared crate', () => {
  const crates = readdirSync('crates').filter((name) => name.startsWith('ridrs-'));
  for (const directory of [
    'apps/native/src-tauri',
    'apps/companion/src-tauri',
    ...crates.map((name) => `crates/${name}`),
  ]) {
    expect(minimum(directory), directory).toBe('1.90');
  }
});
