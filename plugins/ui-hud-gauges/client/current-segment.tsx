// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type ActivityAthletePayload,
  activityStateChangedEvent,
  type Language,
  metricCadenceEvent,
  metricPowerEvent,
  type PhysicsState,
  type RouteOffer,
  type TerrainPreview,
  trainerTargetPowerEvent,
  type WorldPosition,
  workoutFinishedEvent,
  workoutHaltChangedEvent,
  workoutIntensityChangedEvent,
  workoutStepChangedEvent,
} from '@ridrs/contracts';
import type { TrackPosition } from '@ridrs/ride';
import { formatDecimal, localizeNumber, type UiContext } from '@ridrs/ui-sdk';
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { type Feedback, ridingCue, transitionCue, type WorkoutCue } from './guidance.ts';
import { HUD_LABEL, HUD_UNIT } from './hud-style.ts';
import type { Messages } from './i18n/en.ts';
import {
  type ActiveWorkoutStepInfo,
  formatDuration,
  type GaugeTarget,
  WorkoutTargetTracker,
} from './model.ts';
import { useTrackOffset } from './ride-route.ts';
import { gradeTextColour, measureTrack, polyline } from './route.ts';
import {
  type ActiveClimb,
  activeClimbOf,
  elevationAt,
  elevationPointsOf,
  isFlatTerrain,
  LOCAL_LOOKAHEAD_M,
  LOCAL_LOOKBACK_M,
  type LocalProfile,
  localProfileOf,
  perimeterRing,
  type RouteClimb,
  terrainCueOf,
  WORKOUT_RING_SEGMENTS,
} from './segment.ts';

const PROFILE = { width: 128, height: 40 } as const;
const RING_STROKE = 4;
const RING_RADIUS = 12;
const FALLBACK_RING_SIZE = { width: 356, height: 124 } as const;

const VALUE_SECONDARY: CSSProperties = {
  fontSize: 20,
  fontWeight: 500,
  fontVariantNumeric: 'tabular-nums',
  letterSpacing: '-.015em',
  lineHeight: 1.08,
  color: '#ffffff',
};

export interface WorkoutSegmentState {
  readonly trailRef: React.RefObject<SVGSVGElement | null>;
  readonly feedback: Feedback;
  readonly received: boolean;
  readonly step: ActiveWorkoutStepInfo | undefined;
}

/**
 * Tracks the active workout step's targets, remaining/total time and ring progress for the central
 * HUD, updating on step/intensity/state events and on animation frames while a step is running.
 */
export function useWorkoutSegment(
  ctx: UiContext,
  ftp: number | undefined,
  ride: ActivityAthletePayload | undefined,
): WorkoutSegmentState {
  const tracker = useRef(new WorkoutTargetTracker());
  const clock = useRef(0);
  const trailRef = useRef<SVGSVGElement>(null);
  const [step, setStep] = useState<ActiveWorkoutStepInfo>();
  const [feedback, setFeedback] = useState<Feedback>({
    power: undefined,
    cadence: undefined,
    erg: false,
  });
  const [received, setReceived] = useState(false);

  const commit = useCallback((at: number, force = false) => {
    const next = tracker.current.stepAt(at);
    // Only the SVG moves between clock ticks. Keep the rest of the cockpit out of the frame loop.
    if (next && trailRef.current) paintTrail(trailRef.current, next.progress);
    setStep((prev) => {
      if (
        !force &&
        prev?.elapsedSeconds === next?.elapsedSeconds &&
        Math.round((prev?.progress ?? 0) * WORKOUT_RING_SEGMENTS) ===
          Math.round((next?.progress ?? 0) * WORKOUT_RING_SEGMENTS)
      )
        return prev;
      return next;
    });
  }, []);

  const active = step !== undefined;
  useEffect(() => {
    if (!active) return undefined;
    const stopErg = ctx.events.subscribe(trainerTargetPowerEvent, ({ payload }) =>
      setFeedback((previous) => ({ ...previous, erg: payload.watts !== null })),
    );
    const stopCadence = ctx.events.subscribe(metricCadenceEvent, ({ payload }) => {
      const cadence = payload.status === 'available' ? payload.value : undefined;
      setReceived(true);
      setFeedback((previous) => ({ ...previous, cadence }));
    });
    let samples: { watts: number; at: number }[] = [];
    const stopPower = ctx.events.subscribe(metricPowerEvent, ({ payload }) => {
      setReceived(true);
      if (payload.status === 'available') {
        samples = samples.filter(({ at }) => at > payload.measuredAt - 3000);
        samples.push({ watts: payload.value, at: payload.measuredAt });
      } else {
        samples = [];
      }
      const power = samples.length
        ? samples.reduce((sum, s) => sum + s.watts, 0) / samples.length
        : undefined;
      setFeedback((previous) => ({ ...previous, power }));
    });
    return () => {
      stopErg();
      stopCadence();
      stopPower();
    };
  }, [ctx, active]);

  useLayoutEffect(() => {
    const sync = (at: number) => {
      clock.current = Math.max(clock.current, at);
      commit(clock.current, true);
    };
    const stopState = ctx.events.subscribe(activityStateChangedEvent, ({ payload, timestamp }) => {
      tracker.current.activity(payload);
      if (payload.state !== 'idle' && payload.state !== 'finished') {
        clock.current = payload.startedAt;
      }
      sync(timestamp);
    });
    const stopStep = ctx.events.subscribe(workoutStepChangedEvent, ({ payload }) => {
      tracker.current.stepChanged(payload);
      sync(payload.startedAt);
    });
    const stopFinished = ctx.events.subscribe(workoutFinishedEvent, ({ payload }) => {
      tracker.current.finished(payload);
      sync(payload.at);
    });
    const stopHalt = ctx.events.subscribe(workoutHaltChangedEvent, ({ payload, timestamp }) => {
      tracker.current.haltChanged(payload, timestamp);
      sync(timestamp);
    });
    const stopIntensity = ctx.events.subscribe(
      workoutIntensityChangedEvent,
      ({ payload, timestamp }) => {
        tracker.current.intensityChanged(payload, timestamp);
        sync(timestamp);
      },
    );
    return () => {
      stopState();
      stopStep();
      stopFinished();
      stopHalt();
      stopIntensity();
    };
  }, [ctx, commit]);

  useLayoutEffect(() => {
    tracker.current.setFtp(ftp, ride);
    commit(clock.current, true);
  }, [ftp, ride, commit]);

  const running = step?.running === true;
  useEffect(() => {
    if (!running) return undefined;
    return ctx.frames.onFrame(({ time }) => {
      clock.current = time;
      commit(time);
    });
  }, [ctx, running, commit]);

  return { step, feedback, received, trailRef };
}

/** Formats a target value or range (e.g. `288` or `95–105`). */
function formatTarget(target: GaugeTarget): string {
  const low = Math.round(target.low);
  const high = Math.round(target.high);
  return low === high ? String(low) : `${low}–${high}`;
}

/** Formats a signed gradient percentage (`+4.5`, `-8.0`, `0.0`). */
export function formatGrade(percent: number, language: Language): string {
  const rounded = Number(percent.toFixed(1));
  const abs = localizeNumber(formatDecimal(Math.abs(rounded), 1), language);
  if (rounded > 0) return `+${abs}`;
  if (rounded < 0) return `-${abs}`;
  return abs;
}

/** Formats remaining climb distance (`1.4 km` or `320 m`) before the 10 s countdown begins. */
function formatClimbDistance(meters: number, language: Language): string {
  if (meters >= 1000) {
    return `${localizeNumber(formatDecimal(meters / 1000, 1), language)} km`;
  }
  return `${meters > 0 ? Math.max(1, Math.round(meters)) : 0} m`;
}

/** Flat typographic accent colour by climb category (HC / 1 coral-red, 2 / 3 amber, 4 cyan). */
function climbCategoryColour(category: RouteClimb['category']): string {
  if (category === 'HC' || category === '1') return '#ff7a8a';
  if (category === '2' || category === '3') return 'var(--ridrs-warn)';
  return 'var(--ridrs-info)';
}

function paintTrail(svg: SVGSVGElement, progress: number) {
  svg.style.setProperty('--progress', String(progress));
  const finish = Math.max(0, (progress - 0.95) / 0.05);
  svg.style.setProperty('--closure', String(0.8 * finish * finish * (3 - 2 * finish)));
}

/** Overlapping strokes end at a common tip. A long gap clips the tail at twelve o'clock. */
export function WorkoutProgressRing({
  trailRef,
  progress,
  colour,
}: {
  readonly trailRef: React.RefObject<SVGSVGElement | null>;
  readonly progress: number;
  readonly colour: string;
}) {
  const [size, setSize] = useState<{ readonly width: number; readonly height: number }>(
    FALLBACK_RING_SIZE,
  );

  useLayoutEffect(() => {
    // A parent's ref is still empty on the child's first layout effect.
    const node = trailRef.current?.parentElement;
    if (!node) return undefined;
    const measure = () => {
      const width = node.offsetWidth;
      const height = node.offsetHeight;
      if (width > 0 && height > 0) {
        setSize((prev) =>
          prev.width === width && prev.height === height ? prev : { width, height },
        );
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [trailRef]);

  // Keep the entire stroke in bounds when the panel touches the top of a fullscreen window.
  const { width, height } = size;
  const ring = useMemo(
    () =>
      perimeterRing(
        width,
        height,
        RING_RADIUS - RING_STROKE / 2,
        RING_STROKE,
        WORKOUT_RING_SEGMENTS,
        progress,
      ),
    [width, height, progress],
  );

  useLayoutEffect(() => {
    if (trailRef.current) paintTrail(trailRef.current, progress);
  }, [trailRef, progress]);

  const stroke = (length: number) => ({
    strokeDasharray: `${length} ${2 * ring.perimeter}`,
    style: { strokeDashoffset: `calc(${length}px - var(--progress) * ${ring.perimeter}px)` },
  });
  const layers = ring.segments - 4;
  return (
    <svg
      ref={trailRef}
      data-testid="workout-progress-ring"
      data-segments={String(ring.segments)}
      data-filled={String(ring.filled)}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      fill="none"
      stroke="var(--step-colour)"
      strokeWidth={RING_STROKE}
      strokeLinecap="round"
      style={
        {
          '--step-colour': colour,
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          overflow: 'visible',
        } as CSSProperties
      }
    >
      <path d={ring.path} opacity="var(--closure)" />
      {Array.from({ length: layers }, (_, i) => {
        // Compensate for alpha already painted by the longer strokes underneath.
        const from = i / layers;
        const to = (i + 1) / layers;
        const opacity = (to ** 1.65 - from ** 1.65) / (1 - from ** 1.65);
        return (
          <path
            key={from}
            d={ring.path}
            {...stroke(0.22 * ring.perimeter * (1 - from))}
            strokeWidth={RING_STROKE * (0.68 + 0.32 * to)}
            opacity={opacity}
          />
        );
      })}
      <path d={ring.path} {...stroke(42)} filter="blur(3px)" opacity={0.22} />
      <path d={ring.path} {...stroke(19)} />
      <path
        data-part="tip"
        d={ring.path}
        {...stroke(8)}
        stroke="color-mix(in srgb, var(--step-colour), white 48%)"
      />
    </svg>
  );
}

/**
 * Frameless local elevation profile whose terrain dissolves cleanly into the glass via a vertical
 * mask. The ground is one shape below the line, coloured by each stretch's gradient as hard bands
 * of a horizontal gradient: one stroked shape per stretch, rebuilt every frame as the window moves,
 * left thin coloured slivers above the line in WebKit.
 */
function LocalElevationProfile({
  profile,
  summitEdge,
  crestX,
}: {
  readonly profile: LocalProfile;
  readonly summitEdge: boolean;
  readonly crestX: number | undefined;
}) {
  const id = useId().replace(/[^A-Za-z0-9-]/g, '');
  const fadeId = `seg-fade-${id}`;
  const maskId = `seg-mask-${id}`;
  const bandsId = `seg-bands-${id}`;
  const riderShare = profile.rider.x / PROFILE.width;

  return (
    <svg
      data-testid="segment-profile"
      {...(summitEdge ? { 'data-summit-edge': 'true' } : {})}
      viewBox={`0 0 ${PROFILE.width} ${PROFILE.height}`}
      width="100%"
      height={PROFILE.height}
      aria-hidden="true"
      preserveAspectRatio="none"
      style={{ display: 'block', gridColumn: 2, minWidth: 0, overflow: 'visible' }}
    >
      <defs>
        <linearGradient id={fadeId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity={0.72} />
          <stop offset="100%" stopColor="#ffffff" stopOpacity={0} />
        </linearGradient>
        <mask id={maskId}>
          <rect
            x={0}
            y={0}
            width={PROFILE.width}
            height={PROFILE.height}
            fill={`url(#${fadeId})`}
          />
        </mask>
        <linearGradient
          id={bandsId}
          gradientUnits="userSpaceOnUse"
          x1={0}
          y1={0}
          x2={PROFILE.width}
          y2={0}
        >
          {profile.stretches.flatMap((stretch) => {
            const opacity = stretch.to <= riderShare ? 0.32 : 0.94;
            return [
              <stop
                key={`${stretch.from}-from`}
                offset={stretch.from}
                stopColor={stretch.colour}
                stopOpacity={opacity}
              />,
              <stop
                key={`${stretch.from}-to`}
                offset={stretch.to}
                stopColor={stretch.colour}
                stopOpacity={opacity}
              />,
            ];
          })}
        </linearGradient>
      </defs>
      <g mask={`url(#${maskId})`}>
        <polygon data-testid="segment-ground" points={profile.ground} fill={`url(#${bandsId})`} />
      </g>
      <polyline
        points={polyline(profile.line)}
        fill="none"
        stroke="rgb(255 255 255 / .9)"
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
      <line
        x1={profile.rider.x}
        y1={0}
        x2={profile.rider.x}
        y2={PROFILE.height}
        stroke="var(--ridrs-accent)"
        strokeWidth={1.4}
      />
      <circle
        cx={profile.rider.x}
        cy={profile.rider.y}
        r={3.2}
        fill="var(--ridrs-accent)"
        stroke="#080d16"
        strokeWidth={1.5}
      />
      {crestX !== undefined ? (
        <path
          data-testid="crest-marker"
          d={`M${crestX - 4} 0 l4 5 4 -5 Z`}
          fill="var(--ridrs-info)"
        />
      ) : null}
      {summitEdge ? (
        <g data-testid="summit-marker">
          <line
            x1={PROFILE.width - 2}
            y1={0}
            x2={PROFILE.width - 2}
            y2={PROFILE.height}
            stroke="var(--ridrs-info)"
            strokeWidth={1.5}
          />
          <polygon
            points={`${PROFILE.width - 2},1 ${PROFILE.width - 10},4.5 ${PROFILE.width - 2},8`}
            fill="var(--ridrs-info)"
          />
        </g>
      ) : null}
    </svg>
  );
}

const METRIC: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 };
const SECTION: CSSProperties = {
  borderTop: '1px solid var(--ridrs-line)',
  padding: '9px 16px 10px',
  display: 'grid',
  alignItems: 'center',
  gap: '6px 12px',
};

function Metric({
  id,
  label,
  value,
  unit,
  colour,
  right,
}: {
  id: string;
  label: string;
  value: string;
  unit?: string;
  colour?: string;
  right?: boolean;
}) {
  return (
    <div
      data-testid={id}
      style={{ ...METRIC, ...(right && { gridColumn: 3, alignItems: 'flex-end' }) }}
    >
      <span data-testid="label" style={HUD_LABEL}>
        {label}
      </span>
      <span style={{ display: 'flex', alignItems: 'baseline', gap: 4, whiteSpace: 'nowrap' }}>
        <span
          data-testid="value"
          style={{ ...VALUE_SECONDARY, color: colour ?? 'var(--ridrs-text)' }}
        >
          {value}
        </span>
        {unit && (
          <span data-testid="unit" style={HUD_UNIT}>
            {unit}
          </span>
        )}
      </span>
    </div>
  );
}

/** Before telemetry arrives the prescription can stand on its own, including in a gauges-only HUD. */
function Prescription({ step, text }: { step: ActiveWorkoutStepInfo; text: Messages }) {
  const { power } = step.targets;
  const { durationSeconds: total, elapsedSeconds } = step;
  return (
    <>
      <div data-testid="segment-workout-time" style={METRIC}>
        <span data-testid="label" style={HUD_LABEL}>
          {text.step}
        </span>
        <span style={{ display: 'flex', alignItems: 'baseline', gap: 4, whiteSpace: 'nowrap' }}>
          <span data-testid="remaining" style={VALUE_SECONDARY}>
            {formatDuration(
              total === undefined ? elapsedSeconds : Math.max(0, total - elapsedSeconds),
            )}
          </span>
          {total !== undefined && (
            <span data-testid="total" style={HUD_UNIT}>
              / {formatDuration(total)}
            </span>
          )}
        </span>
      </div>
      {power && (
        <Metric
          id="segment-workout-power"
          label={text.target}
          value={formatTarget(power)}
          unit="W"
          colour="var(--ridrs-accent)"
        />
      )}
    </>
  );
}

function CoachingLine({ cue, text }: { cue: WorkoutCue; text: Messages }) {
  const detail =
    'rpm' in cue
      ? `${formatTarget(cue.rpm)} rpm`
      : 'watts' in cue
        ? `${formatTarget(cue.watts)} W`
        : 'delta' in cue
          ? `${cue.delta > 0 ? '+' : '−'}${Math.abs(cue.delta)} W`
          : 'seconds' in cue
            ? text.secondsShort(cue.seconds)
            : undefined;
  const compact = text[cue.action].length + (detail?.length ?? 0) > 26;
  const upcoming =
    cue.action === 'nextEffort' || cue.action === 'workoutEnds' || cue.action === 'release';
  const steady = cue.action === 'onTarget';
  const up = cue.action === 'rampUp' || cue.action === 'push' || cue.action === 'faster';
  const down = cue.action === 'rampDown' || cue.action === 'ease' || cue.action === 'slower';
  const colour = upcoming
    ? 'var(--ridrs-info)'
    : steady
      ? 'var(--ridrs-ok)'
      : 'var(--ridrs-accent)';
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 32, color: colour }}>
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.25}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path
          d={
            upcoming
              ? 'M5 6l6 6-6 6 M13 6l6 6-6 6'
              : steady
                ? 'M4 12l5 5L20 6'
                : up
                  ? 'M5 12l7-7 7 7 M12 5v15'
                  : down
                    ? 'M5 12l7 7 7-7 M12 19V4'
                    : 'M3 12h5l3-7 3 14 3-7h4'
          }
        />
      </svg>
      <span
        data-testid="cue-action"
        style={{
          fontSize: compact ? 'var(--ridrs-size-body)' : 'var(--ridrs-size-title)',
          fontWeight: 600,
          color: 'var(--ridrs-text)',
        }}
      >
        {text[cue.action]}
      </span>
      {detail && (
        <span
          data-testid="cue-detail"
          style={{ ...VALUE_SECONDARY, marginLeft: 'auto', color: colour, whiteSpace: 'nowrap' }}
        >
          {detail}
        </span>
      )}
    </div>
  );
}

function WorkoutSegment({
  workout,
  live,
  text,
}: {
  workout: WorkoutSegmentState;
  live: boolean;
  text: Messages;
}) {
  const { step, feedback, received } = workout;
  if (!step?.running) return null;
  const setup = !live && !received && !feedback.erg && step.targets.power;
  const cue = transitionCue(step) ?? (setup ? undefined : ridingCue(step, feedback));
  if (!cue && !setup) return null;
  return (
    <div
      data-testid="current-segment"
      data-mode="workout"
      style={{
        ...SECTION,
        gridAutoFlow: 'column',
        justifyContent: cue ? 'stretch' : 'space-between',
      }}
    >
      {cue ? <CoachingLine cue={cue} text={text} /> : <Prescription step={step} text={text} />}
    </div>
  );
}

function SummitHeader({
  active,
  language,
  text,
}: {
  active: ActiveClimb;
  language: Language;
  text: Messages;
}) {
  const { countdownSeconds, remainingMeters, climb } = active;
  const remaining =
    countdownSeconds !== undefined
      ? text.secondsShort(countdownSeconds)
      : formatClimbDistance(remainingMeters, language);
  return (
    <div
      data-testid="segment-summit-header"
      style={{
        gridColumn: '1 / -1',
        display: 'flex',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: 10,
      }}
    >
      <span
        data-testid="segment-countdown"
        aria-label={`${text.summit} · ${remaining}`}
        style={{ ...VALUE_SECONDARY, flexShrink: 0, fontWeight: 600, color: 'var(--ridrs-accent)' }}
      >
        <svg
          width="20"
          height="16"
          viewBox="0 0 20 16"
          aria-hidden="true"
          style={{ marginRight: 6 }}
        >
          <path
            d="M1 15L10 2l9 13M6 8l4 2 4-2"
            stroke="currentColor"
            strokeWidth="1.8"
            fill="none"
          />
        </svg>
        {remaining}
      </span>
      <div
        data-testid="segment-summit-info"
        style={{ display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0 }}
      >
        <span
          style={{
            fontSize: 'var(--ridrs-size-body)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {climb.name || text.summit}
        </span>
        <span
          data-testid="segment-climb-category"
          style={{ ...HUD_LABEL, flexShrink: 0, color: climbCategoryColour(climb.category) }}
        >
          {text.climbCategory(climb.category)}
        </span>
      </div>
    </div>
  );
}

/** The first line is always ride facts. Below, one live workout cue takes precedence over terrain. */
export function CurrentSegmentView({
  workout,
  offer,
  track,
  state,
  position,
  terrainPreview,
  language,
  text,
  entry = 0,
}: {
  readonly workout: WorkoutSegmentState;
  readonly offer: RouteOffer | undefined;
  readonly entry?: number;
  readonly track: readonly TrackPosition[] | undefined;
  readonly state: PhysicsState | undefined;
  readonly position: WorldPosition | undefined;
  readonly terrainPreview: TerrainPreview | undefined;
  readonly language: Language;
  readonly text: Messages;
}) {
  const measured = useMemo(() => (track ? measureTrack(track) : undefined), [track]);
  const offset = useTrackOffset(measured, position, entry);
  const routePoints = useMemo(() => elevationPointsOf(track, offer, undefined), [track, offer]);
  const points = useMemo(
    () =>
      routePoints.length ? routePoints : elevationPointsOf(undefined, undefined, terrainPreview),
    [routePoints, terrainPreview],
  );
  if (workout.step) return <WorkoutSegment workout={workout} live={!!state} text={text} />;
  if (!state) return null;

  const distance = state.distance + offset;
  const grade = state.road.gradient * 100;
  const active = activeClimbOf(
    offer?.climbs,
    distance,
    state.speed,
    routePoints,
    position?.altitude,
  );
  const cue = active ? undefined : terrainCueOf(points, offer?.climbs, distance);
  const start =
    active?.climb.start ?? Math.max(points[0]?.distance ?? 0, distance - LOCAL_LOOKBACK_M);
  const end =
    active?.climb.end ?? Math.min(points.at(-1)?.distance ?? 0, distance + LOCAL_LOOKAHEAD_M);
  const profile = localProfileOf(
    active ? routePoints : points,
    distance,
    start,
    end,
    PROFILE.width,
    PROFILE.height,
  );
  if (!active && !cue && isFlatTerrain(profile, grade)) return null;

  // Integrated terrain-preview gradients have a relative zero, never an altitude above sea level.
  const elevation = position?.altitude ?? elevationAt(routePoints, distance);
  const crestX =
    cue?.kind === 'crestIn' && end > start
      ? ((cue.distance - start) / (end - start)) * PROFILE.width
      : undefined;
  return (
    <div
      data-testid="current-segment"
      data-mode={active ? 'summit' : 'snippet'}
      style={{ ...SECTION, gridTemplateColumns: 'max-content minmax(0, 1fr) max-content' }}
    >
      {active && <SummitHeader active={active} language={language} text={text} />}
      <Metric
        id="segment-gradient"
        label={text.gradient}
        value={formatGrade(grade, language)}
        unit="%"
        colour={gradeTextColour(grade)}
      />
      {profile && <LocalElevationProfile profile={profile} summitEdge={!!active} crestX={crestX} />}
      {active ? (
        <div
          data-testid="segment-climb"
          style={{ ...METRIC, gridColumn: 3, alignItems: 'flex-end' }}
        >
          <span data-testid="label" style={HUD_LABEL}>
            {text.climb}
          </span>
          <span
            data-testid="segment-climb-gain"
            style={{ ...VALUE_SECONDARY, fontSize: 'var(--ridrs-size-body)', whiteSpace: 'nowrap' }}
          >
            {`${active.climbedGain} / ${active.totalGain} hm`}
          </span>
        </div>
      ) : cue ? (
        <Metric
          id="terrain-cue"
          label={text[cue.kind]}
          value={formatClimbDistance(cue.distance - distance, language)}
          colour="var(--ridrs-accent)"
          right
        />
      ) : elevation !== undefined ? (
        <Metric
          id="segment-elevation"
          label={text.elevation}
          value={String(Math.round(elevation))}
          unit="m"
          right
        />
      ) : null}
    </div>
  );
}
