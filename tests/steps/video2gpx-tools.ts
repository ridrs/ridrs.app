// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Then } from '@cucumber/cucumber';

async function panel(
  mode: string,
  tiles: unknown,
  version: string | null = '1.0',
  project?: unknown,
) {
  const url = new URL('../../apps/video2gpx/src/views/cameraTools.ts', import.meta.url);
  const { cameraTools } = await import(url.href);
  return cameraTools(
    {
      python: { ok: true, path: mode === 'python' ? '/dev/.venv/bin/python' : '/app/rsm-pipeline' },
      rsm: { ok: true, dir: '/dev/source' },
      pipeline: { mode, version },
      data_dir: '/local',
    },
    tiles,
    project,
  ) as HTMLElement;
}

Then(
  'Video2GPX tools show the Python paths and explain the camera without local elevation',
  async () => {
    const text = (await panel('python', [])).textContent;
    for (const part of [
      '/dev/.venv/bin/python',
      '/dev/source/requirements-pipeline.txt',
      '/local/dem',
      'OpenCV',
      'NumPy',
      'SciPy',
      'kein KI-Modell',
      'relative Höhen',
      'Keine Höhenkacheln',
    ]) {
      assert.ok(text.includes(part), part);
    }
  },
);

Then('Video2GPX tools show the bundled camera runtime and count only elevation tiles', async () => {
  const text = (
    await panel('sidecar', [{ bytes: 42 }, { sea: true }, { source: true, bytes: 8 }, { bytes: 0 }])
  ).textContent;
  assert.match(text, /\/app\/rsm-pipeline/);
  assert.doesNotMatch(text, /\/dev\/source/);
  assert.match(text, /1 Höhenkachel lokal/);
  assert.match(text, /Streckenabdeckung/);
});

Then(
  'Video2GPX tools leave unverified camera imports and unreadable elevation data explicit',
  async () => {
    const area = await panel('python', null, null);
    assert.match(area.textContent, /nicht bestätigt/);
    assert.match(area.textContent, /nicht geprüft/);
    assert.equal(area.querySelectorAll('.status-row.ok').length, 0);
  },
);

Then(
  "Video2GPX tools retain the last project's input paths and explain temporary storage",
  async () => {
    const area = await panel('python', [], '1.0', {
      id: 'ride',
      name: 'Alpenfahrt',
      video: '/video.mkv',
      last_run: { video: '/video.mkv', pbf: '/maps/sud.osm.pbf' },
    });
    const paths = Array.from(area.querySelectorAll('code'), (el) => el.textContent);
    for (const path of ['/local/projects/ride', '/video.mkv', '/maps/sud.osm.pbf']) {
      assert.ok(paths.includes(path));
    }
    assert.match(area.textContent, /Zuletzt geöffnet/);
    assert.match(area.textContent, /camera\.pending/);
  },
);
