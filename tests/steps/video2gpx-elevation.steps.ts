// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from 'node:assert/strict';
import { Given, Then, When } from '@cucumber/cucumber';

interface Comparison {
  grade: number[];
  reference: { z: number[]; grade: number[] } | null;
}

interface Example {
  profile: { s0: number; ds: number; z: number[] } | null;
  comparison: Comparison;
}

Given('a Video2GPX result descending at 4 percent', function (this: Example) {
  this.profile = { s0: 20, ds: 5, z: Array.from({ length: 21 }, (_, i) => 120 - i * 0.2) };
});

// Video2GPX is a standalone app with its own TypeScript project. Load its comparison in the UI DOM.
async function compare(example: Example, xml: string) {
  const src = new URL('../../apps/video2gpx/src/', import.meta.url);
  const { parseHint } = await import(new URL('hint.ts', src).href);
  const { elevationSeries } = await import(new URL('elevationComparison.ts', src).href);
  const points = [50, 150].map((m) => ({ lat: m / 111320, lon: 0, arc_m: m - 30 }));
  example.comparison = elevationSeries(example.profile, points, parseHint(xml));
}

When('its GPX track climbs from 90 to 110 metres over 200 metres', async function (this: Example) {
  await compare(
    this,
    `<gpx><trk><trkseg>
    <trkpt lat="0" lon="0"><ele>90</ele></trkpt>
    <trkpt lat="${200 / 111320}" lon="0"><ele>110</ele></trkpt>
  </trkseg></trk></gpx>`,
  );
});

When('its GPX route contains coordinates only', async function (this: Example) {
  await compare(this, '<gpx><rte><rtept lat="0" lon="0"/><rtept lat="0.002" lon="0"/></rte></gpx>');
});

Then(
  'halfway through the result the reference is {int} metres at {int} percent',
  function (this: Example, height: number, grade: number) {
    const ref = this.comparison.reference;
    assert.ok(ref);
    assert.equal(ref.z[10]?.toFixed(1), height.toFixed(1));
    assert.equal(ref.grade[10]?.toFixed(1), grade.toFixed(1));
  },
);

Then('there is no reference profile', function (this: Example) {
  assert.equal(this.comparison.reference, null);
});

Then('the calculated grade stays at -4 percent', function (this: Example) {
  assert.equal(this.comparison.grade.length, 21);
  assert.ok(this.comparison.grade.every((value) => value.toFixed(1) === '-4.0'));
});

Given('a Video2GPX result without a calculated profile', function (this: Example) {
  this.profile = null;
});

When('its GPX route climbs in the opposite direction', async function (this: Example) {
  await compare(
    this,
    `<gpx><rte>
    <rtept lat="${200 / 111320}" lon="0"><ele>-10</ele></rtept>
    <rtept lat="${100 / 111320}" lon="0"><ele>0</ele></rtept>
    <rtept lat="0" lon="0"><ele>10</ele></rtept>
  </rte></gpx>`,
  );
});

When('its GPX route has an empty elevation between two ramps', async function (this: Example) {
  const points = [0, 1, 2, '', 50, 51, 52].map(
    (z, i) => `<rtept lat="${(40 + i * 20) / 111320}" lon="0"><ele>${z}</ele></rtept>`,
  );
  await compare(this, `<gpx><rte>${points.join('')}</rte></gpx>`);
});

Then('neither reference height nor grade crosses the gap', function (this: Example) {
  const ref = this.comparison.reference;
  assert.ok(ref);
  for (const series of [ref.z, ref.grade]) {
    assert.ok(series.slice(0, 7).every(Number.isFinite));
    assert.ok(series.slice(7, 14).every(Number.isNaN));
    assert.ok(series.slice(14).every(Number.isFinite));
  }
  assert.equal(ref.grade[6]?.toFixed(1), '5.0');
  assert.equal(ref.grade[14]?.toFixed(1), '5.0');
});

Then(
  'a station with a {word} road axis contribution reports {string}',
  async (level: string, label: string) => {
    const { strategyText } = await import(
      new URL('../../apps/video2gpx/src/elevationStats.ts', import.meta.url).href
    );
    assert.equal(strategyText(1, level === 'full' ? 1 : 0), label);
  },
);

Then(
  'a fused Video2GPX station using {string} reports {string}',
  async (method: string, label: string) => {
    const { strategyText } = await import(
      new URL('../../apps/video2gpx/src/elevationStats.ts', import.meta.url).href
    );
    assert.equal(strategyText(1, 0, method), label);
  },
);

Then('Video2GPX jumps across contiguous height warnings and wraps to the first', async () => {
  const { nextConflict } = await import(
    new URL('../../apps/video2gpx/src/elevationStats.ts', import.meta.url).href
  );
  const flags = [0, 1, 1, 2, 0, 0, 4, 0];
  assert.equal(nextConflict(flags, 0), 1);
  assert.equal(nextConflict(flags, 2), 6);
  assert.equal(nextConflict(flags, 6), 1);
  assert.equal(nextConflict([0, 0], 0), null);
});

async function editor() {
  return import(new URL('../../apps/video2gpx/src/elevationEditor.ts', import.meta.url).href);
}

Then('a Video2GPX preview changes height and grade only in the working copy', async () => {
  const { preview } = await editor();
  const base = { z: Array(31).fill(10), ds: 5, grade: Array(31).fill(0), reference: null };
  const draft = preview(base, 4, [10, 10.5, 11, 10.5, 10]);
  assert.equal(draft.z[6], 11);
  assert.equal(draft.grade[11], -2);
  assert.equal(base.z[6], 10);
  assert.equal(base.grade[11], 0);
});

Then(
  'Video2GPX honours trusted heights, ignores excluded samples and undoes the last edit',
  async () => {
    const { Draft } = await editor();
    const draft = new Draft([5, 5, 5, 5, 5]);
    draft.point(2, 6, 'trusted');
    assert.deepEqual(draft.values(), [5, 5.5, 6, 5.5, 5]);
    draft.point(2, 6, 'excluded');
    assert.deepEqual(draft.values(), [5, 5, 5, 5, 5]);
    draft.undo();
    assert.equal(draft.values()[2], 6);
    draft.mode('smooth');
    assert.equal(draft.values()[2], 6);
  },
);

Then('Video2GPX skips automatic, manual and retained decisions in the open queue', async () => {
  const { nextOpen } = await editor();
  const sections = ['auto', 'manual', 'kept', 'proposed', 'open'].map((status, start) => ({
    start,
    status,
  }));
  assert.equal(nextOpen(sections, 0), 3);
  assert.equal(nextOpen(sections, 3), 4);
  assert.equal(nextOpen(sections, 4), 3);
  assert.equal(nextOpen(sections.slice(0, 3), 0), null);
});

Then('Video2GPX previews only the recommended line and exposes the largest change', async () => {
  const { automaticPreview } = await editor();
  const base = { z: [10, 10, 11, 10, 10], grade: [0, 0, 0, 0, 0], ds: 5 };
  const proposal = automaticPreview(base, {
    left: 1,
    right: 3,
    recommendation: 'relative',
    lines: [
      { kind: 'original', z: [10, 11, 10] },
      { kind: 'relative', z: [10, 10, 10] },
    ],
  });
  assert.equal(proposal.kind, 'relative');
  assert.equal(proposal.peak, 2);
  assert.deepEqual(proposal.view.z, [10, 10, 10, 10, 10]);
  assert.equal(base.z[2], 11);
});

Then('Video2GPX recommends keeping the saved profile when a change has no support', async () => {
  const { automaticPreview } = await editor();
  const base = { z: [10, 11, 10], ds: 5 };
  const lines = [{ kind: 'curve', score: 99, z: [10, 10, 10] }];
  const section = { left: 0, right: 2, recommendation: 'original', lines };
  assert.equal(automaticPreview(base, section).kind, 'original');
  assert.equal(automaticPreview(base, section).view, base);
  assert.equal(automaticPreview(base, { ...section, status: 'manual' }), null);
});

const elevationLayers = () =>
  import(new URL('../../apps/video2gpx/src/elevationLayers.ts', import.meta.url).href);

Then(
  'the compact Video2GPX charts show the GPX and confidence but hide raw measurements',
  async () => {
    const { chartLayers, DEFAULT_LAYERS } = await elevationLayers();
    const settings = { ...DEFAULT_LAYERS, accepted: true, src: { dem: true }, terrain: true };
    const visible = chartLayers(settings, false, true);
    assert.deepEqual(
      Object.keys(visible)
        .filter((key) => visible[key] === true)
        .sort(),
      ['compact', 'confidence', 'conflict', 'final', 'reference'],
    );
    assert.deepEqual(visible.src, {});
    assert.deepEqual(chartLayers(settings, true, true), settings);
  },
);

Then(
  'the compact Video2GPX charts remember road and LiDAR choices across detail changes',
  async () => {
    const { chartLayers, DEFAULT_LAYERS } = await elevationLayers();
    const settings = {
      ...DEFAULT_LAYERS,
      lidar: true,
      axis: true,
      reference: false,
      confidence: false,
    };
    for (const expanded of [false, true, false]) {
      const visible = chartLayers(settings, expanded, true);
      assert.ok(visible.lidar && visible.axis);
      assert.ok(!visible.reference && !visible.confidence);
      assert.ok(chartLayers(settings, expanded, false).reference);
    }
    assert.equal(settings.reference, false);
  },
);

Then('Video2GPX shows the least confident decisions first on short and long routes', async () => {
  const { reviewQueue } = await editor();
  for (const n of [0, 1, 7, 23]) {
    const rows = Array.from({ length: n }, (_, i) => ({
      status: i % 2 ? 'proposed' : 'open',
      start: i,
      decisionConfidence: 60 - i,
    }));
    assert.deepEqual(
      reviewQueue(rows).map((s: { start: number }) => s.start),
      Array.from({ length: n }, (_, i) => n - 1 - i),
    );
    assert.deepEqual(
      rows.map((s) => s.start),
      Array.from({ length: n }, (_, i) => i),
    );
  }
});

Then('confident corrections and saved choices require no Video2GPX action', async () => {
  const { reviewQueue, automaticPreview } = await editor();
  const resolved = ['manual', 'kept', 'auto', 'unchanged'].map((status, start) => ({
    status,
    start,
    decisionConfidence: 80,
  }));
  assert.deepEqual(reviewQueue(resolved), []);
  for (const section of resolved) assert.equal(automaticPreview({}, section), null);
});

Then('Video2GPX labels the LiDAR cross sections without requesting another review', async () => {
  const { lineText, reviewQueue, automaticPreview } = await editor();
  const section = { status: 'auto', selected: 'cross', recommendation: 'cross' };
  assert.equal(lineText[section.selected], 'LiDAR-Querprofile');
  assert.deepEqual(reviewQueue([section]), []);
  assert.equal(automaticPreview({}, section), null);
});
