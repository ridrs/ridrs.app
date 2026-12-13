// SPDX-License-Identifier: AGPL-3.0-or-later
// Dynamic workouts: the templates reproduce the library, keep their character over their range, and every
// text the page needs exists (English complete, German complete, other languages consistent).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { CLASSES, evaluate, nominalDuration, resolve, simulateResolved, workoutKind, MIN_SCORE } from '../site/lib/dynamic/engine.js';
import { TEMPLATES } from '../site/lib/dynamic/templates.js';
import { SOURCES, citedIn } from '../site/lib/dynamic/sources.js';
import { rich } from '../site/lib/dynamic/format.js';
import { workoutOf } from '../site/lib/template.js';
import { bundleExporters } from '../scripts/exporters.mjs';
import en from '../site/locales/en.js';
import de from '../site/locales/de.js';

const LIB = new URL('../../../plugins/library-ridrs/resources/workouts/', import.meta.url);
/** The library's workouts at their usual length, as they were before they became templates (ADR 0174). */
const NOMINAL = JSON.parse(readFileSync(new URL('../../../packages/workout/test-vectors/templates-nominal.json', import.meta.url), 'utf8')).workouts;
const RESULTS = JSON.parse(readFileSync(new URL('../site/lib/dynamic/results.json', import.meta.url), 'utf8'));
const byId = Object.fromEntries(RESULTS.results.map((r) => [r.id, r]));

function flatten(steps, out = []) {
  for (const s of steps) {
    if (s.kind === 'repeat') { for (let i = 0; i < s.until.reps; i++) flatten(s.steps, out); continue; }
    const pr = s.effort.primary;
    const cad = s.effort.secondary?.find((x) => x.unit === 'rpm');
    out.push({ d: s.duration.seconds, p0: pr.start.low, p1: (pr.end ?? pr.start).low, cadLo: cad?.start.low, cadHi: cad?.start.high });
  }
  return out;
}
const norm = (s) => ({ d: s.d, p0: s.p0, p1: s.p1 ?? s.p0, cadLo: s.cadLo ?? s.cad, cadHi: s.cadHi ?? s.cad });

test('the site offers every built-in template with a range, and the results cover every one', () => {
  const files = readdirSync(LIB).filter((f) => f.endsWith('.template.json')).map((f) => f.replace(/\.template\.json$/, ''));
  const ranged = files.filter((id) => JSON.parse(readFileSync(new URL(`${id}.template.json`, LIB), 'utf8')).duration).sort();
  assert.deepEqual(ranged, files.filter((id) => id !== 'ftp-ramp-test').sort());
  assert.deepEqual(TEMPLATES.map((x) => x.id).sort(), ranged);
  assert.deepEqual(RESULTS.results.map((r) => r.id).sort(), ranged);
});

for (const tpl of TEMPLATES) {
  test(`${tpl.id}: at its original length the template gives exactly the library workout`, () => {
    const lib = flatten(NOMINAL[tpl.id].steps);
    const D0 = nominalDuration(tpl);
    assert.equal(byId[tpl.id].D0, D0);
    for (const variant of [tpl.strategy, {}]) {
      assert.deepEqual(resolve(tpl, D0, variant).steps.map(norm), lib);
    }
  });

  test(`${tpl.id}: the same class at every 5 minutes of its recommended range`, () => {
    const r = byId[tpl.id];
    const nom = simulateResolved(resolve(tpl, r.D0, {}));
    assert.equal(nom.primary, r.nominal.primary);
    for (let D = r.range[0]; D <= r.range[1]; D += 300) {
      const res = resolve(tpl, D, tpl.strategy);
      assert.ok(res, `${D / 60} min resolves`);
      assert.equal(res.steps.reduce((a, s) => a + s.d, 0), D, 'the total is the chosen duration');
      const ev = evaluate(simulateResolved(res), nom, D, r.D0, workoutKind(nom.primary));
      assert.ok(ev.valid && ev.score >= MIN_SCORE, `${D / 60} min: ${JSON.stringify(ev.fails)} score ${ev.score}`);
    }
  });
}

test('the optimal length lies in the recommended range and has its explanation', () => {
  for (const r of RESULTS.results) {
    assert.ok(r.optimal.D >= r.range[0] && r.optimal.D <= r.range[1], r.id);
    assert.equal(r.optimal.D % 600, 0, `${r.id}: rounded to 10 minutes`);
    assert.ok(`opt.${r.optimal.basis}` in en && `opt.${r.optimal.basis}` in de, r.id);
  }
  for (const r of RESULTS.results.filter((x) => x.nominal.primary === 'vo2max')) assert.ok(Math.abs(r.optimal.D - r.D0) <= 300, `${r.id}: VO2max keeps the original, rounded`);
});

test('recovery and openers never get harder when shorter', () => {
  for (const id of ['recovery-spin-ups', 'race-primer']) {
    const tpl = TEMPLATES.find((x) => x.id === id);
    const r = byId[id];
    const peak = (D) => Math.max(...resolve(tpl, D, tpl.strategy).steps.map((s) => Math.max(s.p0, s.p1)));
    assert.equal(peak(r.range[0]), peak(r.D0), id);
  }
});

test('a threshold workout stays in the threshold band at 40 minutes', () => {
  const tpl = TEMPLATES.find((x) => x.id === 'threshold-3x15');
  const res = resolve(tpl, 2400, tpl.strategy);
  const work = res.steps.filter((s) => s.work).map((s) => s.p0);
  assert.ok(work.every((p) => p >= 95 && p <= 105), String(work));
});

test('every workout downloads as ZWO and FIT through the exporters of @ridrs/workout', async () => {
  const code = await bundleExporters();
  const E = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
  for (const tpl of TEMPLATES) {
    const r = byId[tpl.id];
    const res = resolve(tpl, r.optimal.D, tpl.strategy);
    const w = { ...workoutOf(tpl, res), name: `${tpl.id} & co`, description: 'x' };
    const zwo = E.exportZwo(w);
    assert.ok(zwo.ok, `${tpl.id} zwo`);
    assert.match(zwo.data, /<name>.*&amp; co<\/name>/);
    const fit = E.exportFit(w);
    assert.ok(fit.ok, `${tpl.id} fit`);
    assert.equal(new TextDecoder().decode(fit.data.slice(8, 12)), '.FIT');
    for (const x of [zwo, fit]) assert.ok(x.diagnostics.every((d) => d.severity !== 'error'), JSON.stringify(x.diagnostics));
  }
  assert.equal(rich('**a** [3] <x>'), '<b>a</b> <a class="ref" href="#src3">[3]</a> &lt;x&gt;');
});

// ── Texts ──
const placeholders = (s) => (typeof s === 'string' ? [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort() : []);
const locales = readdirSync(new URL('../site/locales/', import.meta.url)).filter((f) => f.endsWith('.js'));

test('English has every text the page uses', () => {
  const need = [
    ...CLASSES.map((c) => `class.${c}`),
    ...['z1', 'z2', 'tempo', 'ss', 'thr', 'z5', 'z6', 'z7'].map((z) => `zone.${z}`),
    ...TEMPLATES.flatMap((x) => ['trains', 'use', 'recovery'].map((k) => `w.${x.id}.${k}`)),
    ...TEMPLATES.map((x) => `rec.${x.recovery}`),
    ...['class', 'lost', 'new', 'wprime', 'strain', 'if', 'warmup', 'nostructure'].map((c) => `fail.${c}`),
  ];
  for (const k of need) assert.ok(k in en, k);
  const src = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8') + readFileSync(new URL('../site/generator.js', import.meta.url), 'utf8') + readFileSync(new URL('../site/app.js', import.meta.url), 'utf8');
  for (const m of src.matchAll(/(?:data-i18n="|:|t\(')([a-z][\w-]*\.[\w.-]+)/g)) {
        if (m[1].includes('${')) continue;
    if (!/^(meta|nav|ftp|home|overview|workout|step|fmt|gen|kpi|zone|class|about|rec|opt|fail|model|sources|tabata|list|video|phase|ov|recipe|foot|common)\./.test(m[1])) continue;
    assert.ok(m[1] in en, `missing English text ${m[1]}`);
  }
});

test('every workout cites at least one source, in the sentence it supports, the same in every language', () => {
  for (const x of TEMPLATES) {
    const text = (d) => ['trains', 'use', 'recovery'].map((k) => d[`w.${x.id}.${k}`]).join(' ');
    const refs = citedIn(text(en));
    assert.ok(refs.length, x.id);
    for (const n of refs) assert.ok(n in SOURCES, `${x.id}: [${n}]`);
    assert.deepEqual(citedIn(text(de)), refs, `${x.id}: German cites the same sources`);
    assert.ok([1, 2, 3].includes(x.recovery), `${x.id}: recovery level`);
  }
});

test('every listed source is cited somewhere, and each has a link or is a book', () => {
  const all = new Set(Object.values(en).flatMap((v) => citedIn(v)));
  for (const [n, s] of Object.entries(SOURCES)) {
    assert.ok(all.has(Number(n)), `source [${n}] is not cited`);
    assert.ok(s.u === '' ? /VeloPress/.test(s.t) : /^https:\/\/(doi\.org|pubmed\.ncbi\.nlm\.nih\.gov)\//.test(s.u), `source [${n}] links to ${s.u}`);
  }
});

test('plain wording: no spaced dashes in sentences, no slogans', () => {
  for (const d of [en, de]) {
    for (const [k, v] of Object.entries(d)) {
      assert.doesNotMatch(String(v), / [–—] /, `${k} uses a dash as punctuation`);
      assert.doesNotMatch(String(v), /any length|jede Länge|keeps what it trains/i, k);
    }
  }
});

test('the page shows results, not the way to them: no process texts are left', () => {
  for (const k of Object.keys(en)) assert.doesNotMatch(k, /^(how|assess|strategy|part|check|phys)\./, k);
});

test('every language has every text of the workout pages (the unlinked Tabata pages may fall back to English)', async () => {
  // The format reference (fmt.*) is in English and German; other languages show it in English.
  const hidden = /^(tabata|list|video|phase|ov|recipe|nav|fmt)\./;
  const same = new Set(['meta.title', 'kpi.if', 'kpi.tss', 'kpi.np']);
  for (const f of locales) {
    const d = (await import(new URL(`../site/locales/${f}`, import.meta.url))).default;
    const missing = Object.keys(en).filter((k) => !hidden.test(k) && !same.has(k) && !(k in d));
    assert.deepEqual(missing, [], f);
  }
});

test('German has every English text', () => {
  for (const k of Object.keys(en)) assert.ok(k in de, `de lacks ${k}`);
});

for (const f of locales) {
  test(`locale ${f}: only known keys, same placeholders, sources exist`, async () => {
    const d = (await import(new URL(`../site/locales/${f}`, import.meta.url))).default;
    for (const [k, v] of Object.entries(d)) {
      assert.ok(k in en, `${f}: unknown key ${k}`);
      assert.deepEqual(placeholders(v), placeholders(en[k]), `${f}: placeholders of ${k}`);
      for (const m of String(v).matchAll(/\[(\d+)\]/g)) assert.ok(m[1] in SOURCES, `${f}: ${k} cites [${m[1]}]`);
    }
  });
}
