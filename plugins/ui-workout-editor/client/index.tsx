// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  athleteProfileState,
  dataSourceState,
  musicSongFetchService,
  musicSongState,
  musicSongTimingService,
  trainingCalendarState,
  trainingLibrarySaveService,
  trainingLibraryState,
  type UiCapabilityInput,
  type Workout,
  type WorkoutEditorSubject,
  workoutChartCapability,
  type workoutEditorCapability,
} from '@ridrs/contracts';
import { buttonClass } from '@ridrs/ui-preview';
import type { UiCapabilityComponent, UiCapabilityHandle, UiContext } from '@ridrs/ui-sdk';
import { useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import {
  defaultPowerZones,
  validateWorkout,
  type WorkoutAthlete,
  type WorkoutDiagnostic,
  workoutMetrics,
} from '@ridrs/workout';
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { begin, commit, type History, redo, seal, undo } from './history.ts';
import { type Messages, messages } from './i18n/index.ts';
import { KindIcon, PlusIcon } from './icons.tsx';
import { Inspector } from './inspector.tsx';
import {
  addAfter,
  blankWorkout,
  createStep,
  findStep,
  idMaker,
  locate,
  moveStep,
  NEW_STEP_KINDS,
  type NewStepKind,
  setPower,
  setSeconds,
  setSong,
  uniqueWorkoutId,
  updateInterval,
} from './model.ts';
import {
  chosenAthlete,
  type Library,
  localToday,
  OWN_LIBRARY,
  plannedDays,
  startingWorkout,
} from './source.ts';
import { EditorStyles } from './theme.tsx';
import { stepNumbers } from './tree.ts';
import {
  type Actions,
  ancestorsOf,
  type Drag,
  durationText,
  StepTree,
  titleOf,
} from './tree-view.tsx';

type ChartInput = UiCapabilityInput<typeof workoutChartCapability>;
type ChartHandle = UiCapabilityHandle<typeof workoutChartCapability>;
/** What `step-changed` of the chart reports. */
interface StepChanged {
  readonly stepId: string;
  readonly durationSeconds?: number;
  readonly power?: { readonly start?: number; readonly end?: number };
  readonly done: boolean;
}

const EN_DASH = '–';

/** The chart through `ui.workout-chart`, variant `edit`: its container belongs to the shell. */
function Chart({
  ctx,
  input,
  onStep,
  onChange,
  label,
}: {
  readonly ctx: UiContext;
  readonly input: ChartInput;
  readonly onStep: (stepId: string) => void;
  readonly onChange: (change: StepChanged) => void;
  readonly label: string;
}) {
  const place = useRef<HTMLDivElement>(null);
  const handle = useRef<ChartHandle>(undefined);
  const drawn = useRef(input);
  const latest = useRef({ onStep, onChange });
  latest.current = { onStep, onChange };

  useEffect(() => {
    const element = place.current;
    if (!element) return undefined;
    const chart = ctx.render(workoutChartCapability, element, drawn.current);
    handle.current = chart;
    const stops = [
      chart.on('step-focused', ({ stepId }) => latest.current.onStep(stepId)),
      chart.on('step-changed', (change) => latest.current.onChange(change)),
    ];
    return () => {
      for (const stop of stops) stop();
      chart.release();
      handle.current = undefined;
    };
  }, [ctx]);

  useEffect(() => {
    if (drawn.current === input) return;
    drawn.current = input;
    handle.current?.update(input);
  }, [input]);

  return (
    <section aria-label={label}>
      <div ref={place} data-testid="workout-editor-chart" />
    </section>
  );
}

/** The reason of a diagnostic, in words, with the number it is about. */
function reasonOf(diagnostic: WorkoutDiagnostic, workout: Workout, text: Messages): string {
  const step = diagnostic.at === undefined ? undefined : findStep(workout.steps, diagnostic.at);
  let value = 0;
  if (
    diagnostic.code === 'power-out-of-range' &&
    step?.kind === 'interval' &&
    step.effort.kind !== 'max-effort'
  ) {
    const targets = [
      ...(step.effort.kind === 'target' ? [step.effort.primary] : []),
      ...(step.effort.secondary ?? []),
    ].filter((each) => each.unit === 'percent-ftp');
    value = Math.max(0, ...targets.flatMap((each) => [each.start.high, each.end?.high ?? 0]));
  }
  if (
    diagnostic.code === 'repeat-count-out-of-range' &&
    step?.kind === 'repeat' &&
    step.until.kind === 'count'
  ) {
    value = step.until.reps;
  }
  return text.errors[diagnostic.code]?.(value) ?? diagnostic.message;
}

/** The palette of new steps: a new step comes after the selected one, or at the end of a selected block. */
function AddPalette({
  where,
  onAdd,
  text,
}: {
  readonly where: string | undefined;
  readonly onAdd: (kind: NewStepKind) => void;
  readonly text: Messages;
}) {
  return (
    <section className="we-add" aria-labelledby="we-add-heading">
      <div className="we-add-head">
        <h3 id="we-add-heading" className="we-label">
          <PlusIcon /> {text.addStep}
        </h3>
        <span className="we-hint">{where === undefined ? text.addAtEnd : text.addHere(where)}</span>
      </div>
      <div className="we-add-kinds">
        {NEW_STEP_KINDS.map((kind) => (
          <button
            key={kind}
            type="button"
            className="we-kind"
            data-testid="workout-editor-add"
            data-kind={kind}
            onClick={() => onAdd(kind)}
          >
            <KindIcon kind={kind} />
            <span>{text.kinds[kind]}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function Editor({
  ctx,
  subject,
  initial,
  athlete,
  text,
  onSaved,
  onClosed,
}: {
  readonly ctx: UiContext;
  readonly subject: WorkoutEditorSubject;
  readonly initial: Workout;
  readonly athlete: WorkoutAthlete;
  readonly text: Messages;
  readonly onSaved: (workoutId: string) => void;
  readonly onClosed: () => void;
}) {
  const libraries = useStateEntries(ctx, trainingLibraryState) as ReadonlyMap<string, Library>;
  const calendars = useStateEntries(ctx, trainingCalendarState);
  const songs = useStateEntries(ctx, musicSongState);
  const [history, setHistory] = useState<History<Workout>>(() => begin(initial));
  const [selected, setSelected] = useState<string>();
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set());
  const [dragged, setDragged] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string>();
  const inspectorPlace = useRef<HTMLElement>(null);
  const workout = history.present;
  const dirty = history.past.length > 0;

  // A selected step is always shown: the blocks around it open.
  const select = (id: string | undefined) => {
    setSelected(id);
    if (id === undefined) return;
    const around = ancestorsOf(history.present, id);
    if (around.some((each) => folded.has(each)))
      setFolded((was) => new Set([...was].filter((each) => !around.includes(each))));
  };
  const fold = (id: string, close: boolean) =>
    setFolded((was) => {
      const next = new Set(was);
      if (close) next.add(id);
      else next.delete(id);
      return next;
    });

  const edit = (change: (workout: Workout) => Workout, key?: string) =>
    setHistory((was) => commit(was, change(was.present), key));
  const actions: Actions = {
    select,
    edit,
    add: (change) => {
      const result = change(workout);
      setHistory((was) => commit(was, change(was.present).workout));
      if (result.select) setSelected(result.select);
    },
  };
  // A song's measured timing sets the tabata's lengths; where the device can, its MP3 is fetched
  // now, so that it plays from the device during the ride.
  const chooseSong = (repeat: string, videoId: string | undefined) => {
    if (videoId === undefined) {
      edit((each) => setSong(each, repeat, undefined));
      return;
    }
    const song = songs.get(videoId);
    if (!song) return;
    setFailure(undefined);
    ctx
      .call(musicSongTimingService, { key: videoId })
      .then((timing) => {
        edit((each) => setSong(each, repeat, { videoId, title: song.title, ...timing }));
        const audio = songs.get(videoId)?.audio;
        if ((audio?.state === 'none' || audio?.state === 'failed') && audio.downloadable)
          ctx.call(musicSongFetchService, { key: videoId }).catch(() => undefined);
      })
      .catch((error: unknown) =>
        setFailure(error instanceof Error ? error.message : String(error)),
      );
  };
  const drag: Drag = {
    id: dragged,
    setId: setDragged,
    drop: (parent, index) => {
      if (dragged !== undefined) edit((each) => moveStep(each, dragged, parent, index));
      setDragged(undefined);
    },
  };

  // A drag of a handle in the chart: one undo step, however many changes it reports.
  const changed = (change: StepChanged) => {
    setHistory((was) => {
      const key = `chart:${change.stepId}`;
      let next = was.present;
      if (change.durationSeconds !== undefined) {
        const seconds = change.durationSeconds;
        next = updateInterval(next, change.stepId, (each) => setSeconds(each, seconds));
      }
      const { start, end } = change.power ?? {};
      if (start !== undefined)
        next = updateInterval(next, change.stepId, (each) => setPower(each, 'from', start));
      if (end !== undefined)
        next = updateInterval(next, change.stepId, (each) => setPower(each, 'to', end));
      const committed = commit(was, next, key);
      return change.done ? seal(committed) : committed;
    });
  };

  const walk = (event: KeyboardEvent) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
    const letter = event.key.toLowerCase();
    if (letter === 'z' && !event.shiftKey) setHistory(undo);
    else if ((letter === 'z' && event.shiftKey) || letter === 'y') setHistory(redo);
    else return;
    event.preventDefault();
  };

  const latestClose = useRef(onClosed);
  latestClose.current = onClosed;
  useEffect(() => ctx.onBack(() => latestClose.current()), [ctx]);

  const diagnostics = useMemo(() => validateWorkout(workout), [workout]);
  const problems = useMemo(() => {
    const byStep = new Map<string, string[]>();
    for (const diagnostic of diagnostics) {
      if (diagnostic.at === undefined) continue;
      byStep.set(diagnostic.at, [
        ...(byStep.get(diagnostic.at) ?? []),
        reasonOf(diagnostic, workout, text),
      ]);
    }
    return byStep;
  }, [diagnostics, workout, text]);
  const general = diagnostics
    .filter((each) => each.at === undefined)
    .map((each) => reasonOf(each, workout, text));

  const metrics = useMemo(() => workoutMetrics(workout, athlete), [workout, athlete]);
  const numbers = useMemo(() => stepNumbers(workout.steps), [workout]);
  const zones = athlete.powerZones ?? defaultPowerZones();
  const chosen = selected === undefined ? undefined : findStep(workout.steps, selected);
  const chartInput = useMemo<ChartInput>(
    () => ({
      workout: { ...workout, name: workout.name || text.titleNew },
      athlete,
      variant: 'edit',
      ...(chosen === undefined ? {} : { selectedStep: chosen.id }),
    }),
    [workout, athlete, chosen, text],
  );

  const days =
    subject.kind === 'edit' ? plannedDays(calendars, OWN_LIBRARY, workout.id, localToday()) : 0;

  const save = async () => {
    if (diagnostics.length > 0 || saving) return;
    const { description, declared: _declared, ...rest } = workout;
    const taken = new Set(
      (libraries.get(OWN_LIBRARY)?.data?.workouts ?? []).map((each) => each.id),
    );
    const name = workout.name.trim();
    const prepared: Workout = {
      ...rest,
      name,
      ...(description?.trim() ? { description } : {}),
      ...(subject.kind === 'edit' ? {} : { id: uniqueWorkoutId(name, taken) }),
      ...(dirty || subject.kind !== 'edit' ? {} : { declared: _declared }),
    };
    setSaving(true);
    setFailure(undefined);
    try {
      const result = await ctx.call(trainingLibrarySaveService, {
        key: OWN_LIBRARY,
        workout: prepared,
      });
      if (result.ok) {
        onSaved(prepared.id);
        return;
      }
      setFailure(text.saveFailed(text.reasons[result.reason] ?? result.reason));
    } catch {
      setFailure(text.saveFailed(text.reasons.unavailable ?? ''));
    }
    setSaving(false);
  };

  const title =
    subject.kind === 'new'
      ? text.titleNew
      : subject.kind === 'edit'
        ? text.titleEdit(initial.name)
        : text.titleCopy(initial.name);
  const hasZoneTime = metrics.timeInZones !== undefined;
  const count = numbers.size;
  const intervalFormat = new Intl.NumberFormat(text.locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const where =
    chosen === undefined
      ? undefined
      : `${numbers.get(chosen.id) ?? ''} ${titleOf(chosen, text)}`.trim();

  return (
    <article className="we-page" data-testid="workout-editor" aria-label={title} onKeyDown={walk}>
      <EditorStyles />
      <header className="we-top">
        <nav className="we-crumbs" aria-label={text.crumb}>
          <span className="we-crumb">{text.crumb}</span>
          <h1 className="we-crumb-current">{title}</h1>
        </nav>
        <section className="we-hero" aria-label={text.about}>
          <input
            className="we-workout-input"
            value={workout.name}
            placeholder={text.name}
            aria-label={text.name}
            data-field="meta-name"
            aria-invalid={workout.name.trim() === '' ? 'true' : undefined}
            onChange={(event) =>
              edit((each) => ({ ...each, name: event.target.value }), 'meta:name')
            }
          />
          <select
            className="we-focus-chip"
            aria-label={text.focus}
            value={workout.focus ?? ''}
            data-field="meta-focus"
            onChange={(event) =>
              edit((each) => {
                const { focus: _old, ...rest } = each;
                return event.target.value === ''
                  ? rest
                  : { ...rest, focus: event.target.value as NonNullable<Workout['focus']> };
              })
            }
          >
            <option value="">{text.noFocus}</option>
            {Object.keys(text.focuses).map((focus) => (
              <option key={focus} value={focus}>
                {text.focuses[focus]}
              </option>
            ))}
          </select>
          <dl className="we-numbers" data-testid="workout-editor-numbers" aria-label={text.numbers}>
            <div>
              <dt>{text.duration}</dt>
              <dd data-testid="value">{`${metrics.durationEstimated ? '≈ ' : ''}${durationText(metrics.durationSeconds)}`}</dd>
            </div>
            <div>
              <dt>{text.trainingLoad}</dt>
              <dd data-testid="value">
                {metrics.trainingLoad === undefined ? EN_DASH : Math.round(metrics.trainingLoad)}
              </dd>
            </div>
            <div>
              <dt>{text.intensityFactor}</dt>
              <dd data-testid="value">
                {metrics.intensityFactor === undefined
                  ? EN_DASH
                  : intervalFormat.format(metrics.intensityFactor)}
              </dd>
            </div>
          </dl>
        </section>
        <div className="we-actions">
          <span
            className="we-status"
            data-testid="workout-editor-status"
            data-dirty={dirty || undefined}
            role="status"
          >
            {dirty ? text.status.dirty : text.status.clean}
          </span>
          <button
            type="button"
            className={buttonClass('secondary', 'sm', 'we-quiet')}
            data-testid="workout-editor-undo"
            disabled={history.past.length === 0}
            onClick={() => setHistory(undo)}
          >
            {text.undo}
          </button>
          <button
            type="button"
            className={buttonClass('secondary', 'sm', 'we-quiet')}
            data-testid="workout-editor-redo"
            disabled={history.future.length === 0}
            onClick={() => setHistory(redo)}
          >
            {text.redo}
          </button>
          <button
            type="button"
            className={buttonClass('secondary', 'sm')}
            data-testid="workout-editor-cancel"
            onClick={onClosed}
          >
            {text.cancel}
          </button>
          <button
            type="button"
            className={buttonClass('primary', 'sm')}
            data-testid="workout-editor-save"
            disabled={diagnostics.length > 0 || saving}
            onClick={save}
          >
            {saving ? text.saving : text.save}
          </button>
        </div>
      </header>

      {days > 0 || general.length > 0 || failure ? (
        <div className="we-messages">
          {days > 0 ? (
            <p className="we-notice" data-testid="workout-editor-notice" role="status">
              {text.plannedOn(days)}
            </p>
          ) : null}
          {general.length > 0 ? (
            <ul
              className="we-error"
              data-testid="workout-editor-problems"
              aria-label={text.problems}
            >
              {general.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          ) : null}
          {failure ? (
            <p className="we-error" role="alert" data-testid="workout-editor-failure">
              {failure}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="we-main">
        <section className="we-card we-steps-card" aria-labelledby="we-steps-heading">
          <header className="we-steps-head">
            <h2 id="we-steps-heading" className="we-label">
              {text.steps}
            </h2>
            <span className="we-hint">{text.stepCount(count)}</span>
          </header>
          {workout.steps.length === 0 ? <p className="we-hint we-empty">{text.noSteps}</p> : null}
          <StepTree
            workout={workout}
            numbers={numbers}
            problems={problems}
            selected={chosen?.id}
            folded={folded}
            fold={fold}
            actions={actions}
            drag={drag}
            text={text}
            edit={() =>
              requestAnimationFrame(() =>
                inspectorPlace.current
                  ?.querySelector<HTMLElement>(
                    'input, select, textarea, [role="radio"][aria-checked="true"]',
                  )
                  ?.focus(),
              )
            }
          />
          <AddPalette
            where={where}
            text={text}
            onAdd={(kind) =>
              actions.add((each) => {
                const step = createStep(kind, idMaker(each));
                return { workout: addAfter(each, step, chosen?.id), select: step.id };
              })
            }
          />
        </section>
        <section className="we-card we-profile" aria-labelledby="we-profile-heading">
          <header className="we-profile-head">
            <h2 id="we-profile-heading" className="we-label">
              {text.profile}
            </h2>
            <div className="we-zones-row">
              <span className="we-label">{text.timeInZones}</span>
              {hasZoneTime ? (
                <dl className="we-zones" data-testid="workout-editor-zones">
                  {zones.map((zone, index) => {
                    const seconds = metrics.timeInZones?.[index] ?? 0;
                    return (
                      <div
                        key={zone.name ?? String(zone.upTo)}
                        data-empty={seconds > 0 ? undefined : true}
                      >
                        <dt>{`Z${index + 1}`}</dt>
                        <dd data-testid="value">{seconds > 0 ? durationText(seconds) : EN_DASH}</dd>
                      </div>
                    );
                  })}
                </dl>
              ) : (
                <p className="we-hint">{text.zonesNeedFtp}</p>
              )}
            </div>
          </header>
          <Chart
            ctx={ctx}
            input={chartInput}
            label={text.chart}
            onStep={select}
            onChange={changed}
          />
        </section>
        <Inspector
          place={inspectorPlace}
          workout={workout}
          step={chosen}
          inBlock={chosen !== undefined && locate(workout, chosen.id)?.parent !== undefined}
          athlete={athlete}
          problems={problems}
          actions={actions}
          songs={songs}
          chooseSong={chooseSong}
          text={text}
        />
      </div>
    </article>
  );
}

/** Waits for the workout to start from, then hands it to the editor once. */
function EditorView({
  ctx,
  subject,
  onSaved,
  onClosed,
}: {
  readonly ctx: UiContext;
  readonly subject: WorkoutEditorSubject;
  readonly onSaved: (workoutId: string) => void;
  readonly onClosed: () => void;
}) {
  const text = useMessages(ctx, messages);
  const libraries = useStateEntries(ctx, trainingLibraryState) as ReadonlyMap<string, Library>;
  const profiles = useStateEntries(ctx, athleteProfileState);
  const choices = useStateEntries(ctx, dataSourceState);
  const athlete = useMemo(() => chosenAthlete(profiles, choices), [profiles, choices]);
  const source = startingWorkout(subject, libraries, text.copyOf, blankWorkout());
  // The draft starts from the first answer; the library changing beneath it later changes nothing.
  const [initial, setInitial] = useState<Workout>();
  useEffect(() => {
    if (initial === undefined && source.state === 'ready') setInitial(source.workout);
  }, [initial, source]);
  const latestClose = useRef(onClosed);
  latestClose.current = onClosed;
  useEffect(
    () => (initial === undefined ? ctx.onBack(() => latestClose.current()) : undefined),
    [ctx, initial],
  );

  if (initial) {
    return (
      <Editor
        ctx={ctx}
        subject={subject}
        initial={initial}
        athlete={athlete}
        text={text}
        onSaved={onSaved}
        onClosed={onClosed}
      />
    );
  }
  return (
    <article className="we-page" data-testid="workout-editor">
      <EditorStyles />
      <p className="we-hint">{source.state === 'missing' ? text.missing : text.loading}</p>
      <div className="we-actions">
        <button type="button" className={buttonClass()} onClick={onClosed}>
          {text.cancel}
        </button>
      </div>
    </article>
  );
}

/** Provides `ui.workout-editor`: one React root per drawing. A new subject starts a new draft. */
export const WorkoutEditor: UiCapabilityComponent<typeof workoutEditorCapability> = (
  container,
  ctx,
  input,
  emit,
) => {
  // React's own element inside the container: the shell empties the container when the editor is
  // released, and React must not find its children gone from under it.
  const host = document.createElement('div');
  host.style.display = 'contents';
  container.append(host);
  const root = createRoot(host);
  const draw = (subject: WorkoutEditorSubject) =>
    root.render(
      <EditorView
        key={JSON.stringify(subject)}
        ctx={ctx}
        subject={subject}
        onSaved={(workoutId) => emit('saved', { workoutId })}
        onClosed={() => emit('closed', {})}
      />,
    );
  draw(input);
  return { update: draw, release: () => root.unmount() };
};
