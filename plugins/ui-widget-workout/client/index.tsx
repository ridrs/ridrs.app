// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  activityAthleteEvent,
  activityStateChangedEvent,
  athleteProfileState,
  DEFAULT_HUD,
  DEFAULT_PROVIDER,
  dataSourceState,
  HUD_KEY,
  hudSettingsState,
  WORKOUT_INTENSITY,
  type Workout,
  type WorkoutHaltChangedPayload,
  workoutFinishedEvent,
  workoutHaltChangedEvent,
  workoutIntensityChangedEvent,
  workoutNextStepRequestedEvent,
  workoutStepChangedEvent,
} from '@ridrs/contracts';
import { zoneColour } from '@ridrs/presentation';
import type { UiComponent, UiContext } from '@ridrs/ui-sdk';
import { useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { defaultPowerZones, type TimelineSegment, workoutTimeline, zoneOf } from '@ridrs/workout';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Messages } from './i18n/en.ts';
import { messages } from './i18n/index.ts';
import { isSkipStepKey } from './skip-key.ts';

const SKIP = new URL('./assets/icons/skip-forward.svg', import.meta.url).href;

import {
  clock,
  countdownAt,
  cueAt,
  type EffortLevel,
  effortLevel,
  elapsedSeconds,
  inkOn,
  repeatLabel,
  type StepView,
  scaledEffort,
  spanOf,
  stepView,
  vivid,
  type WorkoutEntry,
  workoutEntries,
} from './model.ts';

/** The ride this widget follows: its workout may be loaded or switched during the ride (ADR 0108). */
interface Ride {
  readonly sessionId: string;
  readonly startedAt: number;
  readonly loadedAt: number;
  readonly key: string;
  readonly workout: Workout;
}

interface StepEvent {
  readonly index: number;
  readonly startedAt: number;
}

/** Where the ride's clock stands in the step; refs, because frames must not wait for a render. */
interface Track {
  sessionId?: string;
  workoutKey?: string;
  stepStartedAt?: number;
  pausedAt?: number;
  pausedMs: number;
  /** Whether `pausedAt` is the start of a halt of the workout (ADR 0113), not of a pause. */
  halting?: boolean;
}

const NBSP = ' ';

/**
 * Reads the workout of the ride and where the player is in it, and counts the time in the step
 * from the frames' clock. It never drives: the player decides when a step changes.
 */
function useWorkoutRide(ctx: UiContext) {
  const [ride, setRide] = useState<Ride>();
  const [ftpOf, setFtpOf] = useState<{ sessionId: string; ftp: number }>();
  const [step, setStep] = useState<StepEvent>();
  const [finishedAt, setFinishedAt] = useState<number>();
  const rowRef = useRef<HTMLDivElement>(null);
  const [elapsed, setElapsed] = useState(0);
  const [paused, setPaused] = useState(false);
  const [halt, setHalt] = useState<WorkoutHaltChangedPayload>();
  const [intensity, setIntensity] = useState<{ at: number; percent: number }>();
  const track = useRef<Track>({ pausedMs: 0 });

  useEffect(() => {
    const stopState = ctx.events.subscribe(activityStateChangedEvent, ({ payload, timestamp }) => {
      if (payload.state === 'idle' || payload.state === 'finished') {
        track.current = { pausedMs: 0 };
        setRide(undefined);
        return;
      }
      const workout = payload.workout?.workout;
      const key = workout ? JSON.stringify(workout) : undefined;
      const newSession = track.current.sessionId !== payload.sessionId;
      if (newSession || track.current.workoutKey !== key) {
        track.current = {
          sessionId: payload.sessionId,
          ...(key === undefined ? {} : { workoutKey: key }),
          pausedMs: 0,
        };
        setStep(undefined);
        setFinishedAt(undefined);
        setIntensity(undefined);
        setHalt(undefined);
        setElapsed(0);
      }
      setPaused(payload.state === 'paused');
      const now = track.current;
      if (payload.state === 'paused') {
        now.pausedAt ??= payload.pausedAt;
      } else if (now.pausedAt !== undefined && payload.resumedAt !== undefined && !now.halting) {
        // The step held while the ride stood: its clock does not count that time.
        now.pausedMs += Math.max(0, payload.resumedAt - now.pausedAt);
        now.pausedAt = undefined;
      }
      setRide((was) =>
        !workout || !key
          ? undefined
          : was?.sessionId === payload.sessionId && was.key === key
            ? was
            : {
                sessionId: payload.sessionId,
                startedAt: payload.startedAt,
                loadedAt: was?.sessionId === payload.sessionId ? timestamp : payload.startedAt,
                key,
                workout,
              },
      );
    });
    const stopAthlete = ctx.events.subscribe(activityAthleteEvent, ({ payload }) => {
      if (payload.athlete.ftp !== undefined) {
        setFtpOf({ sessionId: payload.sessionId, ftp: payload.athlete.ftp });
      }
    });
    const stopStep = ctx.events.subscribe(workoutStepChangedEvent, ({ payload }) => {
      rowRef.current?.style.setProperty('--p', '0');
      track.current.stepStartedAt = payload.startedAt;
      track.current.pausedMs = 0;
      if (track.current.pausedAt !== undefined) {
        track.current.pausedAt = Math.max(track.current.pausedAt, payload.startedAt);
      }
      setStep({ index: payload.index, startedAt: payload.startedAt });
      setElapsed(0);
    });
    const stopFinished = ctx.events.subscribe(workoutFinishedEvent, ({ payload }) =>
      setFinishedAt(payload.at),
    );
    // While the workout halts, the step's time stands, as in a pause.
    const stopHalt = ctx.events.subscribe(workoutHaltChangedEvent, ({ payload, timestamp }) => {
      const now = track.current;
      if (payload.state !== 'running') {
        now.pausedAt ??= timestamp;
        now.halting = true;
      } else if (now.halting) {
        if (now.pausedAt !== undefined) {
          now.pausedMs += Math.max(0, timestamp - now.pausedAt);
          now.pausedAt = undefined;
        }
        now.halting = false;
      }
      setHalt(payload);
    });
    const stopIntensity = ctx.events.subscribe(
      workoutIntensityChangedEvent,
      ({ payload, timestamp }) => setIntensity({ at: timestamp, percent: payload.percent }),
    );
    const stopFrames = ctx.frames.onFrame(({ time }) => {
      const { stepStartedAt, pausedAt, pausedMs } = track.current;
      if (stepStartedAt === undefined) return;
      const row = rowRef.current;
      const duration = Number(row?.dataset.duration);
      if (row && duration > 0) {
        const fraction = ((pausedAt ?? time) - stepStartedAt - pausedMs) / (duration * 1000);
        row.style.setProperty('--p', String(Math.max(0, Math.min(1, fraction))));
      }
      // Whole seconds only: the chart and the clock need no more, and React skips an equal state.
      setElapsed(elapsedSeconds({ now: time, stepStartedAt, pausedAt, pausedMs }));
    });
    return () => {
      stopState();
      stopAthlete();
      stopStep();
      stopFinished();
      stopHalt();
      stopIntensity();
      stopFrames();
    };
  }, [ctx]);

  // An event of an earlier ride or an earlier workout in this ride is ignored.
  const thisStep = ride && step && step.startedAt >= ride.loadedAt ? step : undefined;
  const finished =
    ride &&
    finishedAt !== undefined &&
    finishedAt >= ride.loadedAt &&
    (thisStep === undefined || finishedAt >= thisStep.startedAt);
  const ftp = ride && ftpOf?.sessionId === ride.sessionId ? ftpOf.ftp : undefined;
  // Every loaded workout starts at 100 %; an intensity of an earlier workout is ignored.
  const percent =
    ride && intensity && intensity.at >= ride.loadedAt
      ? intensity.percent
      : WORKOUT_INTENSITY.default;
  return {
    ride,
    ftp,
    rowRef,
    step: thisStep,
    finished: finished === true,
    elapsed,
    paused,
    halt: ride ? halt : undefined,
    intensity: percent,
  };
}

/** What a halted workout asks of the rider (ADR 0113). */
function haltText(halt: WorkoutHaltChangedPayload, text: Messages): string {
  if (halt.state === 'halted') {
    return text.halted;
  }
  return halt.waiting ? text.haltWaiting : text.haltCountdown(halt.secondsLeft ?? 5);
}

/** "288 W", "125 → 188 W", "Free ride", "150 bpm": what a segment asks, watts only. */
function targetText(step: StepView, text: Messages): string {
  const { effort } = step;
  switch (effort.kind) {
    case 'free':
      return text.freeRide;
    case 'max-effort':
      return text.maxEffort;
    case 'heart-rate':
      return text.heartRate(effort.bpm);
    case 'none':
      return '';
    case 'power':
      return effort.watts
        ? `${effort.watts}${NBSP}W`
        : effort.percent
          ? `${effort.percent}${NBSP}%`
          : '';
  }
}

/** "4 min", "1 min 30 s", "2.5 km": how long a segment lasts. */
function lengthText(step: StepView, text: Messages): string {
  const { duration } = step;
  switch (duration.kind) {
    case 'time':
      return text.span(spanOf(duration.seconds));
    case 'distance':
      return text.distance(duration.meters);
    case 'energy':
      return text.energy(duration.kilocalories);
    case 'open':
      return text.untilNext;
  }
}

/** Target visible line budget in the list, kept steady near the end by backfilling done entries. */
const WINDOW_LINES = 10;

const WORKOUT_CSS = `
.wk { box-sizing: border-box; display: flex; flex-direction: column; gap: 0; padding: 7px 10px;
  color: var(--ridrs-text, #f1f5f9); font-family: var(--ridrs-font-text); font-variant-numeric: tabular-nums;
  line-height: 1.15; dynamic-range-limit: no-limit; }
.wk-head { display: flex; align-items: baseline; padding: 0 0 6px; }
.wk-heading { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 15px; font-weight: 600; letter-spacing: -.015em; line-height: 1.2; color: #ffffff; }
.wk-total { display: inline-flex; align-items: center; gap: 5px; font-family: var(--ridrs-font-mono);
  font-size: 14px; font-weight: 600; color: var(--ridrs-text-muted, #b0bdd1); }
.wk-total svg { width: 13px; height: 13px; opacity: .85; }
.wk-list { list-style: none; margin: 0 -10px; padding: 0; border-top: 1px solid rgb(148 163 184 / .14);
  display: flex; flex-direction: column; gap: 0; }
.wk-block .wk-list { margin: 0; border-top: 0; }
.wk-block-item { list-style: none; margin: 0; padding: 0; }
/* Repeat block: up to two levels deep, flush right edge, continuous 6 px spine bar on the left. */
.wk-block { position: relative; padding: 0 0 0 8px;
  background: rgb(13 25 45 / .45); display: flex; flex-direction: column; gap: 0; }
.wk-block[data-state="done"] { opacity: .45; }
.wk-block[data-state="done"] .wk-block, .wk-block[data-state="done"] .wk-step[data-state="done"] { opacity: 1; }
.wk-block-spine { position: absolute; left: 0; top: 1px; bottom: 1px; width: 6px; border-radius: 2px;
  background: linear-gradient(180deg, #64748b, #475569); pointer-events: none; }
.wk-block[data-state="active"] > .wk-block-spine {
  background: linear-gradient(180deg, #fbbf24, #f59e0b);
  box-shadow: 0 0 10px rgb(245 158 11 / .3); }
.wk-block-head { display: flex; align-items: center; justify-content: space-between; gap: 8px;
  min-height: 26px; padding: 2px 10px 2px 5px; border-bottom: 1px solid rgb(148 163 184 / .13); }
.wk-block-time { font-size: 13px; font-weight: 500; color: var(--ridrs-text-muted, #b0bdd1); white-space: nowrap; }
.wk-block-head[data-state="active"] .wk-block-time { font-size: 15px; font-weight: 600;
  letter-spacing: -.015em; color: #ffffff; }
.wk-counter-pill { display: inline-flex; align-items: center; justify-content: center;
  padding: 1.5px 8px; border-radius: 999px; background: rgb(148 163 184 / .18);
  font-size: 11.5px; font-weight: 600; line-height: 1.15; letter-spacing: .02em; color: #e2e8f0; white-space: nowrap; }
.wk-block-head[data-state="active"] .wk-counter-pill {
  background: var(--ridrs-accent, #ccff00); color: var(--ridrs-on-accent, #07090e);
  box-shadow: 0 0 10px rgb(204 255 0 / .25); }
/* Step row: compact flush row with 1 px divider and 6 px left zone cap. */
.wk-step { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center;
  column-gap: 8px; min-height: 26px; padding: 2px 10px 2px 13px;
  border-bottom: 1px solid rgb(148 163 184 / .13); overflow: hidden; font-size: 13px; font-weight: 500; }
.wk-step[data-state="done"] { opacity: .45; }
.wk-zone-cap { position: absolute; left: 0; top: 1px; bottom: 1px; width: 6px; border-radius: 2px;
  background: var(--lit); pointer-events: none; }
.wk-len { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #cbd5e1; }
.wk-target { white-space: nowrap; font-size: 14px; font-weight: 600; color: #f8fafc; }
/* The step being ridden: compact zone-tinted row with left cap and a wash behind the text. */
.wk-step[data-state="current"] { display: block; padding: 0; }
.wk-cur { position: relative; padding: 8px 10px 7px 14px; overflow: hidden;
  background: color-mix(in srgb, var(--hue) 12%, #0e1424); }
.wk-cur .wk-zone-cap { top: 1px; bottom: 0; width: 7px; border-radius: 2px 0 0 2px; }
.wk-tint { position: absolute; inset: 0 auto 0 0; width: calc(100% * var(--p, 0)); pointer-events: none;
  background: linear-gradient(90deg, color-mix(in srgb, var(--lit) 6%, transparent), color-mix(in srgb, var(--lit) 19%, transparent));
  box-shadow: inset -2px 0 color-mix(in srgb, var(--lit) 55%, transparent); }
.wk-layer { position: relative; display: flex; align-items: center; justify-content: space-between;
  gap: 8px; color: #ffffff; }
.wk-layer .wk-target { font-size: 20px; font-weight: 600; letter-spacing: -.02em; line-height: 1; color: #ffffff; }
.wk-clock { display: inline-grid; align-items: center; font-size: 21px; font-weight: 600;
  letter-spacing: -.02em; line-height: 1; color: #ffffff; }
.wk-left { grid-area: 1 / 1; }
.wk-countdown { grid-area: 1 / 1; position: relative; top: 1.5px;
  font-family: var(--ridrs-font-display, var(--ridrs-font-text));
  font-style: italic; font-size: 22px; font-weight: 600; line-height: 1; color: var(--ridrs-accent, #ccff00); }
.wk-countdown:empty { display: none; }
.wk[data-preview] .wk-cur[data-counting] .wk-countdown { animation: none; }
.wk[data-preview] .wk-tint { --p: .9; }
.wk-cur[data-counting] .wk-left { visibility: hidden; }
.wk-cur[data-counting] .wk-countdown { animation: wk-tick 1s ease-out infinite; transform-origin: left center; }
@keyframes wk-tick { from { transform: scale(1.25); } to { transform: scale(1); } }
/* A cue: for its time in the middle of the screen, a flat frosted banner with zone edge. */
.wk-cue { position: absolute; top: 40%; left: 50%; transform: translateX(-50%); box-sizing: border-box;
  width: max-content; max-width: min(70%, 760px); pointer-events: none; text-align: center; }
.wk-cue:empty { display: none; }
.wk-cue-card { display: block; padding: 13px 26px; border-radius: var(--ridrs-radius, 12px);
  background-color: rgb(8 13 22 / .78);
  backdrop-filter: blur(16px) saturate(140%); -webkit-backdrop-filter: blur(16px) saturate(140%);
  color: #ffffff;
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--lit) 55%, transparent), 0 16px 36px -10px rgb(0 0 0 / .55);
  font-family: var(--ridrs-font-display, var(--ridrs-font-text)); font-style: italic; font-weight: 600;
  font-size: clamp(22px, 2.4vw, 34px); line-height: 1.2; text-wrap: balance;
  animation: wk-cue-in .28s ease-out; }
@keyframes wk-cue-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
  .wk-cue-card { animation: none; }
  .wk-l-bar { transition: none; }
  .wk-cur[data-counting] .wk-countdown { animation: none; }
}
.wk-done { padding: 6px 0; border-top: 1px solid rgb(148 163 184 / .14);
  font-family: var(--ridrs-font-display, var(--ridrs-font-text)); font-style: italic;
  font-size: 18px; font-weight: 600; color: var(--ridrs-accent, #ccff00); }
/* The footer: the step the ride is in, the time left in the workout in the middle, the intensity. */
.wk-foot { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 10px; padding: 6px 0 0; }
.wk-pos { justify-self: start; font-family: var(--ridrs-font-display, var(--ridrs-font-text)); font-style: italic; font-size: 15.5px;
  font-weight: 600; letter-spacing: .02em; color: #ffffff; line-height: 1; }
.wk-pos-of { font-size: 13.5px; font-weight: 500; color: var(--ridrs-text-muted, #b0bdd1); }
.wk-int-val { justify-self: end; font-size: 14px; font-weight: 600; color: var(--ridrs-text-muted, #b0bdd1); }
.wk-foot[data-changed] .wk-int-val { color: var(--ridrs-accent, #ccff00); }
`;

/** No zone (no FTP, heart rate, free ride): the gauges' neutral blue. */
const NEUTRAL = '#38bdf8';

/** The hue of a zone (dimmed, for `color-mix`), its light in Display P3 and the ink on it. */
function zoneStyle(zone: number | undefined, count: number): CSSProperties {
  const hex = zone === undefined ? NEUTRAL : zoneColour(zone, count);
  return { '--hue': hex, '--lit': vivid(hex), '--ink': inkOn(hex) } as CSSProperties;
}

/** The power zones the steps are coloured by: those of the chosen profile, else Coggan's. */
function usePowerZones(ctx: UiContext) {
  const profiles = useStateEntries(ctx, athleteProfileState);
  const chosen =
    useStateEntries(ctx, dataSourceState).get('athlete.profile')?.provider ?? DEFAULT_PROVIDER;
  const zones = profiles.get(chosen)?.data?.powerZones;
  return useMemo(() => zones ?? defaultPowerZones(), [zones]);
}

/** Where the ride stands in the current segment: the time left in it, its fill and 3-2-1. */
interface Live {
  readonly rowRef: React.RefObject<HTMLDivElement | null>;
  readonly duration: number;
  readonly remaining: number | undefined;
  readonly percent: number;
  readonly countdown: number | undefined;
}

/** One step pill row: its length on the left and target on the right; larger when being ridden. */
function StepRow({
  step,
  state,
  zone,
  zoneCount,
  live,
  text,
}: {
  readonly step: StepView;
  readonly state: 'done' | 'current' | 'coming';
  readonly zone: number | undefined;
  readonly zoneCount: number;
  readonly live?: Live;
  readonly text: Messages;
}) {
  if (!live) {
    return (
      <li
        className="wk-step"
        data-entry="step"
        data-state={state}
        style={zoneStyle(zone, zoneCount)}
      >
        <span className="wk-zone-cap" aria-hidden="true" />
        <span className="wk-len" data-part="length">
          {lengthText(step, text)}
        </span>{' '}
        <span className="wk-target" data-part="target">
          {targetText(step, text)}
        </span>
      </li>
    );
  }
  const { remaining, percent, countdown } = live;

  return (
    <li
      className="wk-step"
      data-entry="step"
      data-state={state}
      data-testid="workout-step"
      {...(zone === undefined ? {} : { 'data-zone': String(zone) })}
      style={zoneStyle(zone, zoneCount)}
    >
      <div
        ref={live.rowRef}
        data-duration={live.duration}
        className="wk-cur"
        data-testid="workout-now"
        {...(countdown === undefined ? {} : { 'data-counting': '' })}
        {...(remaining === undefined
          ? {}
          : {
              role: 'progressbar',
              'aria-label': text.barLabel,
              'aria-valuemin': 0,
              'aria-valuemax': 100,
              'aria-valuenow': percent,
              'aria-valuetext': text.left(clock(remaining)),
            })}
      >
        {remaining !== undefined && <span className="wk-tint" aria-hidden="true" />}
        <span className="wk-zone-cap" aria-hidden="true" />
        <div className="wk-layer">
          <span className="wk-clock">
            <span
              className="wk-left"
              data-part="time"
              data-testid="workout-time-left"
              aria-hidden={true}
            >
              {remaining === undefined ? lengthText(step, text) : clock(remaining)}
            </span>
            <span
              className="wk-countdown"
              data-testid="workout-countdown"
              role="status"
              aria-label={countdown === undefined ? undefined : text.countdown(countdown)}
            >
              {countdown}
            </span>
          </span>{' '}
          <span className="wk-target" data-part="target">
            {targetText(step, text)}
          </span>
        </div>
      </div>
    </li>
  );
}

function EntryItem({
  entry,
  ftp,
  zones,
  zoneCount,
  current,
  live,
  progress,
  text,
}: {
  readonly entry: WorkoutEntry;
  readonly ftp: number | undefined;
  readonly zones: readonly (number | undefined)[];
  readonly zoneCount: number;
  readonly current: TimelineSegment | undefined;
  readonly live: Live | undefined;
  readonly progress: number;
  readonly text: Messages;
}) {
  if (entry.kind === 'step') {
    const { segment, state } = entry;
    return (
      <StepRow
        step={stepView(segment, ftp)}
        state={state}
        zone={zones[segment.index]}
        zoneCount={zoneCount}
        {...(segment === current && live ? { live } : {})}
        text={text}
      />
    );
  }

  const label = repeatLabel(entry.count, entry.round);
  const active = entry.state === 'active';
  const blockLeft = Math.max(0, entry.endSeconds - progress);
  return (
    <li className="wk-block-item">
      <div className="wk-block" data-state={entry.state}>
        <span className="wk-block-spine" aria-hidden="true" />
        <div className="wk-block-head" data-entry="repeat" data-state={entry.state}>
          <span className="wk-block-time" data-part={active ? 'time' : 'length'}>
            {active ? clock(blockLeft) : text.span(spanOf(entry.durationSeconds))}
          </span>{' '}
          <span
            className="wk-counter-pill"
            data-part="repeat"
            aria-label={entry.round !== undefined ? text.round(label) : undefined}
          >
            {label}
          </span>
        </div>
        <ol className="wk-list">
          {entry.steps.map((child) => (
            <EntryItem
              key={child.kind === 'step' ? child.segment.index : child.id}
              entry={child}
              ftp={ftp}
              zones={zones}
              zoneCount={zoneCount}
              current={current}
              live={live}
              progress={progress}
              text={text}
            />
          ))}
        </ol>
      </div>
    </li>
  );
}

const CLOCK_ICON = (
  <svg viewBox="0 0 12 12" aria-hidden="true">
    <circle cx="6" cy="6" r="5" fill="none" stroke="currentColor" strokeWidth="1.4" />
    <path
      d="M6 3.2V6l1.9 1.3"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * S skips the step anywhere on the screen (ADR 0175), as + and - change the target or the gear:
 * the widget only asks; the workout player decides, also whether a paused ride skips nothing.
 */
function useSkipStepKey(ctx: UiContext, active: boolean): void {
  useEffect(() => {
    if (!active) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isSkipStepKey(event)) return;
      event.preventDefault();
      ctx.events.publish(workoutNextStepRequestedEvent, {});
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [ctx, active]);
}

function WorkoutView({ ctx }: { readonly ctx: UiContext }) {
  const current = useWorkoutRide(ctx);
  useSkipStepKey(ctx, current.ride !== undefined && !current.finished);
  return <WorkoutPanel ctx={ctx} currentRide={current} />;
}

// A short nested set, frozen three seconds before the next step. No ride listeners or skip keys.
function Preview({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const rowRef = useRef<HTMLDivElement>(null);
  const interval = (id: string, watts: number) =>
    ({
      kind: 'interval',
      id,
      duration: { kind: 'time', seconds: 30 },
      effort: { kind: 'target', primary: { unit: 'watts', start: { low: watts, high: watts } } },
    }) as const;
  const workout: Workout = {
    format: 'ridrs-workout',
    version: 1,
    id: 'preview',
    name: text.title,
    sport: 'virtual-ride',
    source: { kind: 'builtin' },
    steps: [
      {
        kind: 'repeat',
        id: 'set',
        until: { kind: 'count', reps: 2 },
        steps: [
          {
            kind: 'repeat',
            id: 'pair',
            until: { kind: 'count', reps: 3 },
            steps: [interval('on', 205), interval('off', 135)],
          },
          interval('rest', 95),
        ],
      },
    ],
  };
  return (
    <WorkoutPanel
      ctx={ctx}
      preview
      currentRide={{
        ride: { sessionId: 'preview', startedAt: 0, loadedAt: 0, key: 'preview', workout },
        ftp: 250,
        rowRef,
        step: { index: 2, startedAt: 0 },
        finished: false,
        elapsed: 27,
        paused: false,
        halt: undefined,
        intensity: WORKOUT_INTENSITY.default,
      }}
    />
  );
}

export const WorkoutPreview: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<Preview ctx={ctx} />);
  return () => root.unmount();
};

function WorkoutPanel({
  ctx,
  currentRide,
  preview,
}: {
  readonly preview?: boolean;
  readonly ctx: UiContext;
  readonly currentRide: ReturnType<typeof useWorkoutRide>;
}) {
  const text = useMessages(ctx, messages);
  const hud = useStateEntries(ctx, hudSettingsState).get(HUD_KEY) ?? DEFAULT_HUD;
  const { ride, ftp, rowRef, step, finished, elapsed, paused, halt, intensity } = currentRide;
  const powerZones = usePowerZones(ctx);
  const timeline = useMemo(() => {
    if (!ride) return undefined;
    // The targets as the trainer holds them: at the workout's intensity.
    const plain = workoutTimeline(ride.workout);
    return {
      ...plain,
      segments: plain.segments.map((segment) => ({
        ...segment,
        effort: scaledEffort(segment.effort, intensity),
      })),
    };
  }, [ride, intensity]);
  const levels = useMemo<readonly EffortLevel[]>(
    () => timeline?.segments.map((segment) => effortLevel(segment.effort, ftp)) ?? [],
    [timeline, ftp],
  );
  const zones = useMemo(
    () =>
      levels.map((level) =>
        level.percentFtp === undefined ? undefined : zoneOf(level.percentFtp, powerZones),
      ),
    [levels, powerZones],
  );
  if (!ride || !timeline) return null;

  const zoneCount = powerZones.length;
  const { segments } = timeline;
  const current: TimelineSegment | undefined = finished || !step ? undefined : segments[step.index];
  const at = finished ? segments.length : current ? current.index + 1 : 0;
  const shown = finished
    ? []
    : workoutEntries(segments, current?.index, WINDOW_LINES, hud.repeatDepth);

  const currentZone = current ? zones[current.index] : undefined;
  const timed = current?.duration.kind === 'time';
  const inStep = current ? Math.min(elapsed, current.durationSeconds) : 0;
  const remaining = current && timed ? current.durationSeconds - inStep : undefined;
  const live: Live | undefined = current
    ? {
        rowRef,
        duration: timed ? current.durationSeconds : 0,
        remaining,
        percent:
          timed && current.durationSeconds > 0
            ? Math.round((inStep / current.durationSeconds) * 100)
            : 0,
        // While a song plays, the song counts (ADR 0115): the widget does not count over it.
        countdown:
          !hud.countdown ||
          timeline.music.some(
            (song) =>
              current.startSeconds < song.repeatEndSeconds &&
              current.startSeconds + current.durationSeconds > song.startSeconds,
          )
            ? undefined
            : countdownAt(remaining, current.index + 1 < segments.length),
      }
    : undefined;
  // A cue shows for its time in the middle of the screen; a pause has that place to itself, and
  // a halt of the workout says there how to go on.
  const note =
    !current || paused
      ? undefined
      : halt && halt.state !== 'running'
        ? haltText(halt, text)
        : cueAt(current.cues, elapsed)?.text;
  const progress = finished ? timeline.durationSeconds : (current?.startSeconds ?? 0) + inStep;
  const totalLeft = Math.max(0, timeline.durationSeconds - progress);

  return (
    <>
      <style>{WORKOUT_CSS}</style>
      <section
        data-testid="widget-workout"
        data-status="available"
        aria-label={text.title}
        className="wk"
        data-preview={preview}
        data-hud-part="intervals"
        style={{
          position: 'absolute',
          // Top left, below the window's title bar; at the top edge in fullscreen.
          top: 'var(--ridrs-hud-inset-top)',
          left: 16,
          width: 'clamp(264px, 20vw, 296px)',
          maxHeight:
            'calc(100% - var(--ridrs-hud-inset-top) - var(--ridrs-hud-inset-bottom-left, 16px))',
          overflow: 'hidden',
          borderRadius: 'var(--ridrs-radius)',
          backgroundColor: 'rgb(8 15 29 / .86)',
          backgroundImage:
            'radial-gradient(110% 60% at 92% 0%, rgb(14 165 233 / .14), transparent 58%)',
          backdropFilter: 'blur(18px) saturate(145%)',
          WebkitBackdropFilter: 'blur(18px) saturate(145%)',
          boxShadow: 'inset 0 0 0 1px rgb(148 163 184 / .12), 0 16px 36px -10px rgb(0 0 0 / .6)',
          pointerEvents: 'none',
        }}
      >
        <header className="wk-head">
          <span className="wk-heading" data-testid="workout-name">
            {ride.workout.name}
          </span>
        </header>

        {finished ? (
          <div data-testid="workout-done" role="status" className="wk-done">
            {text.done}
          </div>
        ) : (
          <ol className="wk-list" data-testid="workout-segments" aria-label={text.segmentsLabel}>
            {shown.map((entry) => (
              <EntryItem
                key={entry.kind === 'step' ? `s-${entry.segment.index}` : `r-${entry.id}`}
                entry={entry}
                ftp={ftp}
                zones={zones}
                zoneCount={zoneCount}
                current={current}
                live={live}
                progress={progress}
                text={text}
              />
            ))}
          </ol>
        )}
        <footer
          className="wk-foot"
          data-testid="workout-intensity"
          {...(intensity === WORKOUT_INTENSITY.default ? {} : { 'data-changed': '' })}
        >
          <span
            className="wk-pos"
            data-testid="workout-position"
            aria-label={text.positionLabel(at, segments.length)}
          >
            {at}
            <span className="wk-pos-of">{`/${segments.length}`}</span>
          </span>{' '}
          <span
            className="wk-total"
            data-testid="workout-total-left"
            title={text.totalLeft}
            aria-label={`${text.totalLeft} ${clock(totalLeft)}`}
          >
            {CLOCK_ICON}
            {clock(totalLeft)}
          </span>{' '}
          <span
            className="wk-int-val"
            data-testid="workout-intensity-value"
            title={text.intensity}
            aria-label={`${text.intensity} ${intensity}${NBSP}%`}
          >
            {`${intensity}${NBSP}%`}
          </span>
        </footer>
      </section>
      <div
        className="wk-cue"
        data-testid="workout-note"
        role="status"
        style={zoneStyle(currentZone, zoneCount)}
      >
        {note ? (
          <span key={note} className="wk-cue-card">
            {note}
          </span>
        ) : null}
      </div>
    </>
  );
}

/**
 * "Next step", a round control of the activity screen between Pause and Finish ride
 * (`activity/control`, ADR 0175), drawn like them, for the arrows and Enter or the controller
 * (AGENTS.md rule 12). It is there only while a workout runs and is not done; it asks, as S does,
 * and the workout player decides.
 */
function NextStepView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const { ride, finished } = useWorkoutRide(ctx);
  if (!ride || finished) return null;
  return (
    <button
      type="button"
      aria-label={text.nextStep}
      title={text.nextStepTip}
      data-testid="workout-next-step"
      onClick={() => ctx.events.publish(workoutNextStepRequestedEvent, {})}
      style={{
        width: 56,
        height: 56,
        borderRadius: '50%',
        display: 'grid',
        placeItems: 'center',
        padding: 0,
        border: 0,
        background: 'var(--ridrs-card-quiet)',
        boxShadow: 'var(--ridrs-edge), var(--ridrs-shadow)',
        color: 'var(--ridrs-text)',
        cursor: 'pointer',
      }}
    >
      <span
        aria-hidden="true"
        style={
          {
            width: 24,
            height: 24,
            background: 'currentColor',
            mask: `url("${SKIP}") center / contain no-repeat`,
            WebkitMask: `url("${SKIP}") center / contain no-repeat`,
          } as CSSProperties
        }
      />
    </button>
  );
}

export const NextStepButton: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<NextStepView ctx={ctx} />);
  return () => root.unmount();
};

export const WorkoutWidget: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<WorkoutView ctx={ctx} />);
  return () => root.unmount();
};
