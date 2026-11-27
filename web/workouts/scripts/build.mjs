// SPDX-License-Identifier: AGPL-3.0-or-later
// Build: tabata-sync metadata → dist/workouts/ (site + catalog.json + v/<youtubeId>.json).
// Only YouTube ids, titles and timings are published, never audio or local file paths.
import { readFile, writeFile, mkdir, rm, cp, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toCatalogEntry, toVideoTimeline, validTrack } from './lib/convert.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const BASE = 'workouts';
const out = join(root, 'dist', BASE);

const exists = (p) => stat(p).then(() => true, () => false);

/** The metadata: WORKOUTS_TABATA_METADATA, else the first `music/Tabata Songs/YouTube/tabata-metadata.json` walking up. */
async function findMetadata() {
  if (process.env.WORKOUTS_TABATA_METADATA) return process.env.WORKOUTS_TABATA_METADATA;
  for (let d = root; d !== dirname(d); d = dirname(d)) {
    const p = join(d, 'music', 'Tabata Songs', 'YouTube', 'tabata-metadata.json');
    if (await exists(p)) return p;
  }
  throw new Error('tabata-metadata.json not found; set WORKOUTS_TABATA_METADATA');
}

const metaPath = await findMetadata();
const meta = JSON.parse(await readFile(metaPath, 'utf8'));
if (meta.schemaVersion?.split('.')[0] !== '1') throw new Error(`unsupported schemaVersion ${meta.schemaVersion}`);

await rm(join(root, 'dist'), { recursive: true, force: true });
await mkdir(join(out, 'v'), { recursive: true });
await cp(join(root, 'site'), out, { recursive: true });

// Fonts: reuse the self-hosted ridrs fonts Scenic's build vendors; without them the CSS falls back to system fonts.
const fonts = resolve(root, '..', 'scenic', 'dist', 'scenic', 'vendor', 'fonts');
if (await exists(fonts)) await cp(fonts, join(out, 'vendor', 'fonts'), { recursive: true });
else console.warn('fonts: build web/scenic first to vendor the ridrs fonts; using system fonts');

const catalog = [], skipped = [], seen = new Set();
for (const tr of meta.tracks) {
  const why = validTrack(tr);
  if (why) { skipped.push(`${tr.youtubeId ?? '?'} ${tr.songTitle ?? ''}: ${why}`); continue; }
  if (seen.has(tr.youtubeId)) { skipped.push(`${tr.youtubeId}: duplicate`); continue; }
  seen.add(tr.youtubeId);
  catalog.push(toCatalogEntry(tr));
  await writeFile(join(out, 'v', `${tr.youtubeId}.json`), JSON.stringify(toVideoTimeline(tr)));
}
catalog.sort((a, b) => a.song.localeCompare(b.song, 'en', { sensitivity: 'base' }));
await writeFile(join(out, 'catalog.json'), JSON.stringify({ generatedAt: meta.generatedAt, engineVersion: meta.engineVersion, videos: catalog }));

console.log(`workouts: ${catalog.length} videos from ${metaPath}`);
if (skipped.length) console.log(`skipped ${skipped.length}:\n  ${skipped.join('\n  ')}`);
