// SPDX-License-Identifier: AGPL-3.0-or-later

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Lens } from '@ridrs/road-view';
import { decode } from 'fast-png';

/**
 * Godot's route scene (apps/godot-route, ADR 0166) in its capture mode (ADR 0165, brief 22 G7):
 * the road and terrain drawn through a video's lens as the rider sees them in the app, in colour
 * or in the classes' flat colours. Godot is RIDRS_GODOT, else tools/godot/Godot.app beside the
 * checkout or beside its worktrees' folder.
 */
export interface Shot {
  readonly distance: number;
  readonly lens: Lens;
  readonly width: number;
  readonly height: number;
  readonly classes: boolean;
  /** Where the PNG goes. */
  readonly out: string;
}

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

function godotBinary(): string {
  const found =
    process.env.RIDRS_GODOT ??
    ['..', '../..']
      .map((up) => join(repository, up, 'tools/godot/Godot.app/Contents/MacOS/Godot'))
      .find((path) => existsSync(path));
  if (!found) {
    throw new Error(
      'Godot is not here: set RIDRS_GODOT to its binary (an editor build of Godot 4.7).',
    );
  }
  return found;
}

/** Draws `shots` of the route in one run of Godot. */
export async function capture(
  route: { gpx: string; terrain?: string | undefined; world?: string | undefined },
  shots: readonly Shot[],
): Promise<void> {
  if (shots.length === 0) return;
  const folder = await mkdtemp(join(tmpdir(), 'ridrs-same-view-'));
  try {
    const job = join(folder, 'shots.json');
    await writeFile(job, JSON.stringify({ shots }));
    execFileSync(
      godotBinary(),
      [
        '--path',
        join(repository, 'apps/godot-route'),
        '--resolution',
        '320x180',
        '--',
        `--route=${route.gpx}`,
        ...(route.terrain ? [`--terrain=${route.terrain}`] : []),
        ...(route.terrain && route.world ? [`--world=${route.world}`] : []),
        `--capture=${job}`,
      ],
      { stdio: ['ignore', 'ignore', 'inherit'] },
    );
    const missing = shots.filter((shot) => !existsSync(shot.out));
    if (missing.length > 0)
      throw new Error(`Godot drew ${shots.length - missing.length} of ${shots.length} shots`);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** A PNG's pixels as RGBA, 8 bits a channel, rows from the top. */
export async function readRgba(
  path: string,
): Promise<{ data: Uint8Array; width: number; height: number }> {
  const png = decode(await readFile(path));
  const channels = png.channels;
  const data = new Uint8Array(png.width * png.height * 4);
  const source = png.data;
  for (let i = 0; i < png.width * png.height; i += 1) {
    data[i * 4] = source[i * channels] as number;
    data[i * 4 + 1] = source[i * channels + 1] as number;
    data[i * 4 + 2] = source[i * channels + 2] as number;
    data[i * 4 + 3] = channels === 4 ? (source[i * channels + 3] as number) : 255;
  }
  return { data, width: png.width, height: png.height };
}
