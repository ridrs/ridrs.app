// SPDX-License-Identifier: AGPL-3.0-or-later
// Bundles the workout exporters of @ridrs/workout (ZWO, FIT) into one browser module (ADR 0119), so the
// website downloads the same files as the app and has no exporter of its own; and its templates (ADR 0174).
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const ENTRY = "export { exportZwo, exportFit } from './packages/workout/src/codecs/export/index.ts';\n";

/** Writes the bundle to `outfile`, or returns its code when `outfile` is missing (tests). */
export async function bundleExporters(outfile) {
  return bundle(ENTRY, 'exporters.ts', repo, outfile);
}

/**
 * The templates of the app (ADR 0174): `site/lib/template.js` with the package's TypeScript and the
 * library's template files in one browser module, written over the copy of the sources in `outfile`.
 */
export async function bundleTemplates(outfile) {
  const site = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'site', 'lib');
  return bundle("export * from './template.js';\n", 'template-entry.js', site, outfile);
}

async function bundle(contents, sourcefile, resolveDir, outfile) {
  const result = await build({
    stdin: { contents, resolveDir, sourcefile, loader: sourcefile.endsWith('.ts') ? 'ts' : 'js' },
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    legalComments: 'none',
    banner: { js: '// SPDX-License-Identifier: AGPL-3.0-or-later\n// Built from packages/workout and packages/fit (ADR 0119, ADR 0174); do not edit.' },
    ...(outfile ? { outfile } : { write: false }),
    logLevel: 'warning',
  });
  return outfile ? outfile : result.outputFiles[0].text;
}
