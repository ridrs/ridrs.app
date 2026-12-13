// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The compiled template (ADR 0174): what `compileTemplate` makes of a file and what the resolver
 * works on. Powers are percent of FTP or watts as the file says, durations seconds. The module has
 * no runtime imports, so Node and the website run it as it is.
 */

import type { WorkoutIntensity } from '@ridrs/contracts';

export type TemplateUnit = 'percent-ftp' | 'watts';

/** Where a cue stands in its step: from its start or its end, or at a share of it. */
export type CuePlace =
  | { readonly kind: 'start'; readonly seconds: number }
  | { readonly kind: 'end'; readonly seconds: number }
  | { readonly kind: 'share'; readonly share: number };

/** A cue of a template: its place and its text, with variants by where it stands. */
export interface CueSpec {
  readonly at: CuePlace;
  /** Repeats every so many seconds within the step, instead of `at`. */
  readonly every?: number;
  readonly text?: string;
  readonly first?: string;
  readonly last?: string;
  /** The last repetition of the last set. */
  readonly final?: string;
  /** By the 1-based number of the repetition (of the set, for a rest between sets). */
  readonly nth?: Readonly<Record<string, string>>;
  /** Only while this block is in the workout; `otherwise` takes its place when it is not. */
  readonly when?: string;
  readonly otherwise?: string;
}

export interface TemplateStep {
  /** Seconds. */
  readonly d: number;
  readonly p0: number;
  /** The end of a ramp. */
  readonly p1?: number;
  readonly unit: TemplateUnit;
  readonly cad?: number;
  readonly cadLo?: number;
  readonly cadHi?: number;
  /** `false`: not work (rests); work is what the intensity adjustment moves. */
  readonly work?: boolean;
  readonly intensity?: WorkoutIntensity;
  readonly cues?: readonly CueSpec[];
}

export type SupportRole = 'warmup' | 'cooldown' | 'gap' | 'filler' | 'finish';

export interface SupportBlock {
  readonly kind: 'support';
  readonly id: string;
  readonly role: SupportRole;
  readonly label: string;
  readonly steps: readonly [TemplateStep];
  readonly min: number;
  readonly max: number;
  readonly optional?: boolean;
}

/** A block of fixed steps, repeated `reps` times; a ramp is one with `ramp`. */
export interface FixedBlock {
  readonly kind: 'fixed';
  readonly id: string;
  readonly role: 'activation';
  readonly label: string;
  /** One repetition. */
  readonly rep: readonly TemplateStep[];
  readonly reps: number;
  /** All steps, the repetitions written out (what the resolver counts). */
  readonly steps: readonly TemplateStep[];
  readonly optional?: boolean;
  readonly ramp?: boolean;
}

export interface Choice {
  readonly n: number;
  readonly min: number;
  readonly max: number;
}

export interface MainBlock {
  readonly kind: 'main';
  readonly id: string;
  readonly label?: string;
  readonly reps: Choice;
  readonly sets?: Choice;
  readonly rep: readonly TemplateStep[];
  readonly rest?: TemplateStep;
  readonly restAfterLast?: boolean;
  readonly restRange?: readonly [number, number];
  readonly setRest?: TemplateStep;
  readonly dur?: {
    readonly min: number;
    readonly max: number;
    readonly step?: number;
    readonly steps?: readonly number[];
  };
  readonly progression?: {
    readonly kind: 'perRep' | 'perSet';
    readonly values: readonly number[];
    readonly step?: number;
  };
  readonly compensate: boolean;
  readonly cap?: number;
  readonly floor?: number;
  readonly capAbs?: number;
  readonly optional?: boolean;
  /** `false`: its work is not the key work the length scales. */
  readonly key?: boolean;
}

export type TemplateBlock = SupportBlock | FixedBlock | MainBlock;

/** How the length changes a template: the resolver's weights. */
export interface Variant {
  readonly alpha: number;
  readonly k: number;
  readonly wRep: number;
  readonly wDur: number;
  readonly wDrop: number;
  readonly wKey: number;
  readonly wSup: number;
  readonly restMode: 'fixed' | 'ratio';
}

export interface ScriptElement {
  readonly kind: 'ftp-ramp';
  readonly block: string;
}

export interface CompiledTemplate {
  readonly version: number;
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly author?: string;
  readonly license?: string;
  readonly category: string;
  readonly subcategory?: string;
  readonly tags?: readonly string[];
  readonly focus?: string;
  readonly sport: 'ride' | 'virtual-ride';
  /** 1 (about 24 h), 2 (24–48 h) or 3 (48 h or more). */
  readonly recovery: number;
  readonly optimal?: 'protocol';
  readonly strategy: Variant;
  /** The recommended range of lengths and the step between them; absent: one length. */
  readonly duration?: { readonly min: number; readonly max: number; readonly step: number };
  readonly script?: readonly ScriptElement[];
  readonly blocks: readonly TemplateBlock[];
}
