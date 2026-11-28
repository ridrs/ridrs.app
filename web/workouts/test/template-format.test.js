// SPDX-License-Identifier: AGPL-3.0-or-later
// The ridrs workout template format: units, problems with their path, extensibility, and the examples of the format page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileTemplate, formatTime, parsePower, parseRange, parseTime, strategyToFile } from '../site/lib/dynamic/template-format.js';
import { DEFAULT_VARIANT, variantGrid } from '../site/lib/dynamic/engine.js';
import { nominalDuration, resolve } from '../site/lib/dynamic/engine.js';
import { TEMPLATE_FILES } from '../site/lib/dynamic/templates.js';
import { EXAMPLES } from '../site/format-page.js';

test('units: times, powers, ramps and ranges', () => {
  assert.equal(parseTime('45s'), 45);
  assert.equal(parseTime('12m'), 720);
  assert.equal(parseTime('1h30m'), 5400);
  assert.equal(parseTime('3m15s'), 195);
  assert.equal(parseTime(90), 90);
  assert.ok(Number.isNaN(parseTime('ten minutes')));
  assert.equal(formatTime(195), '3m15s');
  assert.equal(formatTime(5400), '1h30m');
  assert.deepEqual(parsePower('90%'), [90]);
  assert.deepEqual(parsePower('50%..75%'), [50, 75]);
  assert.equal(parsePower('abc'), null);
  assert.deepEqual(parseRange('8m..20m', parseTime), [480, 1200]);
  assert.equal(parseRange('20m..8m', parseTime), null);
});

const minimal = (blocks, extra = {}) => ({ format: 'ridrs-workout-template', version: 1, name: 'Test', blocks, ...extra });

test('a problem names its path; a template with errors does not compile', () => {
  const r = compileTemplate(minimal([{ type: 'intervals', repeat: 3, steps: [{ time: '4m', power: 'hard' }] }]));
  assert.equal(r.template, null);
  assert.deepEqual(r.errors.map((e) => e.path), ['blocks[0].steps[0].power']);
  assert.equal(compileTemplate('{ not json').errors[0].path, '');
  assert.match(compileTemplate(minimal([{ type: 'warmup', time: '10m', power: '50%', range: '12m..20m' }])).errors[0].message, /contain/);
});

test('unknown fields are ignored with a note, x- fields silently: the format stays open', () => {
  const r = compileTemplate(minimal([{ type: 'warmup', time: '10m', power: '50%', colour: 'red', 'x-coach': 'Ana' }], { 'x-source': 'my app', mood: 'happy' }));
  assert.ok(r.template);
  assert.deepEqual(r.warnings.map((w) => w.path).sort(), ['blocks[0].colour', 'mood']);
});

test('every built-in workout is a valid file of the format', () => {
  for (const f of TEMPLATE_FILES) {
    const r = compileTemplate(f);
    assert.deepEqual([...r.errors, ...r.warnings], [], f.id);
  }
});

test('the examples of the format page compile cleanly and give the written workout at their nominal length', () => {
  for (const e of EXAMPLES) {
    const { template, errors, warnings } = compileTemplate(e.file);
    assert.deepEqual([...errors, ...warnings], [], e.key);
    const D0 = nominalDuration(template);
    const steps = resolve(template, D0, {}).steps;
    assert.equal(steps.reduce((a, s) => a + s.d, 0), D0, e.key);
    const shorter = resolve(template, D0 - 600, {});
    assert.ok(shorter, `${e.key} can be 10 minutes shorter`);
  }
});

test('a strategy in the file steers the engine; every strategy the study tests can be written and read back', () => {
  const blocks = [{ type: 'warmup', time: '10m', power: '50%' }];
  assert.deepEqual(compileTemplate(minimal(blocks)).template.strategy, DEFAULT_VARIANT);
  for (const v of variantGrid()) {
    const r = compileTemplate(minimal(blocks, { strategy: strategyToFile(v) }));
    assert.deepEqual(r.template.strategy, v);
  }
  const bad = compileTemplate(minimal(blocks, { strategy: { core: 2, prefer: 'sets' } }));
  assert.deepEqual(bad.errors.map((e) => e.path), ['strategy.core', 'strategy.prefer']);
});

test('every built-in file names its strategy in full', () => {
  for (const f of TEMPLATE_FILES) assert.deepEqual(Object.keys(f.strategy ?? {}).sort(), ['core', 'intensity', 'optional', 'prefer', 'rests'], f.id);
});
