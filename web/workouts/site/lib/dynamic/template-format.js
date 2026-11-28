// SPDX-License-Identifier: AGPL-3.0-or-later
// ridrs workout template v1: the file format of dynamic workouts (documented on the site under #format).
// A template is JSON with readable units: durations "45s", "12m", "1h30m" (or seconds), power "90%" or a ramp
// "50%..75%", cadence "90" or a band "85..95", ranges "8m..20m" or "2..5". Fields this version does not know are
// ignored (names starting with "x-" are reserved for extensions), so newer files still load.
// compileTemplate() turns a file into the template the engine resolves (engine.js); it never throws on content,
// it returns the problems it found with their path.

import { DEFAULT_VARIANT } from './engine.js';

export const FORMAT = 'ridrs-workout-template';
export const VERSION = 1;

/** The flexible single-step blocks and the role and label each one gets in the engine. */
const SUPPORT = {
  warmup: { role: 'warmup', label: 'warmup' },
  cooldown: { role: 'cooldown', label: 'cooldown' },
  easy: { role: 'gap', label: 'easy' },
  endurance: { role: 'filler', label: 'z2' },
  finish: { role: 'finish', label: 'finish' },
};
export const BLOCK_TYPES = [...Object.keys(SUPPORT), 'fixed', 'intervals'];

/**
 * The strategy: how a template changes with the length. Readable values in the file, the engine's weights inside
 * (engine.js, DEFAULT_VARIANT). Every field is optional; a missing one keeps the engine's standard.
 *   core       0..1    how much the core (the work of the intervals) follows the length: 0 fixed, 1 in proportion
 *   intensity  0..1.5  how much interval power rises when the work gets shorter (within each block's adjust)
 *   prefer     "reps" | "balanced" | "length"   what an intervals block changes first
 *   rests      "fixed" | "scaled"              whether rests follow the length of a repetition (within restRange)
 *   optional   "early" | "normal" | "late"     when optional blocks are left out
 */
const PREFER = { reps: [0.5, 2], balanced: [1, 1], length: [2, 0.5] };
const OPTIONAL = { early: 0.3, normal: 1, late: 3 };
export const STRATEGY_VALUES = { prefer: Object.keys(PREFER), rests: ['fixed', 'scaled'], optional: Object.keys(OPTIONAL) };

/** A strategy of the file → the engine's variant; problems go to err(path, message). */
function strategyOf(s, err) {
  const v = { ...DEFAULT_VARIANT };
  if (s === undefined) return v;
  if (!s || typeof s !== 'object' || Array.isArray(s)) { err('strategy', 'an object with core, intensity, prefer, rests and optional'); return v; }
  if (s.core !== undefined) { if (typeof s.core === 'number' && s.core >= 0 && s.core <= 1) v.alpha = s.core; else err('strategy.core', 'a number from 0 to 1'); }
  if (s.intensity !== undefined) { if (typeof s.intensity === 'number' && s.intensity >= 0 && s.intensity <= 2) v.k = s.intensity; else err('strategy.intensity', 'a number from 0 to 2'); }
  if (s.prefer !== undefined) { if (PREFER[s.prefer]) [v.wRep, v.wDur] = PREFER[s.prefer]; else err('strategy.prefer', '"reps", "balanced" or "length"'); }
  if (s.rests !== undefined) { if (s.rests === 'fixed' || s.rests === 'scaled') v.restMode = s.rests === 'scaled' ? 'ratio' : 'fixed'; else err('strategy.rests', '"fixed" or "scaled"'); }
  if (s.optional !== undefined) { if (OPTIONAL[s.optional] !== undefined) v.wDrop = OPTIONAL[s.optional]; else err('strategy.optional', '"early", "normal" or "late"'); }
  return v;
}

/** The engine's variant → the strategy of a file (all five fields). */
export function strategyToFile(v) {
  const prefer = Object.entries(PREFER).find(([, [r, d]]) => r === v.wRep && d === v.wDur)?.[0] ?? 'balanced';
  const optional = Object.entries(OPTIONAL).find(([, w]) => w === v.wDrop)?.[0] ?? 'normal';
  return { core: v.alpha, intensity: v.k, prefer, rests: v.restMode === 'ratio' ? 'scaled' : 'fixed', optional };
}

const KNOWN = {
  file: ['format', 'version', 'id', 'name', 'description', 'author', 'license', 'category', 'recovery', 'optimal', 'strategy', 'blocks'],
  strategy: ['core', 'intensity', 'prefer', 'rests', 'optional'],
  support: ['type', 'id', 'time', 'power', 'cadence', 'range', 'optional'],
  fixed: ['type', 'id', 'steps', 'repeat', 'optional', 'label'],
  intervals: ['type', 'id', 'steps', 'repeat', 'repeatRange', 'sets', 'setsRange', 'setRest', 'rest', 'restRange', 'restAfterLast', 'stretch', 'stretchStep', 'stretchSteps', 'progression', 'adjust'],
  step: ['time', 'power', 'cadence', 'work'],
};

/** "1h30m", "12m", "45s", "3m15s" or a number of seconds → seconds, or NaN. */
export function parseTime(v) {
  if (typeof v === 'number') return v > 0 ? v : NaN;
  const m = /^\s*(?:(\d+(?:\.\d+)?)h)?\s*(?:(\d+(?:\.\d+)?)m)?\s*(?:(\d+(?:\.\d+)?)s)?\s*$/.exec(String(v ?? ''));
  if (!m || (!m[1] && !m[2] && !m[3])) return NaN;
  const s = Math.round((+(m[1] ?? 0)) * 3600 + (+(m[2] ?? 0)) * 60 + (+(m[3] ?? 0)));
  return s > 0 ? s : NaN;
}

/** Seconds → the shortest readable time: 600 → "10m", 195 → "3m15s", 5400 → "1h30m". */
export function formatTime(s) {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${h ? `${h}h` : ''}${m ? `${m}m` : ''}${r ? `${r}s` : ''}` || '0s';
}

const percent = (v) => {
  const m = /^\s*(\d+(?:\.\d+)?)\s*%?\s*$/.exec(String(v));
  return m ? +m[1] : NaN;
};

/** "90%" → [90]; "50%..75%" → [50, 75] (a ramp from start to end). */
export function parsePower(v) {
  const parts = typeof v === 'number' ? [v] : String(v ?? '').split('..');
  if (parts.length > 2) return null;
  const p = parts.map(percent);
  return p.every((x) => x > 0 && x < 400) ? p : null;
}

/** "a..b" or [a, b] with a parser per end → [a, b] with a ≤ b, else null. */
export function parseRange(v, parse) {
  const parts = Array.isArray(v) ? v : String(v ?? '').split('..');
  if (parts.length !== 2) return null;
  const r = parts.map(parse);
  return r.every((x) => Number.isFinite(x)) && r[0] <= r[1] ? r : null;
}

const count = (v) => (Number.isInteger(+v) && +v > 0 ? +v : NaN);

/**
 * A file (object or JSON text) → { template, errors, warnings }. `template` is null when there are errors.
 * Each problem is { path, message } with a path like "blocks[2].steps[0].power".
 */
export function compileTemplate(input) {
  const errors = [];
  const warnings = [];
  const err = (path, message) => errors.push({ path, message });
  let file = input;
  if (typeof input === 'string') {
    try { file = JSON.parse(input); } catch (e) { return { template: null, errors: [{ path: '', message: `not valid JSON: ${e.message}` }], warnings }; }
  }
  if (!file || typeof file !== 'object' || Array.isArray(file)) return { template: null, errors: [{ path: '', message: 'a template is a JSON object' }], warnings };
  unknown(file, KNOWN.file, '', warnings);
  if (file.format !== undefined && file.format !== FORMAT) err('format', `must be "${FORMAT}"`);
  if (file.version !== undefined && file.version !== VERSION) warnings.push({ path: 'version', message: `version ${file.version} is newer than ${VERSION}; unknown fields are ignored` });
  if (typeof file.name !== 'string' || !file.name.trim()) err('name', 'a name is needed');
  if (!Array.isArray(file.blocks) || file.blocks.length === 0) err('blocks', 'a list of blocks is needed');

  const step = (s, path, { work = true, check = true } = {}) => {
    if (!s || typeof s !== 'object') { err(path, 'a step is an object with time and power'); return null; }
    if (check) unknown(s, KNOWN.step, path, warnings);
    const d = parseTime(s.time);
    if (!Number.isFinite(d)) err(`${path}.time`, 'a time like "45s", "12m" or "1h30m"');
    const p = parsePower(s.power);
    if (!p) err(`${path}.power`, 'a power like "90%" or a ramp "50%..75%"');
    const out = { d, p0: p?.[0], ...(p?.length === 2 ? { p1: p[1] } : {}) };
    if (s.cadence !== undefined) {
      const c = String(s.cadence).split('..').map(Number);
      if (c.length === 1 && c[0] > 0) out.cad = c[0];
      else if (c.length === 2 && c[0] > 0 && c[0] <= c[1]) { out.cadLo = c[0]; out.cadHi = c[1]; }
      else err(`${path}.cadence`, 'a cadence like "90" or a band "85..95"');
    }
    if (s.work === false || !work) out.work = false;
    return out;
  };

  const blocks = (Array.isArray(file.blocks) ? file.blocks : []).map((b, i) => {
    const path = `blocks[${i}]`;
    if (!b || typeof b !== 'object') { err(path, 'a block is an object with a type'); return null; }
    const id = typeof b.id === 'string' && b.id ? b.id : `${b.type ?? 'block'}${i + 1}`;
    if (SUPPORT[b.type]) {
      unknown(b, KNOWN.support, path, warnings);
      const s = step(b, path, { work: false, check: false });
      const range = b.range === undefined ? [s?.d, s?.d] : parseRange(b.range, parseTime);
      if (!range) err(`${path}.range`, 'a range like "5m..20m"');
      else if (s && (s.d < range[0] || s.d > range[1])) err(`${path}.range`, 'the range must contain the time');
      const { work, ...st } = s ?? {};
      return { kind: 'support', id, ...SUPPORT[b.type], steps: [st], min: range?.[0], max: range?.[1], ...(b.optional ? { optional: true } : {}) };
    }
    if (b.type === 'fixed') {
      unknown(b, KNOWN.fixed, path, warnings);
      const steps = (Array.isArray(b.steps) ? b.steps : []).map((s, j) => step(s, `${path}.steps[${j}]`));
      if (!steps.length) err(`${path}.steps`, 'a list of steps is needed');
      const n = b.repeat === undefined ? 1 : count(b.repeat);
      if (!Number.isFinite(n)) err(`${path}.repeat`, 'a whole number');
      const all = [];
      for (let k = 0; k < (n || 1); k++) all.push(...steps);
      return { kind: 'fixed', id, role: 'activation', label: b.label ?? 'activation', steps: all, ...(b.optional ? { optional: true } : {}) };
    }
    if (b.type === 'intervals') return intervals(b, path, id);
    err(`${path}.type`, `one of ${BLOCK_TYPES.join(', ')}`);
    return null;
  });

  function intervals(b, path, id) {
    unknown(b, KNOWN.intervals, path, warnings);
    const rep = (Array.isArray(b.steps) ? b.steps : []).map((s, j) => step(s, `${path}.steps[${j}]`));
    if (!rep.length) err(`${path}.steps`, 'a list of steps is needed');
    const choice = (n, range, name) => {
      const v = n === undefined ? 1 : count(n);
      if (!Number.isFinite(v)) err(`${path}.${name}`, 'a whole number');
      const r = range === undefined ? [v, v] : parseRange(range, count);
      if (!r) err(`${path}.${name}Range`, 'a range like "2..5"');
      else if (v < r[0] || v > r[1]) err(`${path}.${name}Range`, `the range must contain ${name}`);
      return { n: v, min: r?.[0], max: r?.[1] };
    };
    const out = { kind: 'main', id, reps: choice(b.repeat, b.repeatRange, 'repeat'), rep };
    if (b.sets !== undefined || b.setsRange !== undefined) out.sets = choice(b.sets, b.setsRange, 'sets');
    if (b.setRest !== undefined) out.setRest = step(b.setRest, `${path}.setRest`, { work: false });
    if (b.rest !== undefined) {
      out.rest = step(b.rest, `${path}.rest`, { work: false });
      out.restAfterLast = b.restAfterLast !== false;
      if (b.restRange !== undefined) {
        const r = parseRange(b.restRange, parseTime);
        if (!r) err(`${path}.restRange`, 'a range like "2m..5m"');
        else out.restRange = r;
      }
    }
    if (b.stretch !== undefined) {
      const r = parseRange(b.stretch, parseTime);
      const which = b.stretchSteps ?? null;
      if (which !== null && !(Array.isArray(which) && which.every((k) => Number.isInteger(k) && k >= 0 && k < rep.length))) err(`${path}.stretchSteps`, 'a list of step numbers, starting at 0');
      const ref = rep[which?.[0] ?? 0];
      if (!r) err(`${path}.stretch`, 'a range like "8m..20m" for the length of the (first stretching) step');
      else if (ref && (ref.d < r[0] || ref.d > r[1])) err(`${path}.stretch`, 'the range must contain the step’s time');
      if (r) {
        out.dur = { min: r[0], max: r[1] };
        if (which) out.dur.steps = which;
        if (b.stretchStep !== undefined) {
          const st = parseTime(b.stretchStep);
          if (!Number.isFinite(st)) err(`${path}.stretchStep`, 'a time like "30s"');
          else out.dur.step = st;
        }
      }
    }
    if (b.progression !== undefined) {
      const pr = b.progression;
      const values = Array.isArray(pr?.power) ? pr.power.map((v) => parsePower(v)?.[0]) : [];
      if (!['rep', 'set'].includes(pr?.per)) err(`${path}.progression.per`, '"rep" or "set"');
      if (values.length < 2 || values.some((v) => !Number.isFinite(v))) err(`${path}.progression.power`, 'a list of powers like ["88%", "94%"]');
      out.progression = { kind: pr?.per === 'set' ? 'perSet' : 'perRep', values, ...(pr?.step !== undefined ? { step: pr.step } : {}) };
    }
    if (b.adjust !== undefined && b.adjust !== false) {
      const a = b.adjust;
      const up = a.up === undefined ? 0 : percent(a.up);
      const down = a.down === undefined ? 3 : percent(a.down);
      const max = a.max === undefined ? undefined : percent(a.max);
      if (!Number.isFinite(up) || !Number.isFinite(down) || (max !== undefined && !Number.isFinite(max))) err(`${path}.adjust`, 'up, down and max like "4%"');
      Object.assign(out, { compensate: true, cap: up, floor: down, ...(max !== undefined ? { capAbs: max } : {}) });
    } else out.compensate = false;
    return out;
  }

  if (file.strategy && typeof file.strategy === 'object') unknown(file.strategy, KNOWN.strategy, 'strategy', warnings);
  const strategy = strategyOf(file.strategy, err);
  const recovery = file.recovery ?? 2;
  if (![1, 2, 3].includes(recovery)) err('recovery', '1 (about 24 h), 2 (24–48 h) or 3 (48 h or more)');
  if (file.optimal !== undefined && file.optimal !== 'protocol') err('optimal', '"protocol", or leave it out');
  if (errors.length) return { template: null, errors, warnings };
  return {
    template: {
      id: typeof file.id === 'string' && file.id ? file.id : slug(file.name),
      name: file.name,
      ...(file.description ? { description: file.description } : {}),
      ...(file.author ? { author: file.author } : {}),
      ...(file.license ? { license: file.license } : {}),
      category: file.category ?? '',
      recovery,
      strategy,
      ...(file.optimal ? { optimal: file.optimal } : {}),
      blocks,
    },
    errors,
    warnings,
  };
}

function unknown(obj, known, path, warnings) {
  for (const k of Object.keys(obj)) {
    if (!known.includes(k) && !k.startsWith('x-')) warnings.push({ path: path ? `${path}.${k}` : k, message: 'unknown field, ignored' });
  }
}

const slug = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || 'workout';
