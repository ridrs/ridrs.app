// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The study: checks that every template reproduces its library workout exactly (the test vector of ADR 0174), runs
// the variant search for every workout, writes the best strategy and the recommended range into each template file
// of the app's library (fields "strategy" and "duration") and the results the ridrs Workouts site shows
// (web/workouts/site/lib/dynamic/results.json). The format and the resolver are @ridrs/workout's; the simulator and
// the evaluation live in the site.
//   node docs/ideas/dynamic-workouts/study.mjs

import { readFileSync, writeFileSync } from 'node:fs';
import * as E from '../../../web/workouts/site/lib/dynamic/engine.js';
import { TEMPLATES } from '../../../web/workouts/site/lib/dynamic/templates.js';
import { formatTime, strategyToFile, templateWorkout } from '../../../web/workouts/site/lib/template.js';

const here = (p) => new URL(p, import.meta.url);
const LIB = here('../../../plugins/library-ridrs/resources/workouts/');
/** The library's workouts at their usual length (ADR 0174): what each template must give there. */
const NOMINAL = JSON.parse(readFileSync(here('../../../packages/workout/test-vectors/templates-nominal.json'), 'utf8')).workouts;

function flatten(steps, out = []) {
  for (const s of steps) {
    if (s.kind === 'repeat') {
      for (let i = 0; i < s.until.reps; i++) flatten(s.steps, out);
      continue;
    }
    const pr = s.effort.primary;
    const cad = s.effort.secondary?.find((x) => x.unit === 'rpm');
    out.push({ d: s.duration.seconds, p0: pr.start.low, p1: (pr.end ?? pr.start).low, cadLo: cad?.start.low, cadHi: cad?.start.high });
  }
  return out;
}
const norm = (s) => ({ d: s.d, p0: s.p0, p1: s.p1 ?? s.p0, cadLo: s.cadLo ?? s.cad, cadHi: s.cadHi ?? s.cad });

const BASELINES = {
  proportional: { ...E.DEFAULT_VARIANT, alpha: 1, k: 0, wRep: 1, wDur: 1, restMode: 'ratio', wDrop: 3 },
  supportsOnly: { ...E.DEFAULT_VARIANT, alpha: 0, k: 0, wRep: 1, wDur: 1, restMode: 'fixed', wDrop: 3 },
};


/**
 * The optimal length: where studies name a dose per session, the length in the recommended range whose dose comes
 * closest to it; otherwise (and for study protocols) the original.
 *   Threshold: about 32 min at threshold, as 4 × 8 min, the best of 4 × 4, 4 × 8 and 4 × 16 min (Seiler et al. 2013).
 *   VO2max: the original (maintainer, 2026-11-28). The formats follow the interval studies, and the model's time
 *   near VO2max runs well above measured values, so a length fitted to it would come out too short.
 */
const DOSE = { threshold: (s) => s.band.thr / 60 - 32 };
function optimal(t, nom, D0, range, variant) {
  const f = DOSE[nom.primary];
  if (t.optimal === 'protocol') return { D: D0, basis: 'protocol' };
  if (nom.primary === 'vo2max') return { D: D0, basis: 'vo2max' };
  if (!f) return { D: D0, basis: 'original' };
  let best = { D: D0, err: Math.abs(f(nom)) };
  for (let D = range[0]; D <= range[1]; D += 300) {
    const res = E.resolve(t, D, variant);
    if (!res) continue;
    const err = Math.abs(f(E.simulateResolved(res)));
    if (err < best.err - 0.25) best = { D, err };
  }
  return { D: best.D, basis: nom.primary };
}

/** The optimal length shown on the site: rounded to 10 minutes, inside the recommended range. */
function roundOptimal(o, [lo, hi]) {
  let D = Math.round(o.D / 600) * 600;
  if (D < lo) D = Math.ceil(lo / 600) * 600;
  if (D > hi) D = Math.floor(hi / 600) * 600;
  return { ...o, D };
}

const results = [];
const t0 = Date.now();
for (const t of TEMPLATES) {
  const lib = flatten(NOMINAL[t.id].steps).map(norm);
  const D0 = E.nominalDuration(t);
  const res0 = E.resolve(t, D0, {});
  const mine = res0.steps.map(norm);
  const exact = mine.length === lib.length && mine.every((s, i) => JSON.stringify(s) === JSON.stringify(lib[i]));
  if (!exact) throw new Error(`${t.id}: the template does not reproduce the library workout`);
  const nom = E.simulateResolved(res0);
  const grid = E.durationGridFor(t, nom.primary);
  const runs = E.rankVariants(E.variantGrid().map((v) => E.runVariant(t, v, nom, grid)));
  const best = runs[0];
  const base = Object.fromEntries(Object.entries(BASELINES).map(([k, v]) => [k, E.runVariant(t, v, nom, grid)]));
  // What the site needs: the original, the tested durations, the recommended range and the chosen strategy.
  results.push({
    id: t.id,
    name: templateWorkout(t).name,
    category: t.category,
    D0,
    nominal: { primary: nom.primary },
    grid,
    range: best.range,
    optimal: roundOptimal(optimal(t, nom, D0, best.range, best.variant), best.range),
    best: { total: +best.total.toFixed(4) },
  });
  // The chosen strategy and the recommended range go into the template's file: the app offers that range
  // (ADR 0174), the site and the editor use the file's strategy.
  const filePath = new URL(`${t.id}.template.json`, LIB);
  const file = JSON.parse(readFileSync(filePath, 'utf8'));
  const { blocks, script, duration: _range, strategy: _old, ...head } = file;
  const duration = { range: `${formatTime(best.range[0])}..${formatTime(best.range[1])}`, step: '5m' };
  const written = { ...head, duration, strategy: strategyToFile(best.variant), blocks, ...(script ? { script } : {}) };
  writeFileSync(filePath, `${JSON.stringify(written, null, 2)}\n`);
  console.log(`${t.id.padEnd(22)} exact ✓  best ${best.total.toFixed(3)} range ${best.range[0] / 60}–${best.range[1] / 60} min | proportional ${base.proportional.total.toFixed(3)} (${base.proportional.range.map((x) => x / 60).join('–')}) | supports only ${base.supportsOnly.total.toFixed(3)} (${base.supportsOnly.range.map((x) => x / 60).join('–')})`);
}
const meta = { generated: new Date().toISOString().slice(0, 10), seconds: (Date.now() - t0) / 1000, variants: E.variantGrid().length };
const out = here('../../../web/workouts/site/lib/dynamic/results.json');
writeFileSync(out, `${JSON.stringify({ meta, results })}\n`);
console.log(`results.json written in ${meta.seconds.toFixed(1)} s`);
