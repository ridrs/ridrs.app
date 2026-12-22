// SPDX-License-Identifier: AGPL-3.0-or-later

// Asserts that the native app bundle (apps/native/dist, from `vite build`) contains neither the
// official Garmin FIT SDK (a test-only devDependency that must never be distributed, ADR 0034)
// nor the Node providers of files, media, downloads and archives (Node-only, excluded at the build
// layer).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { nodeOnly } from '../packages/host-profiles/src/selection.ts';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'apps/native/dist');
const FORBIDDEN = [
  ...nodeOnly.map((id) => [id, new RegExp(id)]),
  ['@garmin/fitsdk', /@garmin\/fitsdk|Garmin International|FIT Protocol License/],
  ['storage-files-node implementation', /RIDRS_DATA_DIR|env-paths/],
  ['storage-media-node implementation', /RIDRS_MEDIA_DIR/],
  ['data-fetch-node implementation', /\.part\.json/],
  ['data-archive-node implementation', /FileRangeReader/],
  ['process-run-node implementation', /node:child_process/],
];

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

let bundle;
try {
  // Source maps quote the bundle's own sources, including the host profile selection.
  bundle = files(dist).filter((path) => /\.(js|html|css)$/.test(path));
} catch {
  console.error(`No native bundle in ${relative(root, dist)}: run "pnpm --filter @ridrs/native build"`);
  process.exit(2);
}

const findings = [];
for (const path of bundle) {
  const text = readFileSync(path, 'utf8');
  for (const [name, pattern] of FORBIDDEN) {
    if (pattern.test(text)) {
      findings.push(`${relative(root, path)} contains ${name}`);
    }
  }
}
if (findings.length > 0) {
  console.error(findings.join('\n'));
  process.exit(1);
}
console.log(`native bundle ok: ${bundle.length} files without @garmin/fitsdk or the Node-only providers`);
