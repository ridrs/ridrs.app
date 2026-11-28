// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Dynamic workout templates: resolver, load simulator, intent classifier and evaluation.
// Pure functions without imports and without texts, so the same file runs in Node (the study in
// docs/ideas/dynamic-workouts/ and the tests) and in the browser. Results carry codes; the page
// translates them. Powers are integer percent of FTP; durations are seconds.

// ───────────────────────────── Model constants ─────────────────────────────

/** W′ in FTP·seconds: 80 s of 2×FTP ≈ 20 kJ at an FTP of 250 W (typical 15–25 kJ). CP ≈ FTP. */
export const W_PRIME = 80;
/** Exponent of the power–duration relation for sustained efforts (P ∝ t^-0.07, Riegel-type). */
export const PD_EXPONENT = 0.07;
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
const roundTo = (x, q) => Math.round(x / q) * q;

function cloneStep(s, extra) {
  return { ...s, p1: s.p1 ?? s.p0, ...extra };
}

/** Resamples a nominal value list onto n positions (piecewise linear over the normalised index). */
function resample(values, n) {
  if (n === values.length) return values.slice();
  if (n === 1) return [values[Math.floor((values.length - 1) / 2)]];
  const out = [];
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * (values.length - 1);
    const j = Math.min(values.length - 2, Math.floor(x));
    const f = x - j;
    out.push(Math.round(values[j] + (values[j + 1] - values[j]) * f));
  }
  return out;
}

function durationGrid(ref, spec) {
  const step = spec.step ?? (ref <= 600 ? 30 : 60);
  const set = new Set([ref]);
  for (let d = spec.min; d <= spec.max + 1e-9; d += step) set.add(Math.round(d));
  return [...set].sort((a, b) => a - b);
}

function* product(lists) {
  if (lists.length === 0) {
    yield [];
    return;
  }
  const [head, ...tail] = lists;
  for (const h of head) for (const t of product(tail)) yield [h, ...t];
}

// ───────────────────────────── Templates ─────────────────────────────

/** Nominal total duration of a template (all choices at their nominal values). */
export function nominalDuration(template) {
  let total = 0;
  for (const b of template.blocks) {
    if (b.kind === 'main') total += mainDuration(b, mainNominalChoice(b));
    else total += b.steps.reduce((a, s) => a + s.d, 0);
  }
  return total;
}

function mainNominalChoice(b) {
  return {
    sets: b.sets?.n ?? 1,
    reps: b.reps.n,
    ref: b.dur ? b.rep[b.dur.step0 ?? b.dur.ref ?? 0].d : null,
    factor: 1,
  };
}

function scaledRep(b, factor) {
  return b.rep.map((s, i) => {
    const scal = b.dur && (b.dur.steps ? b.dur.steps.includes(i) : true);
    if (!scal || factor === 1) return s;
    const q = s.d <= 120 ? 15 : 30;
    return { ...s, d: Math.max(q, roundTo(s.d * factor, q)) };
  });
}

function restFor(b, factor, restMode) {
  if (!b.rest) return null;
  if (restMode !== 'ratio' || !b.restRange || factor === 1) return b.rest;
  const d = clamp(roundTo(b.rest.d * factor, 15), b.restRange[0], b.restRange[1]);
  return { ...b.rest, d };
}

function mainDuration(b, c, restMode = 'fixed') {
  const rep = scaledRep(b, c.factor);
  const rest = restFor(b, c.factor, restMode);
  const repD = rep.reduce((a, s) => a + s.d, 0);
  const perSet = c.reps * repD + (rest ? rest.d * (b.restAfterLast ? c.reps : c.reps - 1) : 0);
  const setRest = b.setRest ? b.setRest.d * (c.sets - 1) : 0;
  return c.sets * perSet + setRest;
}

function mainWork(b, c) {
  const rep = scaledRep(b, c.factor);
  const w = rep.filter((s) => s.work !== false).reduce((a, s) => a + s.d, 0);
  return c.sets * c.reps * w;
}

function mainCandidates(b) {
  const sets = [];
  for (let n = b.sets?.min ?? 1; n <= (b.sets?.max ?? 1); n++) sets.push(n);
  const reps = [];
  for (let n = b.reps.min; n <= b.reps.max; n++) reps.push(n);
  let factors = [1];
  if (b.dur) {
    const refIdx = b.dur.steps ? b.dur.steps[0] : 0;
    const ref = b.rep[refIdx].d;
    factors = durationGrid(ref, b.dur).map((d) => d / ref);
  }
  const out = [];
  for (const s of sets) for (const r of reps) for (const f of factors) out.push({ sets: s, reps: r, factor: f });
  return out;
}

/** Expands a main block for a choice into steps; `comp` multiplies work powers. */
function expandMain(b, c, restMode, comp) {
  const rep = scaledRep(b, c.factor);
  const rest = restFor(b, c.factor, restMode);
  const steps = [];
  const progression = b.progression ? resample(b.progression.values, b.progression.kind === 'perSet' ? c.sets : c.reps) : null;
  const capFor = (v0) => {
    let cap = v0 + (b.cap ?? 0);
    if (b.capAbs !== undefined) cap = Math.min(cap, Math.max(v0, b.capAbs));
    return cap;
  };
  const adjust = (v0) => {
    if (!b.compensate || comp === 1) return v0;
    const v = Math.round(v0 * comp);
    return clamp(v, v0 - (b.floor ?? 3), capFor(v0));
  };
  for (let si = 0; si < c.sets; si++) {
    for (let ri = 0; ri < c.reps; ri++) {
      rep.forEach((s, k) => {
        let p0 = s.p0;
        let p1 = s.p1 ?? s.p0;
        if (progression && k === (b.progression.step ?? 0)) {
          const v = progression[b.progression.kind === 'perSet' ? si : ri];
          p1 = p1 - p0 + v;
          p0 = v;
        }
        if (s.work !== false) {
          p0 = adjust(p0);
          p1 = adjust(p1);
        }
        steps.push(cloneStep(s, { p0, p1, role: 'main', part: b.id, work: s.work !== false }));
      });
      const last = ri === c.reps - 1;
      if (rest && (!last || b.restAfterLast)) steps.push(cloneStep(rest, { role: 'rest', part: b.id, work: false }));
    }
    if (b.setRest && si < c.sets - 1) steps.push(cloneStep(b.setRest, { role: 'rest', part: b.id, work: false }));
  }
  return steps;
}

/**
 * Resolves a template for a total duration D (s) with a variant (strategy parameters).
 * Enumerates the structural choices (sets, reps, rep length, optional blocks), lets the support
 * blocks (warm-up, gaps, fillers, cool-down) absorb the remainder within their bounds, and picks
 * the choice with the least cost. At the nominal duration the nominal choice costs 0, so the
 * library workout comes out unchanged.
 */
export function resolve(template, D, variant) {
  const v = { ...DEFAULT_VARIANT, ...variant };
  const D0 = nominalDuration(template);
  const mains = template.blocks.filter((b) => b.kind === 'main');
  const optional = template.blocks.filter((b) => b.optional);
  const restMode = v.restMode;
  const key0 = mains.filter((b) => b.key !== false).reduce((a, b) => a + mainWork(b, mainNominalChoice(b)), 0);
  const keyTarget = (D / D0) ** v.alpha;
  const supports0 = template.blocks.filter((b) => b.kind === 'support');
  const supportTotal0 = supports0.reduce((a, b) => a + b.steps[0].d, 0);

  const perMain = mains.map((b) => {
    const nom = mainNominalChoice(b);
    return mainCandidates(b).map((c) => ({
      c,
      dur: mainDuration(b, c, restMode),
      work: b.key === false ? 0 : mainWork(b, c),
      cost:
        v.wRep * Math.abs(Math.log(c.reps / nom.reps)) +
        v.wRep * Math.abs(Math.log(c.sets / nom.sets)) +
        v.wDur * Math.abs(Math.log(c.factor)),
    }));
  });

  let best = null;
  const dropSets = [...product(optional.map(() => [false, true]))];
  for (const drops of dropSets) {
    const dropped = new Set(optional.filter((_, i) => drops[i]).map((b) => b.id));
    const dropCost = dropped.size * v.wDrop;
    const fixed = template.blocks
      .filter((b) => b.kind === 'fixed' && !dropped.has(b.id))
      .reduce((a, b) => a + b.steps.reduce((x, s) => x + s.d, 0), 0);
    const supports = supports0.filter((b) => !dropped.has(b.id));
    const sNom = supports.reduce((a, b) => a + b.steps[0].d, 0);
    const sMin = supports.reduce((a, b) => a + b.min, 0);
    const sMax = supports.reduce((a, b) => a + b.max, 0);
    for (const combo of product(perMain)) {
      const mainD = combo.reduce((a, x) => a + x.dur, 0);
      const R = D - fixed - mainD;
      if (R < sMin - 1e-9 || R > sMax + 1e-9) continue;
      const work = combo.reduce((a, x) => a + x.work, 0);
      const keyRatio = key0 > 0 ? work / key0 : 1;
      let cost = dropCost + combo.reduce((a, x) => a + x.cost, 0);
      if (key0 > 0) cost += v.wKey * Math.log(keyRatio / keyTarget) ** 2;
      // Support deviation, weighted by the nominal share of each support block.
      const durs = distribute(supports, R, sNom);
      supports.forEach((b, i) => {
        const d0 = b.steps[0].d;
        cost += v.wSup * (d0 / Math.max(1, supportTotal0)) * Math.abs(Math.log(Math.max(1, durs[i]) / d0));
      });
      if (!best || cost < best.cost - 1e-12) best = { cost, combo, dropped, durs, supports, keyRatio };
    }
  }
  if (!best) return null;

  const comp = best.keyRatio > 0 ? best.keyRatio ** (-v.k * PD_EXPONENT) : 1;
  const steps = [];
  let mi = 0;
  for (const b of template.blocks) {
    if (best.dropped.has(b.id)) continue;
    if (b.kind === 'main') {
      steps.push(...expandMain(b, best.combo[mi].c, restMode, comp));
      mi++;
    } else if (b.kind === 'fixed') {
      for (const s of b.steps) steps.push(cloneStep(s, { role: b.role, part: b.id, work: false }));
    } else {
      const d = best.durs[best.supports.indexOf(b)];
      steps.push(cloneStep(b.steps[0], { d, role: b.role, part: b.id, work: false }));
    }
  }
  return {
    D,
    D0,
    steps,
    cost: best.cost,
    comp,
    keyRatio: best.keyRatio,
    choices: mains.map((b, i) => ({ id: b.id, label: b.label, ...best.combo[i].c })),
    dropped: [...best.dropped],
  };
}

/**
 * Splits the support time R over the support blocks: each moves in proportion to its slack
 * (towards min when shrinking, towards max when growing), so fillers with a lot of slack give
 * first and short warm-ups last. Rounded to 15 s; the last support absorbs the rest exactly.
 */
function distribute(supports, R, sNom) {
  if (supports.length === 0) return [];
  const delta = R - sNom;
  const slack = supports.map((b) => (delta < 0 ? b.steps[0].d - b.min : b.max - b.steps[0].d));
  const total = slack.reduce((a, x) => a + x, 0);
  const durs = supports.map((b, i) => {
    const d0 = b.steps[0].d;
    if (delta === 0 || total === 0) return d0;
    return clamp(roundTo(d0 + (delta * slack[i]) / total, 15), b.min, b.max);
  });
  // Exact fit: put the rounding residue on the block with the most room, in order.
  let residue = R - durs.reduce((a, x) => a + x, 0);
  const order = supports.map((_, i) => i).sort((a, b) => slack[b] - slack[a] || b - a);
  for (const i of order) {
    if (residue === 0) break;
    const room = residue > 0 ? supports[i].max - durs[i] : durs[i] - supports[i].min;
    const move = Math.sign(residue) * Math.min(Math.abs(residue), room);
    durs[i] += move;
    residue -= move;
  }
  return durs;
}

export const DEFAULT_VARIANT = {
  alpha: 0.5, // key work follows (D/D0)^alpha; the supports absorb the rest
  k: 1, // intensity compensation: 1 = equal place on the power–duration curve
  wRep: 1, // cost of changing the number of repetitions or sets
  wDur: 1, // cost of changing the length of a repetition
  wDrop: 1, // cost of leaving out an optional block
  wKey: 20, // weight of the key-work target
  wSup: 0.5, // cost of changing support blocks
  restMode: 'fixed', // 'fixed' or 'ratio' (rest follows the rep length)
};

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

