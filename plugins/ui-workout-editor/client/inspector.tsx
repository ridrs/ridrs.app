// SPDX-License-Identifier: AGPL-3.0-or-later

import type {
  MusicSong,
  Workout,
  WorkoutInterval,
  WorkoutRepeat,
  WorkoutStep,
} from '@ridrs/contracts';
import { buttonClass } from '@ridrs/ui-preview';
import type { WorkoutAthlete } from '@ridrs/workout';
import { type KeyboardEvent, type ReactNode, type RefObject, useId } from 'react';
import { Buffered, parseNumber } from './fields.tsx';
import type { Messages } from './i18n/index.ts';
import {
  cadenceOf,
  clockText,
  duplicateStep,
  EDITABLE_UNITS,
  type EditableUnit,
  type PowerField,
  type PowerShape,
  parseDuration,
  powerTargetOf,
  removeStep,
  setCadence,
  setPower,
  setReps,
  setSeconds,
  setShape,
  setSkipLastRest,
  setUnit,
  shapeOf,
  unwrapRepeat,
  updateInterval,
} from './model.ts';
import { blockSummary } from './tree.ts';
import {
  type Actions,
  blockTitle,
  durationText,
  foreignText,
  isForeign,
  stepTitle,
} from './tree-view.tsx';

export function Field({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <label className="we-field">
      <span className="we-label">{label}</span>
      {children}
    </label>
  );
}

/** A choice of a few: a segmented control (an ARIA radio group); arrows move the choice. */
function Choice<T extends string>({
  label,
  field,
  value,
  options,
  onChoose,
}: {
  readonly label: string;
  readonly field: string;
  readonly value: T;
  readonly options: readonly { readonly value: T; readonly label: string }[];
  readonly onChoose: (value: T) => void;
}) {
  const id = useId();
  const walk = (event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    const at = options.findIndex((each) => each.value === value);
    const next = options[(at + step + options.length) % options.length];
    if (!next) return;
    onChoose(next.value);
    const group = event.currentTarget as HTMLElement;
    requestAnimationFrame(() =>
      group.querySelector<HTMLElement>(`[data-value="${next.value}"]`)?.focus(),
    );
  };
  return (
    <div className="we-field">
      <span className="we-label" id={id}>
        {label}
      </span>
      <div
        className="we-segments"
        role="radiogroup"
        aria-labelledby={id}
        data-field={field}
        onKeyDown={walk}
      >
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={option.value === value}
            tabIndex={option.value === value ? 0 : -1}
            data-value={option.value}
            onClick={() => onChoose(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const cadenceShow = (value: { low: number; high: number } | undefined) =>
  value === undefined
    ? ''
    : value.low === value.high
      ? String(value.low)
      : `${value.low}-${value.high}`;
const cadenceParse = (text: string) => {
  const trimmed = text.trim();
  if (trimmed === '') return { value: undefined };
  const found = /^(\d+)\s*[-–]\s*(\d+)$/.exec(trimmed);
  if (found) return { value: { low: Number(found[1]), high: Number(found[2]) } };
  return /^\d+$/.test(trimmed)
    ? { value: { low: Number(trimmed), high: Number(trimmed) } }
    : undefined;
};

const tagsShow = (tags: readonly string[]) => tags.join(', ');
const tagsParse = (text: string) => ({
  value: text
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean),
});

function IntervalInspector({
  step,
  athlete,
  invalid,
  actions,
  text,
}: {
  readonly step: WorkoutInterval;
  readonly athlete: WorkoutAthlete;
  readonly invalid: boolean;
  readonly actions: Actions;
  readonly text: Messages;
}) {
  if (isForeign(step)) {
    return (
      <div className="we-inspector-body">
        <p className="we-hint">{text.importedStep}</p>
        <p className="we-fact-line">{foreignText(step, text)}</p>
      </div>
    );
  }
  const target = powerTargetOf(step);
  const key = (field: string) => `${step.id}:${field}`;
  const change = (field: string, next: (step: WorkoutInterval) => WorkoutInterval) =>
    actions.edit((workout) => updateInterval(workout, step.id, next), key(field));
  const power = (field: PowerField, label: string, value: number) => (
    <Field label={label}>
      <Buffered
        value={value}
        show={String}
        parse={parseNumber}
        onCommit={(next) => change(`power-${field}`, (each) => setPower(each, field, next))}
        label={label}
        invalid={invalid}
        inputMode="decimal"
        data-field={`power-${field}`}
      />
    </Field>
  );
  const shape = target ? shapeOf(target) : undefined;
  return (
    <div className="we-inspector-body">
      <Field label={text.stepName}>
        <input
          value={step.name ?? ''}
          placeholder={stepTitle({ ...step, name: undefined } as WorkoutInterval, text)}
          data-field="name"
          onChange={(event) =>
            change('name', (each) => {
              const { name: _old, ...rest } = each;
              return event.target.value === '' ? rest : { ...rest, name: event.target.value };
            })
          }
        />
      </Field>
      <Field label={text.durationField}>
        <Buffered
          value={step.duration.kind === 'time' ? step.duration.seconds : 0}
          show={clockText}
          parse={(raw) => {
            const seconds = parseDuration(raw);
            return seconds === undefined ? undefined : { value: seconds };
          }}
          onCommit={(seconds) => change('duration', (each) => setSeconds(each, seconds))}
          label={text.durationField}
          invalid={invalid && step.duration.kind === 'time' && step.duration.seconds <= 0}
          data-field="duration"
        />
      </Field>
      {target && shape ? (
        <>
          <Choice<EditableUnit>
            label={text.unit}
            field="unit"
            value={target.unit}
            options={EDITABLE_UNITS.map((unit) => ({
              value: unit,
              label: text.units[unit] ?? unit,
            }))}
            onChoose={(unit) =>
              actions.edit((workout) =>
                updateInterval(workout, step.id, (each) => setUnit(each, unit, athlete.ftp)),
              )
            }
          />
          <Choice<PowerShape>
            label={text.shape}
            field="shape"
            value={shape}
            options={(['steady', 'ramp', 'range'] as const).map((each) => ({
              value: each,
              label: text.shapes[each] ?? each,
            }))}
            onChoose={(next) =>
              actions.edit((workout) =>
                updateInterval(workout, step.id, (each) => setShape(each, next)),
              )
            }
          />
          <div className="we-pair">
            {shape === 'steady' ? power('value', text.value, target.start.low) : null}
            {shape === 'ramp' ? (
              <>
                {power('from', text.from, target.start.low)}
                {power('to', text.to, (target.end ?? target.start).low)}
              </>
            ) : null}
            {shape === 'range' ? (
              <>
                {power('low', text.low, target.start.low)}
                {power('high', text.high, target.start.high)}
              </>
            ) : null}
          </div>
        </>
      ) : (
        <p className="we-fact-line">
          {step.effort.kind === 'max-effort' ? text.maxEffort : text.freeRide}
        </p>
      )}
      {step.effort.kind !== 'max-effort' ? (
        <Field label={text.cadence}>
          <Buffered
            value={cadenceOf(step)}
            show={cadenceShow}
            parse={cadenceParse}
            onCommit={(next) => change('cadence', (each) => setCadence(each, next))}
            label={text.cadence}
            placeholder={text.cadenceHint}
            data-field="cadence"
          />
        </Field>
      ) : null}
      <Field label={text.notes}>
        <textarea
          rows={2}
          value={step.notes ?? ''}
          data-field="notes"
          onChange={(event) =>
            change('notes', (each) => {
              const { notes: _old, ...rest } = each;
              return event.target.value === '' ? rest : { ...rest, notes: event.target.value };
            })
          }
        />
      </Field>
    </div>
  );
}

/** A tabata's song from the public catalog of ridrs Workouts, and where its audio is. */
function SongField({
  repeat,
  songs,
  onChoose,
  text,
}: {
  readonly repeat: WorkoutRepeat;
  readonly songs: ReadonlyMap<string, MusicSong>;
  readonly onChoose: (videoId: string | undefined) => void;
  readonly text: Messages;
}) {
  const current = repeat.music?.videoId;
  const listed = [...songs.values()].sort((a, b) => a.title.localeCompare(b.title));
  const audio = current === undefined ? undefined : songs.get(current)?.audio;
  const status =
    current === undefined
      ? undefined
      : audio?.state === 'ready'
        ? text.songReady
        : audio?.state === 'fetching'
          ? text.songFetching(audio.progress)
          : audio?.state === 'failed'
            ? text.songFailed
            : text.songOnYouTube;
  return (
    <div className="we-song" data-testid="workout-editor-song">
      <Field label={text.song}>
        <select
          data-field="song"
          value={current ?? ''}
          onChange={(event) => onChoose(event.target.value === '' ? undefined : event.target.value)}
        >
          <option value="">
            {listed.length === 0 && current === undefined ? text.noSongs : text.noSong}
          </option>
          {current !== undefined && !songs.has(current) ? (
            <option value={current}>{repeat.music?.title ?? current}</option>
          ) : null}
          {listed.map((each) => (
            <option key={each.videoId} value={each.videoId}>
              {each.title}
              {each.bpm ? ` · ${Math.round(each.bpm)} bpm` : ''}
              {` · ${each.rounds}× ${Math.round(each.workSeconds)}/${Math.round(each.restSeconds)}`}
            </option>
          ))}
        </select>
      </Field>
      {status ? (
        <p className="we-hint" data-testid="workout-editor-song-status" role="status">
          {status}
        </p>
      ) : null}
    </div>
  );
}

function BlockInspector({
  block,
  workout,
  nested,
  invalid,
  actions,
  songs,
  chooseSong,
  text,
}: {
  readonly block: WorkoutRepeat;
  readonly workout: Workout;
  readonly nested: boolean;
  readonly invalid: boolean;
  readonly actions: Actions;
  readonly songs: ReadonlyMap<string, MusicSong>;
  readonly chooseSong: (repeat: string, videoId: string | undefined) => void;
  readonly text: Messages;
}) {
  const summary = blockSummary(block, workout);
  const counted = block.until.kind === 'count';
  return (
    <div className="we-inspector-body">
      {counted ? (
        <>
          <Field label={text.reps}>
            <Buffered
              value={block.until.kind === 'count' ? block.until.reps : 0}
              show={String}
              parse={parseNumber}
              onCommit={(reps) =>
                actions.edit((each) => setReps(each, block.id, reps), `${block.id}:reps`)
              }
              label={text.reps}
              invalid={invalid}
              inputMode="numeric"
              data-field="reps"
            />
          </Field>
          <label className="we-check">
            <input
              type="checkbox"
              data-field="skip-last-rest"
              checked={block.skipLastRest === true}
              onChange={(event) =>
                actions.edit((each) => setSkipLastRest(each, block.id, event.target.checked))
              }
            />
            {text.skipLastRest}
          </label>
          <p className="we-hint">
            {text.rounds(
              block.until.kind === 'count' ? block.until.reps : 1,
              durationText(summary.seconds),
            )}
          </p>
        </>
      ) : (
        <p className="we-hint">{text.roundsUntil}</p>
      )}
      {block.preset === 'tabata' ? (
        <SongField
          repeat={block}
          songs={songs}
          onChoose={(id) => chooseSong(block.id, id)}
          text={text}
        />
      ) : null}
      {nested ? <p className="we-hint">{text.nestedExport}</p> : null}
    </div>
  );
}

function WorkoutInspector({
  workout,
  actions,
  text,
}: {
  readonly workout: Workout;
  readonly actions: Actions;
  readonly text: Messages;
}) {
  return (
    <div className="we-inspector-body">
      <Field label={text.description}>
        <textarea
          rows={5}
          value={workout.description ?? ''}
          data-field="meta-description"
          onChange={(event) =>
            actions.edit(
              (each) => ({ ...each, description: event.target.value }),
              'meta:description',
            )
          }
        />
      </Field>
      <Field label={text.tags}>
        <Buffered
          value={workout.tags ?? []}
          show={tagsShow}
          parse={tagsParse}
          onCommit={(tags) =>
            actions.edit((each) => {
              const { tags: _old, ...rest } = each;
              return tags.length === 0 ? rest : { ...rest, tags };
            }, 'meta:tags')
          }
          label={text.tags}
          data-field="meta-tags"
        />
      </Field>
      <p className="we-hint">{text.treeHelp}</p>
    </div>
  );
}

/** Whether a block lies in a block or holds one: formats without nesting write it out. */
const isNested = (block: WorkoutRepeat, inBlock: boolean) =>
  inBlock || block.steps.some((each) => each.kind === 'repeat');

/**
 * The inspector: the properties of what is selected, and only those. Nothing selected: the
 * workout's description and tags. Changes take effect at once and are undone like any other.
 */
export function Inspector({
  workout,
  step,
  inBlock,
  athlete,
  problems,
  actions,
  songs,
  chooseSong,
  text,
  place,
}: {
  readonly workout: Workout;
  readonly step: WorkoutStep | undefined;
  readonly inBlock: boolean;
  readonly athlete: WorkoutAthlete;
  readonly problems: ReadonlyMap<string, readonly string[]>;
  readonly actions: Actions;
  readonly songs: ReadonlyMap<string, MusicSong>;
  readonly chooseSong: (repeat: string, videoId: string | undefined) => void;
  readonly text: Messages;
  readonly place: RefObject<HTMLElement | null>;
}) {
  const kind = step === undefined ? 'workout' : step.kind === 'repeat' ? 'block' : 'step';
  const title =
    step === undefined
      ? text.workoutProperties
      : step.kind === 'repeat'
        ? blockTitle(step, text)
        : stepTitle(step, text);
  const invalid = step !== undefined && (problems.get(step.id)?.length ?? 0) > 0;
  return (
    <aside
      className="we-card we-inspector"
      data-testid="workout-editor-inspector"
      data-subject={kind}
      aria-label={text.inspector}
      ref={place}
    >
      <header className="we-inspector-head">
        <div>
          <span className="we-label">
            {kind === 'workout'
              ? text.inspector
              : kind === 'block'
                ? text.blockProperties
                : text.stepProperties}
          </span>
          <h2 className="we-inspector-heading" data-field="inspector-title">
            {title}
          </h2>
        </div>
        {step !== undefined ? (
          <button
            type="button"
            className={buttonClass('secondary', 'sm', 'we-quiet')}
            onClick={() => actions.select(undefined)}
          >
            {text.workout}
          </button>
        ) : null}
      </header>
      {step === undefined ? (
        <WorkoutInspector workout={workout} actions={actions} text={text} />
      ) : null}
      {step?.kind === 'interval' ? (
        <IntervalInspector
          key={step.id}
          step={step}
          athlete={athlete}
          invalid={invalid}
          actions={actions}
          text={text}
        />
      ) : null}
      {step?.kind === 'repeat' ? (
        <BlockInspector
          key={step.id}
          block={step}
          workout={workout}
          nested={isNested(step, inBlock)}
          invalid={invalid}
          actions={actions}
          songs={songs}
          chooseSong={chooseSong}
          text={text}
        />
      ) : null}
      {step !== undefined ? (
        <footer className="we-inspector-foot">
          <button
            type="button"
            className={buttonClass('secondary', 'sm')}
            onClick={() =>
              actions.add((each) => {
                const { workout: next, copy } = duplicateStep(each, step.id);
                return { workout: next, select: copy };
              })
            }
          >
            {text.duplicate}
          </button>
          {step.kind === 'repeat' ? (
            <button
              type="button"
              className={buttonClass('secondary', 'sm')}
              onClick={() => actions.edit((each) => unwrapRepeat(each, step.id))}
            >
              {text.unwrap}
            </button>
          ) : null}
          <button
            type="button"
            className={buttonClass('danger', 'sm', 'we-danger')}
            onClick={() => {
              actions.edit((each) => removeStep(each, step.id));
              actions.select(undefined);
            }}
          >
            {text.delete}
          </button>
        </footer>
      ) : null}
    </aside>
  );
}
