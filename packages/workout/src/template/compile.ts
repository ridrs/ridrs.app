// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * ridrs workout template, versions 1 and 2 (ADR 0174, docs/formats/ridrs-workout-template-v2.md):
 * `compileTemplate` turns a file into the template the resolver works on. It never throws on
 * content: it returns the problems it found, each with its path. Fields a version does not know
 * are ignored with a warning (names starting with "x-" silently), so newer files still load.
 */

import type { WorkoutIntensity } from '@ridrs/contracts';
import type {
  Choice,
  CompiledTemplate,
  CuePlace,
  CueSpec,
  FixedBlock,
  MainBlock,
  ScriptElement,
  SupportBlock,
  SupportRole,
  TemplateBlock,
  TemplateStep,
  Variant,
} from './model.ts';
import { DEFAULT_VARIANT, nominalDuration } from './resolve.ts';
import { parseCount, parsePercent, parsePowerWithUnit, parseRange, parseTime } from './units.ts';

export const TEMPLATE_FORMAT = 'ridrs-workout-template';
export const TEMPLATE_VERSION = 2;

/** The intensities of ridrs workout v1 (`WORKOUT_INTENSITIES` of the contracts). */
const INTENSITIES: readonly WorkoutIntensity[] = [
  'warm-up',
  'active',
  'interval',
  'rest',
  'recovery',
  'cool-down',
  'other',
];

/** The flexible single-step blocks: the role and label each one gets, and its default intensity. */
const SUPPORT: Readonly<
  Record<string, { role: SupportRole; label: string; intensity?: WorkoutIntensity }>
> = {
  warmup: { role: 'warmup', label: 'warmup', intensity: 'warm-up' },
  cooldown: { role: 'cooldown', label: 'cooldown', intensity: 'cool-down' },
  easy: { role: 'gap', label: 'easy' },
  endurance: { role: 'filler', label: 'z2' },
  finish: { role: 'finish', label: 'finish' },
};
export const BLOCK_TYPES = [...Object.keys(SUPPORT), 'fixed', 'intervals', 'ramp'] as const;

/**
 * The strategy: how a template changes with the length. Readable values in the file, the
 * resolver's weights inside. Every field is optional; a missing one keeps the standard.
 *   core       0..1    how much the core (the work of the intervals) follows the length
 *   intensity  0..2    how much interval power rises when the work gets shorter
 *   prefer     "reps" | "balanced" | "length"   what an intervals block changes first
 *   rests      "fixed" | "scaled"              whether rests follow the length of a repetition
 *   optional   "early" | "normal" | "late"     when optional blocks are left out
 */
const PREFER: Readonly<Record<string, readonly [number, number]>> = {
  reps: [0.5, 2],
  balanced: [1, 1],
  length: [2, 0.5],
};
const OPTIONAL: Readonly<Record<string, number>> = { early: 0.3, normal: 1, late: 3 };
export const STRATEGY_VALUES = {
  prefer: Object.keys(PREFER),
  rests: ['fixed', 'scaled'],
  optional: Object.keys(OPTIONAL),
};

export interface TemplateProblem {
  readonly path: string;
  readonly message: string;
}

export interface CompileResult {
  readonly template: CompiledTemplate | null;
  readonly errors: readonly TemplateProblem[];
  readonly warnings: readonly TemplateProblem[];
}

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The resolver's variant → the strategy of a file (all five fields). */
export function strategyToFile(v: Variant): Raw {
  const prefer =
    Object.entries(PREFER).find(([, [r, d]]) => r === v.wRep && d === v.wDur)?.[0] ?? 'balanced';
  const optional = Object.entries(OPTIONAL).find(([, w]) => w === v.wDrop)?.[0] ?? 'normal';
  return {
    core: v.alpha,
    intensity: v.k,
    prefer,
    rests: v.restMode === 'ratio' ? 'scaled' : 'fixed',
    optional,
  };
}

const KNOWN = {
  file: [
    'format',
    'version',
    'id',
    'name',
    'description',
    'author',
    'license',
    'category',
    'subcategory',
    'tags',
    'focus',
    'sport',
    'recovery',
    'optimal',
    'duration',
    'strategy',
    'script',
    'blocks',
  ],
  strategy: ['core', 'intensity', 'prefer', 'rests', 'optional'],
  duration: ['range', 'step'],
  support: ['type', 'id', 'time', 'power', 'cadence', 'range', 'optional', 'intensity', 'cues'],
  fixed: ['type', 'id', 'steps', 'repeat', 'optional', 'label'],
  ramp: ['type', 'id', 'from', 'rise', 'every', 'count', 'intensity', 'cues', 'optional'],
  intervals: [
    'type',
    'id',
    'steps',
    'repeat',
    'repeatRange',
    'sets',
    'setsRange',
    'setRest',
    'rest',
    'restRange',
    'restAfterLast',
    'stretch',
    'stretchStep',
    'stretchSteps',
    'progression',
    'adjust',
  ],
  step: ['time', 'power', 'cadence', 'work', 'intensity', 'cues'],
  cue: ['at', 'every', 'text', 'first', 'last', 'final', 'nth', 'when', 'otherwise'],
};

/** What each version of the file knows beyond version 1. */
const V2_ONLY = new Set([
  'description',
  'subcategory',
  'tags',
  'focus',
  'sport',
  'duration',
  'script',
  'intensity',
  'cues',
  'from',
  'rise',
  'every',
  'count',
]);

const slug = (s: string) =>
  String(s)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w]+/g, '-')
    .replace(/^-|-$/g, '') || 'workout';

/** A file (object or JSON text) → the template, or null with the errors. */
export function compileTemplate(input: unknown): CompileResult {
  const errors: TemplateProblem[] = [];
  const warnings: TemplateProblem[] = [];
  const err = (path: string, message: string) => errors.push({ path, message });
  let file: unknown = input;
  if (typeof input === 'string') {
    try {
      file = JSON.parse(input);
    } catch (e) {
      return {
        template: null,
        errors: [{ path: '', message: `not valid JSON: ${(e as Error).message}` }],
        warnings,
      };
    }
  }
  if (!isObject(file))
    return {
      template: null,
      errors: [{ path: '', message: 'a template is a JSON object' }],
      warnings,
    };
  const version = file.version === undefined ? 1 : file.version;
  const v2 = typeof version === 'number' && version >= 2;
  const unknown = (obj: Raw, known: readonly string[], path: string, versioned = true) => {
    for (const k of Object.keys(obj)) {
      if (k.startsWith('x-')) continue;
      if (!known.includes(k) || (versioned && !v2 && V2_ONLY.has(k))) {
        warnings.push({ path: path ? `${path}.${k}` : k, message: 'unknown field, ignored' });
      }
    }
  };
  /** A field of version 2: ignored in a file of version 1. */
  const v2Field = (obj: Raw, key: string): unknown => (v2 ? obj[key] : undefined);

  unknown(file, KNOWN.file, '');
  if (file.format !== undefined && file.format !== TEMPLATE_FORMAT)
    err('format', `must be "${TEMPLATE_FORMAT}"`);
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1)
    err('version', 'a whole number, 1 or 2');
  else if (version > TEMPLATE_VERSION) {
    warnings.push({
      path: 'version',
      message: `version ${version} is newer than ${TEMPLATE_VERSION}; unknown fields are ignored`,
    });
  }
  if (typeof file.name !== 'string' || !file.name.trim()) err('name', 'a name is needed');
  if (!Array.isArray(file.blocks) || file.blocks.length === 0)
    err('blocks', 'a list of blocks is needed');

  const intensityOf = (value: unknown, path: string): WorkoutIntensity | undefined => {
    if (value === undefined) return undefined;
    if (INTENSITIES.includes(value as WorkoutIntensity)) return value as WorkoutIntensity;
    err(path, `one of ${INTENSITIES.join(', ')}`);
    return undefined;
  };

  const placeOf = (value: unknown, path: string): CuePlace => {
    if (value === undefined || value === 0 || value === 'start')
      return { kind: 'start', seconds: 0 };
    const text = String(value).trim();
    const share = /^(\d+(?:\.\d+)?)\s*%$/.exec(text);
    if (share) {
      const s = Number(share[1]) / 100;
      if (s >= 0 && s < 1) return { kind: 'share', share: s };
    }
    const end = /^end(?:\s*-\s*(.+))?$/.exec(text);
    if (end) {
      const seconds = end[1] === undefined ? 0 : parseTime(end[1]);
      if (Number.isFinite(seconds)) return { kind: 'end', seconds };
    } else {
      const seconds = parseTime(value);
      if (Number.isFinite(seconds)) return { kind: 'start', seconds };
    }
    err(path, 'a place like "45s", "end-15s" or "50%"');
    return { kind: 'start', seconds: 0 };
  };

  const cuesOf = (value: unknown, path: string): CueSpec[] | undefined => {
    if (value === undefined) return undefined;
    if (!Array.isArray(value)) {
      err(path, 'a list of cues');
      return undefined;
    }
    return value.map((cue, i) => {
      const at = `${path}[${i}]`;
      if (!isObject(cue)) {
        err(at, 'a cue is an object with a text');
        return { at: { kind: 'start', seconds: 0 } };
      }
      unknown(cue, KNOWN.cue, at);
      const texts: Record<string, string> = {};
      for (const key of ['text', 'first', 'last', 'final', 'otherwise'] as const) {
        const t = cue[key];
        if (t === undefined) continue;
        if (typeof t === 'string' && t.trim()) texts[key] = t;
        else err(`${at}.${key}`, 'a text');
      }
      let nth: Record<string, string> | undefined;
      if (cue.nth !== undefined) {
        if (
          isObject(cue.nth) &&
          Object.entries(cue.nth).every(([k, t]) => /^[1-9]\d*$/.test(k) && typeof t === 'string')
        ) {
          nth = cue.nth as Record<string, string>;
        } else err(`${at}.nth`, 'texts by the number of the repetition, like { "2": "…" }');
      }
      if (!texts.text && !texts.first && !texts.last && !texts.final && !nth && !texts.otherwise) {
        err(at, 'a cue needs a text, or one of first, last, final, nth');
      }
      let every: number | undefined;
      if (cue.every !== undefined) {
        every = parseTime(cue.every);
        if (!Number.isFinite(every)) err(`${at}.every`, 'a time like "20m"');
      }
      if (cue.when !== undefined && typeof cue.when !== 'string')
        err(`${at}.when`, 'the id of a block');
      return {
        at: placeOf(cue.at, `${at}.at`),
        ...(every === undefined ? {} : { every }),
        ...texts,
        ...(nth ? { nth } : {}),
        ...(typeof cue.when === 'string' ? { when: cue.when } : {}),
      };
    });
  };

  const step = (
    s: unknown,
    path: string,
    { work = true, check = true } = {},
  ): TemplateStep | null => {
    if (!isObject(s)) {
      err(path, 'a step is an object with time and power');
      return null;
    }
    if (check) unknown(s, KNOWN.step, path);
    const d = parseTime(s.time);
    if (!Number.isFinite(d)) err(`${path}.time`, 'a time like "45s", "12m" or "1h30m"');
    const power = parsePowerWithUnit(s.power);
    const p = power && (v2 || power.unit === 'percent-ftp') ? power : null;
    if (!p)
      err(
        `${path}.power`,
        v2
          ? 'a power like "90%", "100w" or a ramp "50%..75%"'
          : 'a power like "90%" or a ramp "50%..75%"',
      );
    const cadence: { cad?: number; cadLo?: number; cadHi?: number } = {};
    if (s.cadence !== undefined) {
      const c = String(s.cadence).split('..').map(Number);
      const [lo, hi] = c as [number, number | undefined];
      if (c.length === 1 && lo > 0) cadence.cad = lo;
      else if (c.length === 2 && hi !== undefined && lo > 0 && lo <= hi) {
        cadence.cadLo = lo;
        cadence.cadHi = hi;
      } else err(`${path}.cadence`, 'a cadence like "90" or a band "85..95"');
    }
    const intensity = intensityOf(v2Field(s, 'intensity'), `${path}.intensity`);
    const cues = cuesOf(v2Field(s, 'cues'), `${path}.cues`);
    return {
      d,
      p0: p?.values[0] ?? Number.NaN,
      ...(p?.values.length === 2 ? { p1: p.values[1] as number } : {}),
      unit: p?.unit ?? 'percent-ftp',
      ...cadence,
      ...(s.work === false || !work ? { work: false } : {}),
      ...(intensity ? { intensity } : {}),
      ...(cues ? { cues } : {}),
    };
  };

  const choice = (n: unknown, range: unknown, path: string, name: string): Choice => {
    const v = n === undefined ? 1 : parseCount(n);
    if (!Number.isFinite(v)) err(`${path}.${name}`, 'a whole number');
    const r: [number, number] | null = range === undefined ? [v, v] : parseRange(range, parseCount);
    if (!r) err(`${path}.${name}Range`, 'a range like "2..5"');
    else if (v < r[0] || v > r[1]) err(`${path}.${name}Range`, `the range must contain ${name}`);
    return { n: v, min: r?.[0] ?? v, max: r?.[1] ?? v };
  };

  const intervals = (b: Raw, path: string, id: string): MainBlock => {
    unknown(b, KNOWN.intervals, path);
    const rep = (Array.isArray(b.steps) ? b.steps : []).map((s, j) =>
      step(s, `${path}.steps[${j}]`),
    );
    if (!rep.length) err(`${path}.steps`, 'a list of steps is needed');
    const steps = rep.filter((s): s is TemplateStep => s !== null);
    let out: MainBlock = {
      kind: 'main',
      id,
      reps: choice(b.repeat, b.repeatRange, path, 'repeat'),
      rep: steps,
      compensate: false,
    };
    if (b.sets !== undefined || b.setsRange !== undefined)
      out = { ...out, sets: choice(b.sets, b.setsRange, path, 'sets') };
    if (b.setRest !== undefined) {
      const setRest = step(b.setRest, `${path}.setRest`, { work: false });
      if (setRest) out = { ...out, setRest };
    }
    if (b.rest !== undefined) {
      const rest = step(b.rest, `${path}.rest`, { work: false });
      if (rest) out = { ...out, rest, restAfterLast: b.restAfterLast !== false };
      if (b.restRange !== undefined) {
        const r = parseRange(b.restRange, parseTime);
        if (!r) err(`${path}.restRange`, 'a range like "2m..5m"');
        else out = { ...out, restRange: r };
      }
    }
    if (b.stretch !== undefined) {
      const r = parseRange(b.stretch, parseTime);
      const which = b.stretchSteps ?? null;
      const valid =
        which === null ||
        (Array.isArray(which) &&
          which.every((k) => Number.isInteger(k) && k >= 0 && k < rep.length));
      if (!valid) err(`${path}.stretchSteps`, 'a list of step numbers, starting at 0');
      const ref = steps[valid && which ? (which[0] as number) : 0];
      if (!r)
        err(
          `${path}.stretch`,
          'a range like "8m..20m" for the length of the (first stretching) step',
        );
      else if (ref && (ref.d < r[0] || ref.d > r[1]))
        err(`${path}.stretch`, 'the range must contain the step’s time');
      if (r) {
        let st: number | undefined;
        if (b.stretchStep !== undefined) {
          st = parseTime(b.stretchStep);
          if (!Number.isFinite(st)) err(`${path}.stretchStep`, 'a time like "30s"');
        }
        out = {
          ...out,
          dur: {
            min: r[0],
            max: r[1],
            ...(valid && which ? { steps: which as number[] } : {}),
            ...(st !== undefined && Number.isFinite(st) ? { step: st } : {}),
          },
        };
      }
    }
    if (b.progression !== undefined) {
      const pr = isObject(b.progression) ? b.progression : {};
      const values = Array.isArray(pr.power)
        ? pr.power.map((v) => parsePowerWithUnit(v)?.values[0] ?? Number.NaN)
        : [];
      if (!['rep', 'set'].includes(pr.per as string))
        err(`${path}.progression.per`, '"rep" or "set"');
      if (values.length < 2 || values.some((v) => !Number.isFinite(v)))
        err(`${path}.progression.power`, 'a list of powers like ["88%", "94%"]');
      out = {
        ...out,
        progression: {
          kind: pr.per === 'set' ? 'perSet' : 'perRep',
          values,
          ...(typeof pr.step === 'number' ? { step: pr.step } : {}),
        },
      };
    }
    if (b.adjust !== undefined && b.adjust !== false) {
      const a = isObject(b.adjust) ? b.adjust : {};
      const up = a.up === undefined ? 0 : parsePercent(a.up);
      const down = a.down === undefined ? 3 : parsePercent(a.down);
      const max = a.max === undefined ? undefined : parsePercent(a.max);
      if (
        !Number.isFinite(up) ||
        !Number.isFinite(down) ||
        (max !== undefined && !Number.isFinite(max))
      ) {
        err(`${path}.adjust`, 'up, down and max like "4%"');
      }
      out = {
        ...out,
        compensate: true,
        cap: up,
        floor: down,
        ...(max === undefined ? {} : { capAbs: max }),
      };
    }
    return out;
  };

  const ramp = (b: Raw, path: string, id: string): FixedBlock => {
    unknown(b, KNOWN.ramp, path);
    const from = parsePowerWithUnit(b.from);
    const rise = parsePowerWithUnit(b.rise);
    const every = parseTime(b.every);
    const count = parseCount(b.count);
    if (from?.values.length !== 1) err(`${path}.from`, 'a power like "100w"');
    if (rise?.values.length !== 1 || (from && rise.unit !== from.unit))
      err(`${path}.rise`, 'a power in the unit of from, like "20w"');
    if (!Number.isFinite(every)) err(`${path}.every`, 'a time like "1m"');
    if (!Number.isFinite(count) || count < 2)
      err(`${path}.count`, 'a whole number of steps, 2 or more');
    const intensity = intensityOf(b.intensity, `${path}.intensity`);
    const cues = cuesOf(b.cues, `${path}.cues`);
    const start = from?.values[0] ?? 0;
    const by = rise?.values[0] ?? 0;
    const steps: TemplateStep[] = Array.from(
      { length: Number.isFinite(count) ? count : 0 },
      (_, i) => ({
        d: every,
        p0: start + i * by,
        unit: from?.unit ?? 'watts',
        work: false,
        ...(intensity ? { intensity } : {}),
        ...(cues ? { cues } : {}),
      }),
    );
    return {
      kind: 'fixed',
      id,
      role: 'activation',
      label: 'ramp',
      rep: steps,
      reps: 1,
      steps,
      ramp: true,
      ...(b.optional ? { optional: true } : {}),
    };
  };

  const blocks: TemplateBlock[] = [];
  (Array.isArray(file.blocks) ? file.blocks : []).forEach((b: unknown, i: number) => {
    const path = `blocks[${i}]`;
    if (!isObject(b)) {
      err(path, 'a block is an object with a type');
      return;
    }
    const id = typeof b.id === 'string' && b.id ? b.id : `${String(b.type ?? 'block')}${i + 1}`;
    const support = typeof b.type === 'string' ? SUPPORT[b.type] : undefined;
    if (support) {
      unknown(b, KNOWN.support, path);
      const s = step({ ...b, cues: v2Field(b, 'cues'), intensity: v2Field(b, 'intensity') }, path, {
        work: false,
        check: false,
      });
      const range: [number, number] | null =
        b.range === undefined ? [s?.d ?? 0, s?.d ?? 0] : parseRange(b.range, parseTime);
      if (!range) err(`${path}.range`, 'a range like "5m..20m"');
      else if (s && (s.d < range[0] || s.d > range[1]))
        err(`${path}.range`, 'the range must contain the time');
      if (!s) return;
      const { work: _work, ...plain } = s;
      const st: TemplateStep =
        plain.intensity || !support.intensity ? plain : { ...plain, intensity: support.intensity };
      const block: SupportBlock = {
        kind: 'support',
        id,
        role: support.role,
        label: support.label,
        steps: [st],
        min: range?.[0] ?? s.d,
        max: range?.[1] ?? s.d,
        ...(b.optional ? { optional: true } : {}),
      };
      blocks.push(block);
      return;
    }
    if (b.type === 'fixed') {
      unknown(b, KNOWN.fixed, path);
      const rep = (Array.isArray(b.steps) ? b.steps : []).map((s, j) =>
        step(s, `${path}.steps[${j}]`),
      );
      if (!rep.length) err(`${path}.steps`, 'a list of steps is needed');
      const n = b.repeat === undefined ? 1 : parseCount(b.repeat);
      if (!Number.isFinite(n)) err(`${path}.repeat`, 'a whole number');
      const one = rep.filter((s): s is TemplateStep => s !== null);
      const reps = Number.isFinite(n) ? n : 1;
      const all: TemplateStep[] = [];
      for (let k = 0; k < reps; k++) all.push(...one);
      blocks.push({
        kind: 'fixed',
        id,
        role: 'activation',
        label: typeof b.label === 'string' ? b.label : 'activation',
        rep: one,
        reps,
        steps: all,
        ...(b.optional ? { optional: true } : {}),
      });
      return;
    }
    if (b.type === 'intervals') {
      blocks.push(intervals(b, path, id));
      return;
    }
    if (b.type === 'ramp' && v2) {
      blocks.push(ramp(b, path, id));
      return;
    }
    err(`${path}.type`, `one of ${BLOCK_TYPES.filter((t) => v2 || t !== 'ramp').join(', ')}`);
  });

  const ids = new Set<string>();
  blocks.forEach((b, i) => {
    if (ids.has(b.id)) err(`blocks[${i}].id`, `the id "${b.id}" is used twice`);
    ids.add(b.id);
  });
  // A cue about another block names one that is there.
  const cueBlocks = (cues: readonly CueSpec[] | undefined) =>
    (cues ?? []).flatMap((c) => (c.when ? [c.when] : []));
  for (const b of blocks) {
    const steps =
      b.kind === 'main'
        ? [...b.rep, ...(b.rest ? [b.rest] : []), ...(b.setRest ? [b.setRest] : [])]
        : b.kind === 'fixed'
          ? b.rep
          : b.steps;
    for (const when of steps.flatMap((s) => cueBlocks(s.cues))) {
      if (!ids.has(when))
        err(`blocks.${b.id}`, `a cue names the block "${when}", which the template does not have`);
    }
  }

  const strategy = strategyOf(file.strategy, err, (s) =>
    unknown(s, KNOWN.strategy, 'strategy', false),
  );
  const recovery = file.recovery ?? 2;
  if (![1, 2, 3].includes(recovery as number))
    err('recovery', '1 (about 24 h), 2 (24–48 h) or 3 (48 h or more)');
  if (file.optimal !== undefined && file.optimal !== 'protocol')
    err('optimal', '"protocol", or leave it out');

  const sport = v2Field(file, 'sport') ?? 'virtual-ride';
  if (sport !== 'ride' && sport !== 'virtual-ride') err('sport', '"ride" or "virtual-ride"');
  for (const key of ['description', 'subcategory', 'focus'] as const) {
    const value = v2Field(file, key);
    if (value !== undefined && typeof value !== 'string') err(key, 'a text');
  }
  const tags = v2Field(file, 'tags');
  if (tags !== undefined && !(Array.isArray(tags) && tags.every((t) => typeof t === 'string')))
    err('tags', 'a list of texts');

  let duration: CompiledTemplate['duration'];
  const d = v2Field(file, 'duration');
  if (d !== undefined) {
    if (!isObject(d)) err('duration', 'an object with range and step');
    else {
      unknown(d, KNOWN.duration, 'duration');
      const range = parseRange(d.range, parseTime);
      const stepSeconds = d.step === undefined ? 300 : parseTime(d.step);
      if (!range) err('duration.range', 'a range like "45m..2h"');
      if (!Number.isFinite(stepSeconds)) err('duration.step', 'a time like "5m"');
      if (range && Number.isFinite(stepSeconds))
        duration = { min: range[0], max: range[1], step: stepSeconds };
    }
  }

  let script: ScriptElement[] | undefined;
  const sc = v2Field(file, 'script');
  if (sc !== undefined) {
    if (!Array.isArray(sc)) err('script', 'a list of script elements');
    else {
      script = sc.map((element, i) => {
        const path = `script[${i}]`;
        if (!isObject(element) || element.kind !== 'ftp-ramp') {
          err(`${path}.kind`, '"ftp-ramp"');
          return { kind: 'ftp-ramp', block: '' };
        }
        const block = blocks.find((b) => b.id === element.block);
        if (!block) err(`${path}.block`, 'script-block-missing: the id of a block of the template');
        else if (block.kind !== 'fixed' || !block.ramp)
          err(`${path}.block`, 'an FTP ramp runs on a block of type "ramp"');
        else if (
          block.rep.length < 5 ||
          (block.rep[0]?.d ?? 0) < 30 ||
          (block.rep[0]?.d ?? 0) > 180 ||
          block.rep[0]?.unit !== 'watts'
        ) {
          err(
            `${path}.block`,
            'test-ramp-missing: an FTP ramp has at least five steps of 30 s to 3 min in watts',
          );
        }
        return { kind: 'ftp-ramp', block: String(element.block) };
      });
    }
  }

  if (errors.length) return { template: null, errors, warnings };
  const nominal = nominalDuration({ blocks });
  if (duration && (nominal < duration.min || nominal > duration.max)) {
    err(
      'duration.range',
      `the range must contain the usual length, ${Math.round(nominal / 60)} min`,
    );
    return { template: null, errors, warnings };
  }
  const meta = (key: string) => {
    const value =
      key === 'description' || key === 'subcategory' || key === 'focus'
        ? v2Field(file, key)
        : file[key];
    return typeof value === 'string' && value ? { [key]: value } : {};
  };
  return {
    template: {
      version: version as number,
      id: typeof file.id === 'string' && file.id ? file.id : slug(String(file.name)),
      name: String(file.name),
      ...meta('description'),
      ...meta('author'),
      ...meta('license'),
      category: typeof file.category === 'string' ? file.category : '',
      ...meta('subcategory'),
      ...(Array.isArray(tags) ? { tags: tags as string[] } : {}),
      ...meta('focus'),
      sport: sport as CompiledTemplate['sport'],
      recovery: recovery as number,
      ...(file.optimal === 'protocol' ? { optimal: 'protocol' as const } : {}),
      strategy,
      ...(duration ? { duration } : {}),
      ...(script ? { script } : {}),
      blocks,
    },
    errors,
    warnings,
  };
}

/** A strategy of the file → the resolver's variant; problems go to err(path, message). */
function strategyOf(
  s: unknown,
  err: (path: string, message: string) => void,
  check: (s: Raw) => void,
): Variant {
  const v: { -readonly [K in keyof Variant]: Variant[K] } = { ...DEFAULT_VARIANT };
  if (s === undefined) return v;
  if (!isObject(s)) {
    err('strategy', 'an object with core, intensity, prefer, rests and optional');
    return v;
  }
  check(s);
  if (s.core !== undefined) {
    if (typeof s.core === 'number' && s.core >= 0 && s.core <= 1) v.alpha = s.core;
    else err('strategy.core', 'a number from 0 to 1');
  }
  if (s.intensity !== undefined) {
    if (typeof s.intensity === 'number' && s.intensity >= 0 && s.intensity <= 2) v.k = s.intensity;
    else err('strategy.intensity', 'a number from 0 to 2');
  }
  if (s.prefer !== undefined) {
    const p = PREFER[s.prefer as string];
    if (p) [v.wRep, v.wDur] = p;
    else err('strategy.prefer', '"reps", "balanced" or "length"');
  }
  if (s.rests !== undefined) {
    if (s.rests === 'fixed' || s.rests === 'scaled')
      v.restMode = s.rests === 'scaled' ? 'ratio' : 'fixed';
    else err('strategy.rests', '"fixed" or "scaled"');
  }
  if (s.optional !== undefined) {
    const o = OPTIONAL[s.optional as string];
    if (o !== undefined) v.wDrop = o;
    else err('strategy.optional', '"early", "normal" or "late"');
  }
  return v;
}
