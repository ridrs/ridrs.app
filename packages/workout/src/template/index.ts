// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Workout templates (ADR 0174): the file format, the resolver and the template at a length as a
 * ridrs workout v1. No runtime imports, so Node and the website's bundle run it as it is.
 */
export {
  BLOCK_TYPES,
  type CompileResult,
  compileTemplate,
  STRATEGY_VALUES,
  strategyToFile,
  TEMPLATE_FORMAT,
  TEMPLATE_VERSION,
  type TemplateProblem,
} from './compile.ts';
export {
  compiledTemplateOf,
  lengthWithin,
  type TemplateLengths,
  templateLengths,
  workoutAtLength,
} from './library.ts';
export type {
  CompiledTemplate,
  CuePlace,
  CueSpec,
  FixedBlock,
  MainBlock,
  ScriptElement,
  SupportBlock,
  TemplateBlock,
  TemplateStep,
  TemplateUnit,
  Variant,
} from './model.ts';
export {
  type BlockChoice,
  DEFAULT_VARIANT,
  durationChoices,
  nominalDuration,
  PD_EXPONENT,
  type Resolution,
  type ResolvedStep,
  resolveTemplate,
  type StepPlace,
} from './resolve.ts';
export {
  formatTime,
  parseCount,
  parsePercent,
  parsePower,
  parsePowerWithUnit,
  parseRange,
  parseTime,
} from './units.ts';
export { type TemplateWorkoutOptions, templateWorkout, workoutOf } from './workout.ts';
