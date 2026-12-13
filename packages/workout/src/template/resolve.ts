// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The resolver of templates (ADR 0174), from the website's engine (docs/ideas/dynamic-workouts):
 * a template at a total length D. It enumerates the structural choices (sets, repetitions, their
 * length, optional blocks), lets the support blocks (warm-up, gaps, fillers, cool-down) absorb the
 * rest within their bounds, and takes the choice with the least cost. At the nominal length the
 * nominal choice costs 0, so the workout comes out as written. Pure and deterministic.
 */

import type {
  CompiledTemplate,
  FixedBlock,
  MainBlock,
  SupportBlock,
  TemplateBlock,
  TemplateStep,
  Variant,
} from './model.ts';

/** Exponent of the power–duration relation for sustained efforts (P ∝ t^-0.07, Riegel-type). */
export const PD_EXPONENT = 0.07;

export const DEFAULT_VARIANT: Variant = {
  alpha: 0.5, // key work follows (D/D0)^alpha; the supports absorb the rest
  k: 1, // intensity compensation: 1 = equal place on the power–duration curve
  wRep: 1, // cost of changing the number of repetitions or sets
  wDur: 1, // cost of changing the length of a repetition
  wDrop: 1, // cost of leaving out an optional block
  wKey: 20, // weight of the key-work target
  wSup: 0.5, // cost of changing support blocks
  restMode: 'fixed', // 'fixed' or 'ratio' (rest follows the rep length)
};

/** Where a resolved step stands in its block: for the cues and the structure of the workout. */
export interface StepPlace {
  readonly slot: 'step' | 'rest' | 'set-rest';
  /** The step within its repetition. */
  readonly k: number;
  /** 0-based repetition and set; for a rest between sets, `set` is the set before it. */
  readonly rep: number;
  readonly reps: number;
  readonly set: number;
  readonly sets: number;
}

/** A step of a resolved template; `p1` is always set. */
export interface ResolvedStep extends TemplateStep {
  readonly p1: number;
  readonly role: string;
  /** The block it belongs to. */
  readonly part: string;
  readonly work: boolean;
  readonly place: StepPlace;
}

/** The choice made for a block with repetitions. */
export interface BlockChoice {
  readonly id: string;
  readonly label?: string;
  readonly sets: number;
  readonly reps: number;
  readonly factor: number;
}

export interface Resolution {
  readonly D: number;
  readonly D0: number;
  readonly steps: readonly ResolvedStep[];
  readonly cost: number;
  readonly comp: number;
  readonly keyRatio: number;
  readonly choices: readonly BlockChoice[];
  readonly dropped: readonly string[];
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const roundTo = (x: number, q: number) => Math.round(x / q) * q;

function resample(values: readonly number[], n: number): number[] {
  if (n === values.length) return values.slice();
  if (n === 1) return [values[Math.floor((values.length - 1) / 2)] as number];
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * (values.length - 1);
    const j = Math.min(values.length - 2, Math.floor(x));
    const f = x - j;
    const a = values[j] as number;
    const b = values[j + 1] as number;
    out.push(Math.round(a + (b - a) * f));
  }
  return out;
}

function durationGrid(ref: number, spec: { min: number; max: number; step?: number }): number[] {
  const step = spec.step ?? (ref <= 600 ? 30 : 60);
  const set = new Set([ref]);
  for (let d = spec.min; d <= spec.max + 1e-9; d += step) set.add(Math.round(d));
  return [...set].sort((a, b) => a - b);
}

function* product<T>(lists: readonly (readonly T[])[]): Generator<T[]> {
  if (lists.length === 0) {
    yield [];
    return;
  }
  const [head, ...tail] = lists;
  for (const h of head ?? []) for (const t of product(tail)) yield [h, ...t];
}

interface MainChoice {
  readonly sets: number;
  readonly reps: number;
  readonly factor: number;
}

const blockSeconds = (b: SupportBlock | FixedBlock) => b.steps.reduce((a, s) => a + s.d, 0);

/** Nominal total duration of a template (all choices at their nominal values). */
export function nominalDuration(template: Pick<CompiledTemplate, 'blocks'>): number {
  let total = 0;
  for (const b of template.blocks) {
    total += b.kind === 'main' ? mainDuration(b, mainNominalChoice(b)) : blockSeconds(b);
  }
  return total;
}

function mainNominalChoice(b: MainBlock): MainChoice {
  return { sets: b.sets?.n ?? 1, reps: b.reps.n, factor: 1 };
}

function scaledRep(b: MainBlock, factor: number): TemplateStep[] {
  return b.rep.map((s, i) => {
    const scaled = b.dur && (b.dur.steps ? b.dur.steps.includes(i) : true);
    if (!scaled || factor === 1) return s;
    const q = s.d <= 120 ? 15 : 30;
    return { ...s, d: Math.max(q, roundTo(s.d * factor, q)) };
  });
}

function restFor(
  b: MainBlock,
  factor: number,
  restMode: Variant['restMode'],
): TemplateStep | undefined {
  if (!b.rest) return undefined;
  if (restMode !== 'ratio' || !b.restRange || factor === 1) return b.rest;
  const d = clamp(roundTo(b.rest.d * factor, 15), b.restRange[0], b.restRange[1]);
  return { ...b.rest, d };
}

function mainDuration(
  b: MainBlock,
  c: MainChoice,
  restMode: Variant['restMode'] = 'fixed',
): number {
  const rep = scaledRep(b, c.factor);
  const rest = restFor(b, c.factor, restMode);
  const repD = rep.reduce((a, s) => a + s.d, 0);
  const perSet = c.reps * repD + (rest ? rest.d * (b.restAfterLast ? c.reps : c.reps - 1) : 0);
  const setRest = b.setRest ? b.setRest.d * (c.sets - 1) : 0;
  return c.sets * perSet + setRest;
}

function mainWork(b: MainBlock, c: MainChoice): number {
  const rep = scaledRep(b, c.factor);
  const w = rep.filter((s) => s.work !== false).reduce((a, s) => a + s.d, 0);
  return c.sets * c.reps * w;
}

function mainCandidates(b: MainBlock): MainChoice[] {
  const sets: number[] = [];
  for (let n = b.sets?.min ?? 1; n <= (b.sets?.max ?? 1); n++) sets.push(n);
  const reps: number[] = [];
  for (let n = b.reps.min; n <= b.reps.max; n++) reps.push(n);
  let factors = [1];
  if (b.dur) {
    const ref = (b.rep[b.dur.steps ? (b.dur.steps[0] as number) : 0] as TemplateStep).d;
    factors = durationGrid(ref, b.dur).map((d) => d / ref);
  }
  const out: MainChoice[] = [];
  for (const s of sets)
    for (const r of reps) for (const f of factors) out.push({ sets: s, reps: r, factor: f });
  return out;
}

function resolved(
  s: TemplateStep,
  extra: Partial<ResolvedStep> & Pick<ResolvedStep, 'role' | 'part' | 'work' | 'place'>,
): ResolvedStep {
  return { ...s, p1: s.p1 ?? s.p0, ...extra };
}

/** One repetition and set of a block with a single step: support blocks and the like. */
const single = (slot: StepPlace['slot'] = 'step', k = 0): StepPlace => ({
  slot,
  k,
  rep: 0,
  reps: 1,
  set: 0,
  sets: 1,
});

/** Expands a main block for a choice into steps; `comp` multiplies work powers. */
function expandMain(
  b: MainBlock,
  c: MainChoice,
  restMode: Variant['restMode'],
  comp: number,
): ResolvedStep[] {
  const rep = scaledRep(b, c.factor);
  const rest = restFor(b, c.factor, restMode);
  const steps: ResolvedStep[] = [];
  const progression = b.progression
    ? resample(b.progression.values, b.progression.kind === 'perSet' ? c.sets : c.reps)
    : null;
  const capFor = (v0: number) => {
    let cap = v0 + (b.cap ?? 0);
    if (b.capAbs !== undefined) cap = Math.min(cap, Math.max(v0, b.capAbs));
    return cap;
  };
  const adjust = (v0: number) => {
    if (!b.compensate || comp === 1) return v0;
    const v = Math.round(v0 * comp);
    return clamp(v, v0 - (b.floor ?? 3), capFor(v0));
  };
  for (let si = 0; si < c.sets; si++) {
    for (let ri = 0; ri < c.reps; ri++) {
      const place = (slot: StepPlace['slot'], k: number): StepPlace => ({
        slot,
        k,
        rep: ri,
        reps: c.reps,
        set: si,
        sets: c.sets,
      });
      rep.forEach((s, k) => {
        let p0 = s.p0;
        let p1 = s.p1 ?? s.p0;
        if (progression && b.progression && k === (b.progression.step ?? 0)) {
          const v = progression[b.progression.kind === 'perSet' ? si : ri] as number;
          p1 = p1 - p0 + v;
          p0 = v;
        }
        if (s.work !== false) {
          p0 = adjust(p0);
          p1 = adjust(p1);
        }
        steps.push(
          resolved(s, {
            p0,
            p1,
            role: 'main',
            part: b.id,
            work: s.work !== false,
            place: place('step', k),
          }),
        );
      });
      const last = ri === c.reps - 1;
      if (rest && (!last || b.restAfterLast)) {
        steps.push(
          resolved(rest, { role: 'rest', part: b.id, work: false, place: place('rest', 0) }),
        );
      }
    }
    if (b.setRest && si < c.sets - 1) {
      steps.push(
        resolved(b.setRest, {
          role: 'rest',
          part: b.id,
          work: false,
          place: { slot: 'set-rest', k: 0, rep: c.reps - 1, reps: c.reps, set: si, sets: c.sets },
        }),
      );
    }
  }
  return steps;
}

/** The steps of a fixed block, each with its repetition (a ramp: each step its own). */
function expandFixed(b: FixedBlock): ResolvedStep[] {
  const out: ResolvedStep[] = [];
  for (let r = 0; r < b.reps; r++) {
    b.rep.forEach((s, k) => {
      const place: StepPlace = b.ramp
        ? { slot: 'step', k: 0, rep: k, reps: b.rep.length, set: 0, sets: 1 }
        : { slot: 'step', k, rep: r, reps: b.reps, set: 0, sets: 1 };
      out.push(resolved(s, { role: b.role, part: b.id, work: false, place }));
    });
  }
  return out;
}

/**
 * Splits the support time R over the support blocks: each moves in proportion to its slack
 * (towards min when shrinking, towards max when growing), so fillers with a lot of slack give
 * first and short warm-ups last. Rounded to 15 s; the last support absorbs the rest exactly.
 */
function distribute(supports: readonly SupportBlock[], R: number, sNom: number): number[] {
  if (supports.length === 0) return [];
  const delta = R - sNom;
  const slack = supports.map((b) => (delta < 0 ? b.steps[0].d - b.min : b.max - b.steps[0].d));
  const total = slack.reduce((a, x) => a + x, 0);
  const durs = supports.map((b, i) => {
    const d0 = b.steps[0].d;
    if (delta === 0 || total === 0) return d0;
    return clamp(roundTo(d0 + (delta * (slack[i] as number)) / total, 15), b.min, b.max);
  });
  // Exact fit: put the rounding residue on the block with the most room, in order.
  let residue = R - durs.reduce((a, x) => a + x, 0);
  const order = supports
    .map((_, i) => i)
    .sort((a, b) => (slack[b] as number) - (slack[a] as number) || b - a);
  for (const i of order) {
    if (residue === 0) break;
    const block = supports[i] as SupportBlock;
    const d = durs[i] as number;
    const room = residue > 0 ? block.max - d : d - block.min;
    const move = Math.sign(residue) * Math.min(Math.abs(residue), room);
    durs[i] = d + move;
    residue -= move;
  }
  return durs;
}

interface Candidate {
  readonly c: MainChoice;
  readonly dur: number;
  readonly work: number;
  readonly cost: number;
}

/**
 * Resolves a template for a total duration D (s) with a variant (strategy parameters), or null
 * when no choice gives that length.
 */
export function resolveTemplate(
  template: Pick<CompiledTemplate, 'blocks'>,
  D: number,
  variant: Partial<Variant> = {},
): Resolution | null {
  const v: Variant = { ...DEFAULT_VARIANT, ...variant };
  const D0 = nominalDuration(template);
  const mains = template.blocks.filter((b): b is MainBlock => b.kind === 'main');
  const optional = template.blocks.filter((b) => b.optional);
  const restMode = v.restMode;
  const key0 = mains
    .filter((b) => b.key !== false)
    .reduce((a, b) => a + mainWork(b, mainNominalChoice(b)), 0);
  const keyTarget = (D / D0) ** v.alpha;
  const supports0 = template.blocks.filter((b): b is SupportBlock => b.kind === 'support');
  const supportTotal0 = supports0.reduce((a, b) => a + b.steps[0].d, 0);

  const perMain: Candidate[][] = mains.map((b) => {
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

  let best:
    | {
        cost: number;
        combo: Candidate[];
        dropped: Set<string>;
        durs: number[];
        supports: SupportBlock[];
        keyRatio: number;
      }
    | undefined;
  for (const drops of product(optional.map(() => [false, true]))) {
    const dropped = new Set(optional.filter((_, i) => drops[i]).map((b) => b.id));
    const dropCost = dropped.size * v.wDrop;
    const fixed = template.blocks
      .filter((b): b is FixedBlock => b.kind === 'fixed' && !dropped.has(b.id))
      .reduce((a, b) => a + blockSeconds(b), 0);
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
        cost +=
          v.wSup *
          (d0 / Math.max(1, supportTotal0)) *
          Math.abs(Math.log(Math.max(1, durs[i] as number) / d0));
      });
      if (!best || cost < best.cost - 1e-12)
        best = { cost, combo, dropped, durs, supports, keyRatio };
    }
  }
  if (!best) return null;

  const comp = best.keyRatio > 0 ? best.keyRatio ** (-v.k * PD_EXPONENT) : 1;
  const steps: ResolvedStep[] = [];
  let mi = 0;
  for (const b of template.blocks as readonly TemplateBlock[]) {
    if (best.dropped.has(b.id)) continue;
    if (b.kind === 'main') {
      steps.push(...expandMain(b, (best.combo[mi] as Candidate).c, restMode, comp));
      mi++;
    } else if (b.kind === 'fixed') {
      steps.push(...expandFixed(b));
    } else {
      const d = best.durs[best.supports.indexOf(b)] as number;
      steps.push(
        resolved(b.steps[0], { d, role: b.role, part: b.id, work: false, place: single() }),
      );
    }
  }
  const combo = best.combo;
  return {
    D,
    D0,
    steps,
    cost: best.cost,
    comp,
    keyRatio: best.keyRatio,
    choices: mains.map((b, i) => ({
      id: b.id,
      ...(b.label === undefined ? {} : { label: b.label }),
      ...(combo[i] as Candidate).c,
    })),
    dropped: [...best.dropped],
  };
}

/**
 * The lengths a template offers: the multiples of its step within its recommended range, and its
 * nominal length; only the nominal one without a range.
 */
export function durationChoices(template: Pick<CompiledTemplate, 'blocks' | 'duration'>): number[] {
  const nominal = nominalDuration(template);
  const range = template.duration;
  if (!range) return [nominal];
  const out = new Set([nominal]);
  for (let d = Math.ceil(range.min / range.step) * range.step; d <= range.max; d += range.step)
    out.add(d);
  return [...out].sort((a, b) => a - b);
}
