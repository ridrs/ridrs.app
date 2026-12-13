// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * A template at a length as a ridrs workout v1 (ADR 0174): what the ride, the exports and the
 * library show. A set whose repetitions are all the same, rests included, becomes a `repeat`; other
 * repetitions are written out. Step ids are given by position (`1`, `2`, `2.1`). Cue texts and the
 * name fill in their placeholders; the script becomes v1's `test`.
 */

import type {
  Workout,
  WorkoutCue,
  WorkoutInterval,
  WorkoutSource,
  WorkoutStep,
} from '@ridrs/contracts';
import type { CompiledTemplate, CueSpec, TemplateBlock } from './model.ts';
import { nominalDuration, type Resolution, type ResolvedStep, resolveTemplate } from './resolve.ts';

const WORDS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
  'twenty',
];

/** What placeholders of another block stand for: its counts and lengths in the resolution. */
interface BlockFacts {
  readonly reps: number;
  readonly sets: number;
  /** Seconds of one repetition, its rest left out. */
  readonly rep: number;
  /** Seconds of one set. */
  readonly set: number;
  readonly total: number;
}

function factsOf(template: CompiledTemplate, resolution: Resolution): Map<string, BlockFacts> {
  const facts = new Map<string, BlockFacts>();
  for (const b of template.blocks) {
    const steps = resolution.steps.filter((s) => s.part === b.id);
    if (steps.length === 0) continue;
    const total = steps.reduce((a, s) => a + s.d, 0);
    const first = steps[0] as ResolvedStep;
    const reps = first.place.reps;
    const sets = first.place.sets;
    const firstRep = steps.filter(
      (s) => s.place.slot === 'step' && s.place.set === 0 && s.place.rep === 0,
    );
    const firstSet = steps.filter((s) => s.place.set === 0 && s.place.slot !== 'set-rest');
    facts.set(b.id, {
      reps: b.kind === 'fixed' && b.ramp ? b.rep.length : reps,
      sets,
      rep: firstRep.reduce((a, s) => a + s.d, 0),
      set: firstSet.reduce((a, s) => a + s.d, 0),
      total,
    });
  }
  return facts;
}

const minutes = (seconds: number) => Math.round(seconds / 60);

/** Where a text stands: its block, and its repetition and set where it has one. */
interface Here {
  readonly block?: string;
  readonly step?: ResolvedStep;
}

/** Fills in `{rep}`, `{reps:block}`, `{min}`, `{sets|word}` and the like. */
function fill(text: string, here: Here, facts: ReadonlyMap<string, BlockFacts>): string {
  return text.replace(
    /\{(\w+)(?::([\w-]+))?(?:\|(word|Word))?\}/g,
    (whole, name: string, ref?: string, style?: string) => {
      const of = facts.get(ref ?? here.block ?? '');
      const place = here.step?.place;
      const setRest = place?.slot === 'set-rest';
      let value: number | undefined;
      switch (name) {
        case 'rep':
          value = ref ? undefined : place && place.rep + 1;
          break;
        case 'set':
          value = ref ? undefined : place && place.set + 1;
          break;
        case 'next':
          value = ref || !place ? undefined : setRest ? place.set + 2 : place.rep + 2;
          break;
        case 'reps':
          value = of?.reps;
          break;
        case 'sets':
          value = of?.sets;
          break;
        case 'min':
          value = ref ? of && minutes(of.rep) : here.step ? minutes(here.step.d) : undefined;
          break;
        case 'setmin':
          value = of && minutes(of.set);
          break;
        case 'total':
          value = of && minutes(of.total);
          break;
      }
      if (value === undefined) return whole;
      if (!style || value > 20) return String(value);
      const word = WORDS[value] as string;
      return style === 'Word' ? word.charAt(0).toUpperCase() + word.slice(1) : word;
    },
  );
}

/** The text of a cue where its step stands: the most particular variant that applies. */
function variantOf(
  cue: CueSpec,
  step: ResolvedStep,
  dropped: ReadonlySet<string>,
): string | undefined {
  if (cue.when !== undefined && dropped.has(cue.when)) return cue.otherwise;
  const { place } = step;
  const setRest = place.slot === 'set-rest';
  const index = setRest ? place.set : place.rep;
  const count = setRest ? place.sets - 1 : place.reps;
  const last = index === count - 1;
  const final = setRest ? last : last && place.set === place.sets - 1;
  if (final && cue.final !== undefined) return cue.final;
  if (last && cue.last !== undefined) return cue.last;
  const nth = cue.nth?.[String(index + 1)];
  if (nth !== undefined) return nth;
  if (index === 0 && cue.first !== undefined) return cue.first;
  return cue.text;
}

function cuesOf(
  step: ResolvedStep,
  dropped: ReadonlySet<string>,
  facts: ReadonlyMap<string, BlockFacts>,
): WorkoutCue[] {
  const out: WorkoutCue[] = [];
  for (const cue of step.cues ?? []) {
    const raw = variantOf(cue, step, dropped);
    if (raw === undefined) continue;
    const text = fill(raw, { block: step.part, step }, facts);
    const offsets: number[] = [];
    if (cue.every !== undefined) {
      for (let t = cue.every; t < step.d; t += cue.every) offsets.push(t);
    } else if (cue.at.kind === 'share') {
      offsets.push(Math.round(step.d * cue.at.share));
    } else if (cue.at.kind === 'end') {
      offsets.push(Math.max(0, step.d - cue.at.seconds));
    } else {
      offsets.push(Math.min(cue.at.seconds, Math.max(0, step.d - 1)));
    }
    for (const offsetSeconds of offsets) out.push({ offsetSeconds, text });
  }
  return out.sort((a, b) => a.offsetSeconds - b.offsetSeconds);
}

/** One resolved step as a v1 interval, without its id. */
function intervalOf(
  step: ResolvedStep,
  dropped: ReadonlySet<string>,
  facts: ReadonlyMap<string, BlockFacts>,
): Omit<WorkoutInterval, 'id'> {
  const range = (v: number) => ({ low: v, high: v });
  const cadLo = step.cadLo ?? step.cad;
  const cadHi = step.cadHi ?? step.cad;
  const cues = cuesOf(step, dropped, facts);
  return {
    kind: 'interval',
    ...(step.intensity ? { intensity: step.intensity } : {}),
    duration: { kind: 'time', seconds: step.d },
    effort: {
      kind: 'target',
      primary: {
        unit: step.unit,
        start: range(step.p0),
        ...(step.p1 !== step.p0 ? { end: range(step.p1) } : {}),
      },
      ...(cadLo !== undefined && cadHi !== undefined
        ? { secondary: [{ unit: 'rpm' as const, start: { low: cadLo, high: cadHi } }] }
        : {}),
    },
    ...(cues.length ? { cues } : {}),
  };
}

type Unit = readonly Omit<WorkoutInterval, 'id'>[];
const same = (a: Unit, b: Unit) => JSON.stringify(a) === JSON.stringify(b);

/** Groups the steps of one block into its repetitions, its rests between sets apart. */
function unitsOf(block: TemplateBlock, steps: readonly ResolvedStep[]): ResolvedStep[][] {
  if (block.kind === 'support' || (block.kind === 'fixed' && block.ramp))
    return steps.map((s) => [s]);
  const out: ResolvedStep[][] = [];
  let key = '';
  for (const s of steps) {
    const k = s.place.slot === 'set-rest' ? `r${s.place.set}` : `${s.place.set}.${s.place.rep}`;
    if (k !== key || out.length === 0) out.push([]);
    key = k;
    (out.at(-1) as ResolvedStep[]).push(s);
  }
  return out;
}

export interface TemplateWorkoutOptions {
  /** Where the workout comes from; a built-in file by default. */
  readonly source?: WorkoutSource;
}

/**
 * The template at `seconds` (its nominal length by default) as a ridrs workout v1. Throws a
 * RangeError when the template cannot be that long: offer only `durationChoices`.
 */
export function templateWorkout(
  template: CompiledTemplate,
  seconds: number = nominalDuration(template),
  options: TemplateWorkoutOptions = {},
): Workout {
  const resolution = resolveTemplate(template, seconds, template.strategy);
  if (!resolution) throw new RangeError(`The template "${template.id}" cannot last ${seconds} s`);
  return workoutOf(template, resolution, options);
}

/** A resolution as a ridrs workout v1. */
export function workoutOf(
  template: CompiledTemplate,
  resolution: Resolution,
  options: TemplateWorkoutOptions = {},
): Workout {
  const dropped = new Set(resolution.dropped);
  const facts = factsOf(template, resolution);
  const steps: WorkoutStep[] = [];
  const firstIds = new Map<string, string>();
  let n = 0;
  for (const block of template.blocks) {
    const own = resolution.steps.filter((s) => s.part === block.id);
    if (own.length === 0) continue;
    const units = unitsOf(block, own).map((unit) => ({
      unit,
      steps: unit.map((s) => intervalOf(s, dropped, facts)),
    }));
    let i = 0;
    while (i < units.length) {
      const here = units[i] as (typeof units)[number];
      // A set whose repetitions are all the same becomes a repeat; others are written out.
      const set = (u: (typeof units)[number]) => {
        const s = u.unit[0] as ResolvedStep;
        return s.place.slot === 'set-rest' ? -1 : s.place.set;
      };
      let j = i + 1;
      if (block.kind !== 'support' && !(block.kind === 'fixed' && block.ramp) && set(here) >= 0) {
        while (j < units.length && set(units[j] as (typeof units)[number]) === set(here)) j++;
        if (!units.slice(i, j).every((u) => same(u.steps, here.steps))) j = i + 1;
      }
      const count = j - i;
      n++;
      if (count >= 2) {
        steps.push({
          kind: 'repeat',
          id: String(n),
          until: { kind: 'count', reps: count },
          steps: here.steps.map((s, k) => ({ ...s, id: `${n}.${k + 1}` })),
        });
        if (!firstIds.has(block.id)) firstIds.set(block.id, `${n}.1`);
        i = j;
      } else {
        // Written out: each step of the repetition gets an id of its own.
        here.steps.forEach((s, k) => {
          if (k > 0) n++;
          steps.push({ ...s, id: String(n) });
          if (!firstIds.has(block.id)) firstIds.set(block.id, String(n));
        });
        i++;
      }
    }
  }
  const name = fill(template.name, {}, facts);
  const test = template.script?.find((element) => element.kind === 'ftp-ramp');
  const rampFrom = test ? firstIds.get(test.block) : undefined;
  return {
    format: 'ridrs-workout',
    version: 1,
    id: template.id,
    name,
    ...(template.description ? { description: template.description } : {}),
    sport: template.sport,
    ...(template.author ? { author: template.author } : {}),
    ...(template.license ? { license: template.license } : {}),
    ...(template.category ? { category: template.category } : {}),
    ...(template.subcategory ? { subcategory: template.subcategory } : {}),
    ...(template.tags ? { tags: [...template.tags] } : {}),
    ...(template.focus ? { focus: template.focus as Workout['focus'] } : {}),
    ...(rampFrom ? { test: { kind: 'ftp-ramp' as const, rampFrom } } : {}),
    source: options.source ?? { kind: 'builtin', fileName: `${template.id}.template.json` },
    steps,
  };
}
