// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Dynamic workout templates: load simulator, intent classifier and evaluation. The format and the
// resolver are the app's (@ridrs/workout, ADR 0174), through ../template.js; re-exported here for
// the pages and the study. Pure functions without texts, so the same file runs in Node (the study in
// docs/ideas/dynamic-workouts/ and the tests) and in the browser. Results carry codes; the page
// translates them. Powers are integer percent of FTP; durations are seconds.

import { DEFAULT_VARIANT, nominalDuration, PD_EXPONENT, resolveTemplate as resolve } from '../template.js';

export { DEFAULT_VARIANT, nominalDuration, PD_EXPONENT, resolve };

// ───────────────────────────── Model constants ─────────────────────────────

/** W′ in FTP·seconds: 80 s of 2×FTP ≈ 20 kJ at an FTP of 250 W (typical 15–25 kJ). CP ≈ FTP. */
export const W_PRIME = 80;
/** VO2 kinetics: primary on-time constant; off constant grows with W′ depletion. */
const TAU_ON = 30;
const TAU_OFF = 40;
const TAU_OFF_DEPLETED = 60;

export const CLASSES = [
  'recovery',
  'endurance',
  'tempo',
  'sweetspot',
  'threshold',
  'overunder',
  'vo2max',
  'anaerobic',
  'openers',
];
/** Session-goal approach: the most intense class with a meaningful dose names the session. */
export const PRIORITY = [
  'openers',
  'anaerobic',
  'overunder',
  'vo2max',
  'threshold',
  'sweetspot',
  'tempo',
  'endurance',
  'recovery',
];
/** Plausible total durations per primary class in minutes (before the simulator narrows them). */
export const CLASS_RANGE = {
  recovery: [20, 75],
  endurance: [45, 300],
  tempo: [40, 150],
  sweetspot: [40, 135],
  threshold: [40, 135],
  overunder: [40, 120],
  vo2max: [30, 110],
  anaerobic: [40, 110],
  openers: [30, 75],
};
/** Fraction of the planned change of total time that the key work follows (D/D0)^ALPHA. */
export const STIMULUS_ELASTICITY = 0.5;

// ───────────────────────────── Helpers ─────────────────────────────

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ramp = (x, a, b) => clamp((x - a) / (b - a), 0, 1);

// ───────────────────────────── Simulator ─────────────────────────────

/** Second-by-second power (percent FTP) of a step list; a ramp rises linearly. */
export function powerSeries(steps) {
  const out = [];
  for (const s of steps) {
    const p1 = s.p1 ?? s.p0;
    for (let t = 0; t < s.d; t++) out.push(s.p0 + ((p1 - s.p0) * (t + 0.5)) / s.d);
  }
  return out;
}

/** VO2 demand as a fraction of VO2max for a power (fraction of FTP) and the W′ balance. */
function vo2Target(p, wFrac) {
  let x = p <= 1 ? 0.2 + 0.6 * p : 0.8 + 1.2 * (p - 1);
  if (p > 0.85) x += 0.2 * (1 - wFrac); // slow component grows as W′ is spent
  return Math.min(1, Math.max(0.2, x));
}

/** Tolerable duration (s) of a steady effort below CP, from P ∝ t^-0.07 anchored at 60 min. */
function tte(p) {
  return 3600 * p ** (-1 / PD_EXPONENT);
}

export function simulate(steps) {
  const P = powerSeries(steps);
  const n = P.length;
  // Normalised power.
  let np = 0;
  if (n >= 30) {
    let roll = 0;
    let acc = 0;
    let cnt = 0;
    for (let i = 0; i < n; i++) {
      roll += P[i];
      if (i >= 30) roll -= P[i - 30];
      if (i >= 29) {
        acc += (roll / 30) ** 4;
        cnt++;
      }
    }
    np = (acc / cnt) ** 0.25;
  } else np = P.reduce((a, x) => a + x, 0) / Math.max(1, n);
  const avg = P.reduce((a, x) => a + x, 0) / Math.max(1, n);
  const IF = np / 100;
  const tss = (n / 3600) * IF * IF * 100;

  // Bands (s): Coggan zones with sweet spot split out.
  const band = { z1: 0, z2: 0, tempo: 0, ss: 0, thr: 0, z5: 0, z6: 0, z7: 0 };
  const seiler = [0, 0, 0];
  for (const p of P) {
    if (p < 55.5) band.z1++;
    else if (p < 75.5) band.z2++;
    else if (p < 87.5) band.tempo++;
    else if (p < 94.5) band.ss++;
    else if (p < 105.5) band.thr++;
    else if (p < 120.5) band.z5++;
    else if (p < 150.5) band.z6++;
    else band.z7++;
    seiler[p < 76 ? 0 : p <= 100 ? 1 : 2]++;
  }

  // W′ balance (Skiba 2015, differential form) and VO2 kinetics.
  const W = new Float32Array(n);
  const V = new Float32Array(n);
  let w = W_PRIME;
  let vo2 = 0.25;
  let wMin = W_PRIME;
  let wSpent = 0;
  let tVo2 = 0;
  for (let i = 0; i < n; i++) {
    const p = P[i] / 100;
    if (p > 1) {
      w -= p - 1;
      wSpent += p - 1;
    } else w += ((W_PRIME - w) / W_PRIME) * (1 - p);
    if (w < wMin) wMin = w;
    const wFrac = Math.max(0, w / W_PRIME);
    const target = vo2Target(p, wFrac);
    const tau = target >= vo2 ? TAU_ON : TAU_OFF + TAU_OFF_DEPLETED * (1 - wFrac);
    vo2 += (target - vo2) / tau;
    W[i] = w;
    V[i] = vo2;
    if (vo2 >= 0.9) tVo2++;
  }

  // Structural features from the steps.
  let t = 0;
  let firstHard = null;
  let anaerobicEfforts = 0;
  let alternations = 0;
  let lowCad = 0;
  let spin = 0;
  let prev = null;
  for (const s of steps) {
    const pm = (s.p0 + (s.p1 ?? s.p0)) / 2;
    if (firstHard === null && pm >= 95) firstHard = t;
    if (pm >= 140 && s.d >= 20 && s.d <= 120 && W[Math.max(0, t - 1)] >= 0.7 * W_PRIME) anaerobicEfforts++;
    const under = (x) => x >= 85 && x <= 97;
    const over = (x) => x >= 103 && x <= 120;
    if (prev && s.d <= 180 && prev.d <= 180) {
      const a = (prev.p0 + (prev.p1 ?? prev.p0)) / 2;
      if ((under(a) && over(pm)) || (over(a) && under(pm))) alternations++;
    }
    const cadHi = s.cadHi ?? s.cad;
    const cadLo = s.cadLo ?? s.cad;
    if (cadHi !== undefined && cadHi <= 70 && pm >= 76) lowCad += s.d;
    if (cadLo !== undefined && cadLo >= 100) spin += s.d;
    prev = s;
    t += s.d;
  }

  // Heavy-domain strain: runs of 85–105 % (merged), Σ dt / TTE(p); the largest run counts.
  let strain = 0;
  let run = 0;
  for (const p of P) {
    if (p >= 85 && p <= 105.5) run += 1 / tte(Math.min(1, p / 100));
    else run = 0;
    if (run > strain) strain = run;
  }

  // Openers: short efforts at or above FTP.
  let efforts = 0;
  let aboveFtp = 0;
  for (const s of steps) {
    const pm = (s.p0 + (s.p1 ?? s.p0)) / 2;
    if (pm >= 100) {
      aboveFtp += s.d;
      if (s.d <= 300) efforts++;
    }
  }

  const min = (x) => x / 60;
  const f = {
    duration: n,
    avg,
    np,
    IF,
    tss,
    kj: (P.reduce((a, x) => a + x, 0) / 100) * 0.25, // kJ at an FTP of 250 W
    band,
    seiler,
    tVo2,
    wMin,
    wSpent,
    strain,
    warmup: firstHard ?? n,
    anaerobicEfforts,
    alternations,
    lowCad,
    spin,
    efforts,
    aboveFtp,
    series: { P, W, V },
  };

  // Memberships (0..1): dose sufficiency per class, thresholds from the literature (report).
  const m = {
    recovery: ramp(-IF, -0.62, -0.56) * ramp(-(band.tempo + band.ss + band.thr + band.z5 + band.z6 + band.z7), -600, -180),
    endurance: ramp(min(band.z2), 30, 60),
    tempo: ramp(min(band.tempo), 15, 40),
    sweetspot: ramp(min(band.ss), 15, 30),
    threshold: ramp(min(band.thr), 10, 20),
    overunder: ramp(alternations, 6, 16),
    vo2max: ramp(min(tVo2), 3, 8),
    anaerobic: ramp(anaerobicEfforts, 1, 3),
    openers:
      (n <= 65 * 60 ? 1 : 0) *
      ramp(-tss, -65, -50) *
      ramp(efforts, 2, 4) *
      ramp(-min(aboveFtp), -15, -10) *
      ramp(-min(tVo2), -4, -2),
  };
  f.membership = m;
  f.primary = PRIORITY.find((c) => m[c] >= 0.5) ?? (m.recovery >= m.endurance ? 'recovery' : 'endurance');
  f.intent = [...CLASSES.map((c) => m[c]), ramp(min(lowCad), 0, 20), ramp(spin, 0, 240)];
  f.dose = classDose(f, P);
  return f;
}

/** Intensity-weighted dose per class: Σ (p/100)² dt in its band (TSS-like), or its own unit. */
function classDose(f, P) {
  const sq = (lo, hi) => {
    let a = 0;
    for (const p of P) if (p >= lo && p < hi) a += (p / 100) ** 2;
    return a / 60;
  };
  return {
    recovery: f.duration / 60,
    endurance: sq(55.5, 75.5),
    tempo: sq(75.5, 87.5),
    sweetspot: sq(87.5, 94.5),
    threshold: sq(94.5, 105.5),
    overunder: f.alternations,
    vo2max: f.tVo2 / 60,
    anaerobic: f.anaerobicEfforts,
    openers: f.efforts,
  };
}

// ───────────────────────────── Evaluation ─────────────────────────────

function cosine(a, b) {
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) {
    ab += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

/**
 * Classes that the primary class brings along by its own work (the unders of an over-under are
 * sweet spot, its overs touch VO2max; a threshold block spanning 87–98 % is partly sweet spot).
 * They count for the similarity, but losing them alone does not change the character.
 */
export const IMPLIED = {
  overunder: ['sweetspot', 'threshold', 'vo2max'],
  threshold: ['sweetspot'],
  sweetspot: ['tempo'],
  tempo: ['endurance'],
};

const gauss = (x, s) => Math.exp(-(x * x) / (2 * s * s));

/**
 * Judges a resolved workout against the nominal one. Hard checks (any failure → invalid):
 * same primary class; every nominal class (≥ 0.5) keeps ≥ 0.4; no new class reaches 0.5;
 * W′ never deeper than nominal − 10 %; heavy-domain strain at most +30 % (or +0.08);
 * IF at most +0.07; a warm-up of ≥ 5 min before the first effort at threshold.
 * Soft scores (0..1) weighted to a total.
 */
export function evaluate(sim, nom, D, D0, kind = 'intensive') {
  const fails = [];
  if (sim.primary !== nom.primary) fails.push({ code: 'class', cls: sim.primary, was: nom.primary });
  const implied = IMPLIED[nom.primary] ?? [];
  for (const c of CLASSES) {
    if (nom.membership[c] >= 0.5 && !implied.includes(c) && sim.membership[c] < 0.4)
      fails.push({ code: 'lost', cls: c });
    if (c !== 'endurance' && nom.membership[c] < 0.3 && sim.membership[c] >= 0.5)
      fails.push({ code: 'new', cls: c });
  }
  if (sim.wMin < Math.min(nom.wMin, W_PRIME) - 0.1 * W_PRIME) fails.push({ code: 'wprime' });
  if (sim.strain > Math.max(nom.strain * 1.3, nom.strain + 0.08)) fails.push({ code: 'strain' });
  if (sim.IF > nom.IF + 0.07) fails.push({ code: 'if' });
  if (sim.warmup < sim.duration && sim.warmup < 300) fails.push({ code: 'warmup' });

  const r = D / D0;
  const similarity = cosine(sim.intent, nom.intent);
  const sSim = ramp(similarity, 0.85, 1);
  // Stimulus: weighted doses of the nominal classes, against (D/D0)^0.5.
  let num = 0;
  let den = 0;
  for (const c of CLASSES) {
    const wgt = nom.membership[c] * (c === nom.primary ? 2 : 1);
    if (wgt <= 0 || nom.dose[c] <= 0) continue;
    num += wgt * Math.log(Math.max(1e-3, sim.dose[c]) / nom.dose[c]);
    den += wgt;
  }
  const q = den ? Math.exp(num / den) : 1;
  const stimTarget = kind === 'recovery' ? r : r ** STIMULUS_ELASTICITY;
  const sStim = gauss(Math.log(q / stimTarget), 0.25);
  // Load: TSS against (D/D0)^γ.
  const gamma = kind === 'intensive' ? 0.75 : 1;
  const sLoad = gauss(Math.log(sim.tss / nom.tss / r ** gamma), 0.15);
  // Intensity: IF against IF0 · (D0/D)^0.05 ("a bit more intense when shorter").
  const ifTarget = kind === 'intensive' ? nom.IF * r ** -0.05 : nom.IF * r ** -0.02;
  const sInt = gauss(sim.IF - ifTarget, 0.03);
  // Structure: share of the key work (work steps) grows a little when shorter.
  const share = (s) => s.keyShare;
  const sStruct = nom.keyShare > 0 ? gauss(Math.log(share(sim) / nom.keyShare / r ** -0.3), 0.25) : 1;
  // Feasibility margin.
  const wMargin = ramp(sim.wMin - (Math.min(nom.wMin, W_PRIME) - 0.1 * W_PRIME), 0, 0.1 * W_PRIME);
  const strainMargin = ramp(Math.max(nom.strain * 1.3, nom.strain + 0.08) - sim.strain, 0, 0.08);
  const sFeas = 0.5 + 0.25 * wMargin + 0.25 * strainMargin;

  const parts = { sim: sSim, stim: sStim, load: sLoad, int: sInt, struct: sStruct, feas: sFeas };
  const score =
    0.3 * sSim + 0.2 * sStim + 0.15 * sLoad + 0.15 * sInt + 0.1 * sStruct + 0.1 * sFeas;
  return { valid: fails.length === 0, fails, score: fails.length ? 0 : score, raw: score, parts, similarity, q };
}

/** Simulates a resolved workout and adds the key-work share. */
export function simulateResolved(res) {
  const sim = simulate(res.steps);
  const work = res.steps.filter((s) => s.work).reduce((a, s) => a + s.d, 0);
  sim.keyShare = work / sim.duration;
  sim.keyWork = work;
  return sim;
}

export function workoutKind(primary) {
  if (primary === 'recovery') return 'recovery';
  if (primary === 'endurance') return 'endurance';
  return 'intensive';
}

/** The duration grid (s) a template is tested on: 5-min steps within the class range. */
export function durationGridFor(template, primary) {
  const D0 = nominalDuration(template);
  const [lo, hi] = CLASS_RANGE[primary];
  const a = Math.max(lo * 60, Math.ceil((0.4 * D0) / 300) * 300);
  const b = Math.min(hi * 60, Math.floor((2 * D0) / 300) * 300);
  const out = new Set([D0]);
  for (let d = Math.ceil(a / 300) * 300; d <= b; d += 300) out.add(d);
  return [...out].sort((x, y) => x - y);
}

/**
 * Runs a variant over the grid. The valid range is the contiguous run around D0 where the hard
 * checks pass and the score is at least MIN_SCORE. The variant's score is the mean over the
 * whole grid (outside the range counts 0) minus a penalty for non-monotonic load.
 */
export const MIN_SCORE = 0.7;
export function runVariant(template, variant, nomSim, grid) {
  const D0 = nominalDuration(template);
  const kind = workoutKind(nomSim.primary);
  const points = grid.map((D) => {
    const res = resolve(template, D, variant);
    if (!res) return { D, ok: false, score: 0, fails: [{ code: 'nostructure' }] };
    const sim = simulateResolved(res);
    const ev = evaluate(sim, nomSim, D, D0, kind);
    return {
      D,
      ok: ev.valid && ev.score >= MIN_SCORE,
      score: ev.score,
      raw: ev.raw,
      parts: ev.parts,
      fails: ev.fails,
      tss: sim.tss,
      IF: sim.IF,
      primary: sim.primary,
      similarity: ev.similarity,
    };
  });
  const i0 = points.findIndex((p) => p.D === D0);
  let lo = i0;
  let hi = i0;
  while (lo > 0 && points[lo - 1].ok) lo--;
  while (hi < points.length - 1 && points[hi + 1].ok) hi++;
  let violations = 0;
  for (let i = lo + 1; i <= hi; i++) if (points[i].tss < points[i - 1].tss - 0.5) violations++;
  const inRange = points.map((p, i) => (i >= lo && i <= hi ? p.score : 0));
  const total = inRange.reduce((a, x) => a + x, 0) / points.length - 0.02 * violations;
  return { variant, points, range: [points[lo].D, points[hi].D], total, violations };
}

/** The variant grid the study searches. */
export function variantGrid() {
  const out = [];
  for (const alpha of [0, 0.3, 0.5, 0.7, 1])
    for (const k of [0, 0.5, 1, 1.5])
      for (const [wRep, wDur] of [
        [0.5, 2],
        [1, 1],
        [2, 0.5],
      ])
        for (const restMode of ['fixed', 'ratio'])
          for (const wDrop of [0.3, 3]) out.push({ ...DEFAULT_VARIANT, alpha, k, wRep, wDur, restMode, wDrop });
  return out;
}

/** Lower is simpler; breaks ties between variants with the same total (fixed rests, keep blocks). */
export function variantComplexity(v) {
  return (v.restMode === 'ratio' ? 1 : 0) + (v.wDrop < 1 ? 1 : 0) + (v.wRep === v.wDur ? 0 : 1);
}

export function rankVariants(runs) {
  return runs.sort(
    (a, b) =>
      Math.round((b.total - a.total) * 1e4) ||
      variantComplexity(a.variant) - variantComplexity(b.variant),
  );
}

