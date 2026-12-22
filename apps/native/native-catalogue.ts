// SPDX-License-Identifier: AGPL-3.0-or-later

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nodeOnly } from '../../packages/host-profiles/src/selection.ts';

const plugins = fileURLToPath(new URL('../../plugins/', import.meta.url));
const specifier = 'virtual:ridrs-native-catalogue';
const catalogue = `\0${specifier}`;
const excluded = new Set<string>(nodeOnly);

/** Keep lazy chunks and raw JSON keyed by the same paths in Vite and Vitest. */
export function nativeCatalogue() {
  return {
    name: 'ridrs-native-catalogue',
    resolveId(id: string) {
      if (id === specifier || id === catalogue) return catalogue;
    },
    load(this: { addWatchFile(path: string): void }, id: string) {
      if (id !== catalogue) return;
      const manifests: Record<string, string> = {};
      const modules: string[] = [];
      for (const folder of readdirSync(plugins).sort()) {
        const path = join(plugins, folder, 'manifest.json');
        if (!existsSync(path)) continue;
        this.addWatchFile(path);
        const raw = readFileSync(path, 'utf8');
        const manifest = JSON.parse(raw);
        if (excluded.has(manifest.id)) continue;
        const base = `../../../plugins/${folder}/`;
        manifests[`${base}manifest.json`] = raw;
        for (const entry of [manifest.entry, manifest.ui?.client]) {
          if (entry === undefined) continue;
          if (
            typeof entry !== 'string' ||
            !/^[\w.-]+(?:\/[\w.-]+)*$/.test(entry) ||
            entry.split('/').includes('..')
          ) {
            throw new Error(`Invalid module path in ${path}`);
          }
          const key = JSON.stringify(base + entry);
          const source = JSON.stringify(join(plugins, folder, entry));
          modules.push(`${key}: () => import(${source})`);
        }
      }
      return [
        `export const manifests = ${JSON.stringify(manifests)}`,
        `export const modules = {${modules.join(',')}}`,
      ].join(';\n');
    },
  };
}
