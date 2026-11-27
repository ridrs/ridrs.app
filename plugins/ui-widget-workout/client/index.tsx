// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  activityAthleteEvent,
  activityStateChangedEvent,
  athleteProfileState,
  DEFAULT_PROVIDER,
  dataSourceState,
  WORKOUT_INTENSITY,
  type Workout,
  type WorkoutHaltChangedPayload,
  workoutFinishedEvent,
  workoutHaltChangedEvent,
  workoutIntensityChangedEvent,
  workoutStepChangedEvent,
} from '@ridrs/contracts';
import type { UiComponent, UiContext } from '@ridrs/ui-sdk';
import { useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { defaultPowerZones, type TimelineSegment, workoutTimeline, zoneOf } from '@ridrs/workout';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Messages } from './i18n/en.ts';
import { messages } from './i18n/index.ts';
import {
  clock,
  countdownAt,
  cueAt,
  type ListItem,
  type EffortLevel,
  effortLevel,
  elapsedSeconds,
  inkOn,
  scaledEffort,
  spanOf,
  repeatText,
  type StepView,
  stepView,
  vivid,
  workoutList,
  zoneColour,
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
    const stopIntensity = ctx.events.subscribe(workoutIntensityChangedEvent, ({ payload, timestamp }) =>
      setIntensity({ at: timestamp, percent: payload.percent }),
    );
    const stopFrames = ctx.frames.onFrame(({ time }) => {
      const { stepStartedAt, pausedAt, pausedMs } = track.current;
      if (stepStartedAt === undefined) return;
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
    ride && intensity && intensity.at >= ride.loadedAt ? intensity.percent : WORKOUT_INTENSITY.default;
  return {
    ride,
    ftp,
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
      return effort.watts ? `${effort.watts}${NBSP}W` : effort.percent ? `${effort.percent}${NBSP}%` : '';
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

/** How many steps follow the entry being ridden in the list. */
const COMING = 5;

/**
 * Flat, lean frosted HUD look matching `ui-hud-gauges` (`HUD_PANEL_GLASS`): one outer 11 px /
 * 14 px padding grid, no nested row cards. Every step is a one-line row bleeding to the panel's
 * left edge with its zone's line along its full height; the left column holds the count of a
 * repeat ("5×", "3/5" while the ride is in it).
 */
const WORKOUT_CSS = `
.wk { box-sizing: border-box; display: flex; flex-direction: column; gap: 7px; padding: 11px 14px;
  color: var(--ridrs-text, #f1f5f9); font-family: var(--ridrs-font-text); font-variant-numeric: tabular-nums;
  line-height: 1.15; dynamic-range-limit: no-limit; }
.wk-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.wk-kicker { font-family: var(--ridrs-font-mono); font-size: var(--ridrs-size-label, 11px); font-weight: 500;
  letter-spacing: .1em; text-transform: uppercase; color: var(--ridrs-info, #00f0ff); line-height: 1.15; }
.wk-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; padding: 0; }
.wk-heading { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 14px; font-weight: 500; line-height: 1.25; color: #f1f5f9; }
.wk-total { flex-shrink: 0; display: inline-flex; align-items: center; gap: 5px; font-family: var(--ridrs-font-mono);
  font-size: 13px; font-weight: 500; color: var(--ridrs-text-muted, #b0bdd1); }
.wk-total svg { width: 12px; height: 12px; opacity: .8; }
.wk-list { --count: 0px; list-style: none; margin: 0; padding: 3px 0; border-top: 1px solid rgb(255 255 255 / .08);
  display: flex; flex-direction: column; gap: 6px; }
.wk-list[data-repeats] { --count: 38px; }
.wk-item { position: relative; margin: 0 -14px; }
.wk-count { position: absolute; top: 0; bottom: 0; left: 14px; width: var(--count); display: flex; align-items: center;
  font-family: var(--ridrs-font-display, var(--ridrs-font-text)); font-style: italic; font-size: 13px; font-weight: 600;
  letter-spacing: .02em; color: var(--ridrs-text-muted, #b0bdd1); pointer-events: none; }
/* A repeat's rows held together by a faint bracket beside its count. */
.wk-item[data-repeat] .wk-count::after { content: ""; position: absolute; top: 4px; bottom: 4px; right: 8px;
  width: 4px; border: 1px solid rgb(255 255 255 / .22); border-left: 0; border-radius: 0 3px 3px 0; }
.wk-item[data-riding] .wk-count { color: #ffffff; }
.wk-rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
.wk-row { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center;
  column-gap: 8px; min-height: 25px; padding: 0 14px 0 calc(11px + var(--count)); border-left: 3px solid var(--lit);
  background: none; font-size: 13px; font-weight: 500; }
.wk-row[data-state="done"] { opacity: .42; }
.wk-len { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ridrs-text-muted, #b0bdd1); }
.wk-target { white-space: nowrap; font-size: 13px; font-weight: 500; color: #e2e8f0; }
/* The step being ridden: one line, larger, a band in its zone's hue and a 2 px progress line. */
.wk-row[data-state="current"] { display: block; padding: 0; }
.wk-cur { position: relative; padding: 6px 14px 8px calc(11px + var(--count)); border-radius: 0;
  background: linear-gradient(90deg, color-mix(in srgb, var(--hue) 20%, transparent) 0%, transparent 92%); }
.wk-bar { position: absolute; left: 0; bottom: 0; height: 2px; width: calc(100% * var(--p, 0));
  background: var(--lit); transition: width 1s linear; pointer-events: none; }
.wk-layer { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center;
  column-gap: 8px; color: #ffffff; }
.wk-layer .wk-target { font-size: 20px; font-weight: 500; letter-spacing: -.015em; color: #ffffff; }
.wk-clock { position: relative; font-size: 20px; font-weight: 500; letter-spacing: -.015em; line-height: 1.05; color: #ffffff; }
.wk-countdown { position: absolute; left: 0; bottom: 0; font-family: var(--ridrs-font-display, var(--ridrs-font-text));
  font-style: italic; font-size: 22px; font-weight: 600; color: var(--ridrs-accent, #ccff00); }
.wk-countdown:empty { display: none; }
.wk-cur[data-counting] .wk-left { visibility: hidden; }
.wk-cur[data-counting] .wk-countdown { animation: wk-tick 1s ease-out infinite; transform-origin: left bottom; }
@keyframes wk-tick { from { transform: scale(1.25); } to { transform: scale(1); } }
/* A cue: for its time in the middle of the screen, a flat frosted banner with zone edge. */
.wk-cue { position: absolute; top: 40%; left: 50%; transform: translateX(-50%); box-sizing: border-box;
  width: max-content; max-width: min(70%, 760px); pointer-events: none; text-align: center; }
.wk-cue:empty { display: none; }
.wk-cue-card { display: block; padding: 13px 26px 13px 30px; border-radius: var(--ridrs-radius, 12px);
  background-color: rgb(8 13 22 / .78);
  backdrop-filter: blur(16px) saturate(140%); -webkit-backdrop-filter: blur(16px) saturate(140%);
  color: #ffffff;
  box-shadow: inset 3px 0 0 var(--lit), inset 0 0 0 1px rgb(255 255 255 / .1), 0 16px 36px -10px rgb(0 0 0 / .55);
  font-family: var(--ridrs-font-display, var(--ridrs-font-text)); font-style: italic; font-weight: 600;
  font-size: clamp(22px, 2.4vw, 34px); line-height: 1.2; text-wrap: balance;
  animation: wk-cue-in .28s ease-out; }
@keyframes wk-cue-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
  .wk-cue-card { animation: none; }
  .wk-bar { transition: none; }
  .wk-cur[data-counting] .wk-countdown { animation: none; }
}
.wk-done { padding: 6px 0; border-top: 1px solid rgb(255 255 255 / .08);
  font-family: var(--ridrs-font-display, var(--ridrs-font-text)); font-style: italic;
  font-size: 18px; font-weight: 600; color: var(--ridrs-accent, #ccff00); }
/* The footer: the step the ride is in and the workout's intensity, volt when adjusted. */
.wk-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 6px 0 0;
  border-top: 1px solid rgb(255 255 255 / .08); }
.wk-step-group { display: inline-flex; align-items: baseline; gap: 6px; }
.wk-pos { font-family: var(--ridrs-font-display, var(--ridrs-font-text)); font-style: italic; font-size: 14px;
  font-weight: 600; letter-spacing: .02em; color: #ffffff; line-height: 1; }
.wk-pos-of { font-size: 12px; font-weight: 500; color: var(--ridrs-text-muted, #b0bdd1); }
.wk-int-val { font-size: 13px; font-weight: 500; color: var(--ridrs-text-muted, #b0bdd1); }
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
  const chosen = useStateEntries(ctx, dataSourceState).get('athlete.profile')?.provider ?? DEFAULT_PROVIDER;
  const zones = profiles.get(chosen)?.data?.powerZones;
  return useMemo(() => zones ?? defaultPowerZones(), [zones]);
}

/** Where the ride stands in the current segment: the time left in it, its fill and 3-2-1. */
interface Live {
  readonly remaining: number | undefined;
  readonly percent: number;
  readonly countdown: number | undefined;
}

/** One step: its length and target; the one being ridden its time left and target, larger. */
function Row({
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
      <li className="wk-row" data-state={state} style={zoneStyle(zone, zoneCount)}>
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
      className="wk-row"
      data-state={state}
      data-testid="workout-step"
      {...(zone === undefined ? {} : { 'data-zone': String(zone) })}
      style={zoneStyle(zone, zoneCount)}
    >
      <div
        className="wk-cur"
        data-testid="workout-now"
        {...(countdown === undefined ? {} : { 'data-counting': '' })}
        style={{ '--p': String(percent / 100) } as CSSProperties}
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
        <div className="wk-layer">
          <span className="wk-clock">
            <span className="wk-left" data-part="time" data-testid="workout-time-left" aria-hidden={true}>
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
        <div className="wk-bar" aria-hidden="true" />
      </div>
    </li>
  );
}

/** "Round 3 of 5", "5 times": the count of a repeat, read out. */
function repeatLabel(repeat: NonNullable<ListItem['repeat']>, text: Messages): string {
  return repeat.round === undefined ? text.repeatCount(repeat.count) : text.repeatRound(repeat.round, repeat.count);
}

const CLOCK_ICON = (
  <svg viewBox="0 0 12 12" aria-hidden="true">
    <circle cx="6" cy="6" r="5" fill="none" stroke="currentColor" strokeWidth="1.4" />
    <path d="M6 3.2V6l1.9 1.3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
  </svg>
);

function WorkoutView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const { ride, ftp, step, finished, elapsed, paused, halt, intensity } = useWorkoutRide(ctx);
  const powerZones = usePowerZones(ctx);
  const timeline = useMemo(() => {
    if (!ride) return undefined;
    // The targets as the trainer holds them: at the workout's intensity.
    const plain = workoutTimeline(ride.workout);
    return {
      ...plain,
      segments: plain.segments.map((segment) => ({ ...segment, effort: scaledEffort(segment.effort, intensity) })),
    };
  }, [ride, intensity]);
  const levels = useMemo<readonly EffortLevel[]>(
    () => timeline?.segments.map((segment) => effortLevel(segment.effort, ftp)) ?? [],
    [timeline, ftp],
  );
  const zones = useMemo(
    () => levels.map((level) => (level.percentFtp === undefined ? undefined : zoneOf(level.percentFtp, powerZones))),
    [levels, powerZones],
  );
  if (!ride || !timeline) return null;

  const zoneCount = powerZones.length;
  const { segments } = timeline;
  const current: TimelineSegment | undefined = finished || !step ? undefined : segments[step.index];
  const at = finished ? segments.length : current ? current.index + 1 : 0;
  // The entry just ridden, the one being ridden and the next five steps, repeats not unrolled.
  const list = workoutList(segments, current?.index, COMING);
  const repeats = segments.some((segment) => segment.repeats.length > 0);

  const currentZone = current ? zones[current.index] : undefined;
  const timed = current?.duration.kind === 'time';
  const inStep = current ? Math.min(elapsed, current.durationSeconds) : 0;
  const remaining = current && timed ? current.durationSeconds - inStep : undefined;
  const live: Live | undefined = current
    ? {
        remaining,
        percent: timed && current.durationSeconds > 0 ? Math.round((inStep / current.durationSeconds) * 100) : 0,
        // While a song plays, the song counts (ADR 0115): the widget does not count over it.
        countdown: timeline.music.some(
          (song) => current.startSeconds < song.repeatEndSeconds && current.startSeconds + current.durationSeconds > song.startSeconds,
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
        style={{
          position: 'absolute',
          // Top left, below the window's title bar; at the top edge in fullscreen.
          top: 'var(--ridrs-hud-inset-top)',
          left: 16,
          width: 'clamp(260px, 20vw, 296px)',
          maxHeight: 'calc(100% - var(--ridrs-hud-inset-top) - 16px)',
          overflow: 'hidden',
          borderRadius: 'var(--ridrs-radius)',
          backgroundColor: 'rgb(8 13 22 / .72)',
          backdropFilter: 'blur(16px) saturate(140%)',
          WebkitBackdropFilter: 'blur(16px) saturate(140%)',
          boxShadow: 'inset 0 0 0 1px rgb(255 255 255 / .1), 0 12px 28px -8px rgb(0 0 0 / .45)',
          pointerEvents: 'none',
        }}
      >
        <header className="wk-head">
          <span className="wk-heading" data-testid="workout-name">
            {ride.workout.name}
          </span>
          <span className="wk-total" title={text.totalLeft}>
            {CLOCK_ICON}
            <span className="wk-hidden">{text.totalLeft}</span>
            <span data-testid="workout-total-left">{clock(totalLeft)}</span>
          </span>
        </header>

        {finished ? (
          <div data-testid="workout-done" role="status" className="wk-done">
            {text.done}
          </div>
        ) : (
          <ol
            className="wk-list"
            data-testid="workout-segments"
            aria-label={text.segmentsLabel}
            {...(repeats ? { 'data-repeats': '' } : {})}
          >
            {list.map((item) => (
              <li
                key={item.rows[0]?.segment.index}
                className="wk-item"
                {...(item.repeat ? { 'data-repeat': '' } : {})}
                {...(item.repeat?.round === undefined ? {} : { 'data-riding': '' })}
              >
                <span className="wk-count" data-part="repeat" {...(item.repeat ? { 'aria-label': repeatLabel(item.repeat, text) } : {})}>
                  {item.repeat ? repeatText(item.repeat) : ''}
                </span>
                <ol className="wk-rows">
                  {item.rows.map(({ segment, state }) => (
                    <Row
                      key={segment.index}
                      step={stepView(segment, ftp)}
                      state={state}
                      zone={zones[segment.index]}
                      zoneCount={zoneCount}
                      {...(segment === current && live ? { live } : {})}
                      text={text}
                    />
                  ))}
                </ol>
              </li>
            ))}
          </ol>
        )}
        <footer
          className="wk-foot"
          data-testid="workout-intensity"
          {...(intensity === WORKOUT_INTENSITY.default ? {} : { 'data-changed': '' })}
        >
          <span className="wk-step-group">
            <span className="wk-kicker" data-testid="workout-step-label">
              {text.step}
            </span>{' '}
            <span className="wk-pos" data-testid="workout-position" aria-label={text.positionLabel(at, segments.length)}>
              {at}
              <span className="wk-pos-of">{`/${segments.length}`}</span>
            </span>
          </span>{' '}
          <span className="wk-int-val" title={text.intensity} aria-label={`${text.intensity} ${intensity}${NBSP}%`}>
            {`${intensity}${NBSP}%`}
          </span>
        </footer>
      </section>
      <div className="wk-cue" data-testid="workout-note" role="status" style={zoneStyle(currentZone, zoneCount)}>
        {note ? (
          <span key={note} className="wk-cue-card">
            {note}
          </span>
        ) : null}
      </div>
    </>
  );
}

export const WorkoutWidget: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<WorkoutView ctx={ctx} />);
  return () => root.unmount();
};
