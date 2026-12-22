// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type ActivityAthletePayload,
  activityAthleteEvent,
  activityStateChangedEvent,
  athleteProfileState,
  DEFAULT_HUD,
  DEFAULT_PROVIDER,
  type DrivetrainGearChangedPayload,
  dataSourceState,
  drivetrainGearChangedEvent,
  drivetrainShiftRequestedEvent,
  type EventDefinition,
  HUD_KEY,
  type HudMetric,
  hudSettingsState,
  type MetricReading,
  metricCadenceEvent,
  metricHeartRateEvent,
  metricPowerEvent,
  type PhysicsState,
  physicsStateEvent,
  rideScreenshotCaptureState,
  type TerrainPreview,
  trainerErgRequestedEvent,
  trainerTargetPowerEvent,
  type UiCapabilityInput,
  type WorldPosition,
  workoutFinishedEvent,
  workoutHaltChangedEvent,
  workoutIntensityChangedEvent,
  workoutStepChangedEvent,
  worldPositionEvent,
  worldTerrainPreviewEvent,
  type zoneGaugeCapability,
} from '@ridrs/contracts';
import {
  describeMetricReading,
  formatDecimal,
  localizeNumber,
  type UiCapabilityComponent,
  type UiComponent,
  type UiContext,
} from '@ridrs/ui-sdk';
import { useLanguage, useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { defaultHeartRateZones, defaultPowerZones } from '@ridrs/workout';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  CurrentSegmentView,
  formatGrade,
  useWorkoutSegment,
  WorkoutProgressRing,
} from './current-segment.tsx';
import { Gauge } from './gauge.tsx';
import { cadenceCorrection } from './guidance.ts';
import { HUD_LABEL, HUD_PANEL_GLASS, HUD_UNIT } from './hud-style.ts';
import { messages } from './i18n/index.ts';
import {
  cadenceScale,
  formatDuration,
  type GaugeTarget,
  gaugeWindow,
  heartRateScale,
  powerScale,
  RideAverage,
  stepColour,
  WorkoutTargetTracker,
} from './model.ts';
import { useRideEntry, useRideRoute, useTrack } from './ride-route.ts';
import { RouteBoxView, RoutePreview } from './route-box.tsx';

/** The latest reading of a metric and, with `averaged`, its average over the ride. */
function useRideMetric<R extends MetricReading>(
  ctx: UiContext,
  event: EventDefinition<R>,
  averaged: boolean,
): { readonly reading: R | undefined; readonly average: number | undefined } {
  const [reading, setReading] = useState<R>();
  const [average, setAverage] = useState<number>();
  const ride = useRef(new RideAverage());

  useEffect(() => {
    if (!averaged) return undefined;
    return ctx.events.subscribe(activityStateChangedEvent, ({ payload, seq }) => {
      ride.current.activity(payload, seq);
      setAverage(ride.current.value);
    });
  }, [ctx, averaged]);

  useEffect(
    () =>
      ctx.events.subscribe(event, ({ payload, seq }) => {
        setReading(payload);
        if (
          averaged &&
          ride.current.add(payload.status === 'available' ? payload.value : undefined, seq)
        ) {
          setAverage(ride.current.value);
        }
      }),
    [ctx, event, averaged],
  );

  return { reading, average };
}

/** The athlete the scales colour by: the profile of the chosen source, the FTP of the ride first. */
function useAthlete(ctx: UiContext) {
  const profiles = useStateEntries(ctx, athleteProfileState);
  const chosen =
    useStateEntries(ctx, dataSourceState).get('athlete.profile')?.provider ?? DEFAULT_PROVIDER;
  const profile = profiles.get(chosen)?.data;
  const [ride, setRide] = useState<ActivityAthletePayload>();
  useEffect(
    () => ctx.events.subscribe(activityAthleteEvent, ({ payload }) => setRide(payload)),
    [ctx],
  );
  return { ...profile, ride, ftp: ride?.athlete.ftp ?? profile?.ftp };
}

/** + and - shift without the focus: `=` is + without Shift on many keyboards. */
const PLUS_MINUS: Readonly<Record<string, 'up' | 'down'>> = { '+': 'up', '=': 'up', '-': 'down' };

/** Where a typed + or - is text, not a ride control. */
function isTextEntry(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLInputElement && target.type !== 'button') ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

/**
 * The virtual gear, and whether ERG is on, as the trainer reports them. In the app the gauges take the
 * place of the gear widget and the target power widget, so they also take their keys: + and -
 * anywhere shift the gear while ERG is off and change the target in ERG, and Up and Down on the
 * gear in the cadence gauge shift. They only ask; a key another control took is left alone.
 */
type Trainer = {
  readonly gear: DrivetrainGearChangedPayload | undefined;
  readonly erg: boolean;
  readonly shift?: (change: 'up' | 'down') => void;
};

function useTrainer(ctx: UiContext): Trainer {
  const [gear, setGear] = useState<DrivetrainGearChangedPayload>();
  const [target, setTarget] = useState<number>();
  const [halted, setHalted] = useState(false);
  useEffect(
    () => ctx.events.subscribe(drivetrainGearChangedEvent, ({ payload }) => setGear(payload)),
    [ctx],
  );
  useEffect(
    () =>
      ctx.events.subscribe(trainerTargetPowerEvent, ({ payload }) =>
        setTarget(payload.watts ?? undefined),
      ),
    [ctx],
  );
  useEffect(
    () =>
      ctx.events.subscribe(workoutHaltChangedEvent, ({ payload }) =>
        setHalted(payload.state !== 'running'),
      ),
    [ctx],
  );
  useEffect(
    () =>
      ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
        if (payload.state === 'idle' || payload.state === 'finished') {
          setHalted(false);
        }
      }),
    [ctx],
  );
  const erg = target !== undefined || halted;
  const shifts = gear !== undefined && !erg;
  useEffect(() => {
    if (!shifts && !erg) {
      return undefined;
    }
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      const change = PLUS_MINUS[event.key];
      if (
        !change ||
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        isTextEntry(event.target)
      ) {
        return;
      }
      event.preventDefault();
      if (erg) {
        ctx.events.publish(trainerErgRequestedEvent, { change });
      } else {
        ctx.events.publish(drivetrainShiftRequestedEvent, { change });
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [ctx, shifts, erg]);
  return {
    gear,
    erg,
    shift: (change) => ctx.events.publish(drivetrainShiftRequestedEvent, { change }),
  };
}

/** The gear as the gear widget's large line: its positions with a drivetrain, else its number. */
function gearText(gear: DrivetrainGearChangedPayload): string {
  return gear.front !== undefined && gear.rear !== undefined
    ? `${gear.front}×${gear.rear}`
    : String(gear.index);
}

/**
 * The power and cadence targets of the ride's active workout step, gliding from the previous
 * step's target to the new one over `TARGET_TRANSITION_MS` when the step changes.
 */
function useWorkoutTargets(
  ctx: UiContext,
  ftp: number | undefined,
): { readonly power: GaugeTarget | undefined; readonly cadence: GaugeTarget | undefined } {
  const tracker = useRef(new WorkoutTargetTracker());
  const clock = useRef(0);
  const [state, setState] = useState<{
    readonly power: GaugeTarget | undefined;
    readonly cadence: GaugeTarget | undefined;
    readonly animating: boolean;
  }>({ power: undefined, cadence: undefined, animating: false });

  tracker.current.setFtp(ftp);

  useLayoutEffect(() => {
    const sync = (at: number) => {
      clock.current = Math.max(clock.current, at);
      setState(tracker.current.at(clock.current));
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
  }, [ctx]);

  useEffect(() => {
    setState(tracker.current.at(clock.current, ftp));
  }, [ftp]);

  useEffect(() => {
    if (!state.animating) return undefined;
    return ctx.frames.onFrame(({ time }) => {
      clock.current = time;
      setState(tracker.current.at(time));
    });
  }, [ctx, state.animating]);

  return state;
}

/**
 * The telemetry, a HUD element of its own: three round dials side by side at the bottom centre.
 * Only the gauges take pointer events.
 */
function TelemetryView({ ctx }: { readonly ctx: UiContext }) {
  const athlete = useAthlete(ctx);
  const power = useRideMetric(ctx, metricPowerEvent, true);
  const heartRate = useRideMetric(ctx, metricHeartRateEvent, true);
  const cadence = useRideMetric(ctx, metricCadenceEvent, false);
  const trainer = useTrainer(ctx);
  // While a screenshot is taken the gauges show their SVG (ADR 0102).
  const capturing = useStateEntries(ctx, rideScreenshotCaptureState).size > 0;

  const workoutTargets = useWorkoutTargets(ctx, athlete.ftp);
  return (
    <GaugeRow>
      <Dials
        ctx={ctx}
        athlete={athlete}
        power={power}
        heartRate={heartRate}
        cadence={cadence}
        trainer={trainer}
        workoutTargets={workoutTargets}
        capturing={capturing}
      />
    </GaugeRow>
  );
}

function GaugeRow({ children }: { readonly children: ReactNode }) {
  return (
    <div
      data-testid="gauges"
      style={{
        position: 'absolute',
        bottom: 'var(--ridrs-hud-inset-bottom-center, var(--ridrs-hud-inset-bottom))',
        left: '50%',
        marginLeft: 'var(--ridrs-hud-center-offset, 0px)',
        transform: 'translateX(-50%)',
        display: 'flex',
        // Not stretched: a stretched gauge sizes its dial from the row, and the row from the dial.
        alignItems: 'flex-end',
        gap: 12,
        pointerEvents: 'none',
      }}
    >
      {children}
    </div>
  );
}

function useHud(ctx: UiContext) {
  return useStateEntries(ctx, hudSettingsState).get(HUD_KEY) ?? DEFAULT_HUD;
}

type DialReading = ReturnType<typeof useRideMetric>;

/** Settings and ride share scales, marker rules, labels and the actual SVG instruments. */
function Dials({
  ctx,
  athlete,
  power,
  heartRate,
  cadence,
  trainer,
  workoutTargets,
  capturing,
}: {
  readonly ctx: UiContext;
  readonly athlete: ReturnType<typeof useAthlete>;
  readonly power: DialReading;
  readonly heartRate: DialReading;
  readonly cadence: DialReading;
  readonly trainer?: Trainer;
  readonly workoutTargets?: ReturnType<typeof useWorkoutTargets>;
  readonly capturing: boolean;
}) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const hud = useHud(ctx);
  const { ftp, powerZones, heartRateZones, lthr, maxHeartRate } = athlete;
  const rpm = cadence.reading?.status === 'available' ? cadence.reading.value : undefined;
  const cadenceTarget = workoutTargets?.cadence;
  const scales = useMemo(
    () => ({
      power: gaugeWindow(powerScale(ftp, powerZones), hud.power),
      heartRate: gaugeWindow(heartRateScale(heartRateZones, lthr, maxHeartRate), hud.heartRate),
      cadence: gaugeWindow(cadenceScale(), hud.cadence),
    }),
    [ftp, powerZones, heartRateZones, lthr, maxHeartRate, hud],
  );

  return (
    <>
      <Gauge
        kind="power"
        label={text.power}
        unit="W"
        reading={power.reading}
        scale={scales.power}
        capturing={capturing}
        language={language}
        average={{ label: text.average, value: power.average, marker: hud.powerAverageMarker }}
        threshold={
          hud.ftpMarker && (!workoutTargets?.power || hud.ftpDuringIntervals) ? ftp : undefined
        }
        target={workoutTargets?.power}
        zoneName={text.zone}
      />
      <Gauge
        kind="heart-rate"
        label={text.heartRate}
        unit="bpm"
        reading={heartRate.reading}
        scale={scales.heartRate}
        threshold={hud.lthrMarker ? lthr : undefined}
        capturing={capturing}
        language={language}
        average={{
          label: text.average,
          value: heartRate.average,
          marker: hud.heartRateAverageMarker,
        }}
        zoneName={text.zone}
      />
      <Gauge
        kind="cadence"
        label={text.cadence}
        unit="rpm"
        reading={cadence.reading}
        scale={scales.cadence}
        capturing={capturing}
        language={language}
        target={cadenceCorrection(cadenceTarget, rpm) ? cadenceTarget : undefined}
        {...(trainer?.gear !== undefined && !trainer.erg
          ? {
              gear: {
                label: text.gear,
                text: gearText(trainer.gear),
                index: trainer.gear.index,
                count: trainer.gear.count,
                onShift: trainer.shift,
              },
            }
          : {})}
        zoneName={text.zone}
      />
    </>
  );
}

function sample(value: number, unit: 'W' | 'bpm' | 'rpm', average?: number) {
  return {
    reading: {
      status: 'available',
      value,
      unit,
      deviceId: 'preview',
      measuredAt: 0,
      receivedAt: 0,
    },
    average,
  } as const;
}

function HudPreviewView({ ctx }: { readonly ctx: UiContext }) {
  const athlete = useAthlete(ctx);
  const ftp = athlete.ftp ?? 250;
  const language = useLanguage(ctx);
  const text = useMessages(ctx, messages);
  const power = sample(Math.round(ftp * 0.82), 'W', Math.round(ftp * 0.72));
  const heartRate = sample(146, 'bpm', 137);
  const cadence = sample(92, 'rpm');
  const targets = { power: { low: 205, high: 205 }, cadence: undefined };
  const workout = {
    trailRef: useRef<SVGSVGElement>(null),
    feedback: { power: power.reading.value, cadence: 92, erg: false },
    received: true,
    step: {
      index: 2,
      running: true,
      elapsedSeconds: 27,
      durationSeconds: 30,
      progress: 0.9,
      percentFtp: 82,
      targets,
      end: targets,
      next: { power: { low: 135, high: 135 }, cadence: undefined },
    },
  };
  return (
    <>
      <FactsPanel
        ctx={ctx}
        athlete={athlete}
        workout={workout}
        preview
        seconds={1440}
        distance={12000}
        speed={30 / 3.6}
        gradient={0.045}
        altitude={532}
        watts={power.reading}
        heart={heartRate.reading}
        rpm={cadence.reading}
      >
        <CurrentSegmentView
          workout={workout}
          offer={undefined}
          track={undefined}
          state={undefined}
          position={undefined}
          terrainPreview={undefined}
          language={language}
          text={text}
        />
      </FactsPanel>
      <RoutePreview ctx={ctx} />
      <GaugeRow>
        <Dials
          ctx={ctx}
          athlete={athlete}
          capturing
          power={power}
          heartRate={heartRate}
          cadence={cadence}
          trainer={{ gear: { index: 8, count: 12, ratio: 2, front: 2, rear: 8 }, erg: false }}
        />
      </GaugeRow>
    </>
  );
}

export const HudPreview: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<HudPreviewView ctx={ctx} />);
  return () => root.unmount();
};

const EN_DASH = '–';

/** The physics steps 10 ms each, and only while the ride runs: the time ridden. */
const STEP_MS = 10;

/** s ridden: the steps since the ride began to roll; 0 while it waits for the rider. */
const riddenSeconds = (state: PhysicsState) =>
  ((state.step - (state.timeFromStep ?? 0)) * STEP_MS) / 1000;

/** One value of the ride: its name above, the number large, the unit beside it. */
function Fact({
  kind,
  label,
  value,
  unit,
}: {
  readonly kind: string;
  readonly label: string;
  readonly value: string;
  readonly unit?: string;
}) {
  return (
    <div
      data-testid={`ride-${kind}`}
      style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}
    >
      <span data-testid="label" style={HUD_LABEL}>
        {label}
      </span>
      <span style={{ display: 'flex', alignItems: 'baseline', gap: 4, whiteSpace: 'nowrap' }}>
        <span
          data-testid="value"
          style={{
            fontSize: 'inherit',
            fontWeight: 500,
            fontVariantNumeric: 'tabular-nums',
            letterSpacing: '-.02em',
            lineHeight: 1.08,
            color: '#ffffff',
          }}
        >
          {value}
        </span>
        {unit === undefined ? null : (
          <span data-testid="unit" style={HUD_UNIT}>
            {unit}
          </span>
        )}
      </span>
    </div>
  );
}

/** Subscribe only to the sensor readings used in the top fields. */
function useFactReading(ctx: UiContext, event: EventDefinition<MetricReading>, enabled: boolean) {
  const [reading, setReading] = useState<MetricReading>();
  useEffect(() => {
    if (!enabled) {
      setReading(undefined);
      return undefined;
    }
    return ctx.events.subscribe(event, ({ payload }) => setReading(payload));
  }, [ctx, event, enabled]);
  return reading;
}

/**
 * The chosen ride facts and the current segment share one sheet. Each fact waits for
 * its own source. Time stands at 0:00 until the rider's first pedal stroke.
 */
function RideFactsView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const athlete = useAthlete(ctx);
  const offer = useRideRoute(ctx);
  const entry = useRideEntry(ctx);
  const track = useTrack(offer);
  const workout = useWorkoutSegment(ctx, athlete.ftp, athlete.ride);
  const [state, setState] = useState<PhysicsState>();
  const [position, setPosition] = useState<WorldPosition>();
  const [terrainPreview, setTerrainPreview] = useState<TerrainPreview>();

  useEffect(
    () => ctx.events.subscribe(physicsStateEvent, ({ payload }) => setState(payload)),
    [ctx],
  );
  useEffect(
    () => ctx.events.subscribe(worldPositionEvent, ({ payload }) => setPosition(payload)),
    [ctx],
  );
  useEffect(
    () =>
      ctx.events.subscribe(worldTerrainPreviewEvent, ({ payload }) => setTerrainPreview(payload)),
    [ctx],
  );

  const hud = useHud(ctx);
  const watts = useFactReading(
    ctx,
    metricPowerEvent,
    hud.fields.includes('power') || hud.fields.includes('percentFtp'),
  );
  const heart = useFactReading(ctx, metricHeartRateEvent, hud.fields.includes('heartRate'));
  const rpm = useFactReading(ctx, metricCadenceEvent, hud.fields.includes('cadence'));
  return (
    <FactsPanel
      ctx={ctx}
      athlete={athlete}
      workout={workout}
      seconds={state && riddenSeconds(state)}
      distance={state?.distance}
      speed={state?.speed}
      gradient={state?.road.gradient}
      altitude={position?.altitude}
      watts={watts}
      heart={heart}
      rpm={rpm}
    >
      <CurrentSegmentView
        workout={workout}
        offer={offer}
        track={track}
        state={state}
        position={position}
        terrainPreview={terrainPreview}
        language={language}
        text={text}
        entry={entry}
      />
    </FactsPanel>
  );
}

function FactsPanel({
  ctx,
  athlete,
  workout,
  preview = false,
  seconds,
  distance,
  speed,
  gradient,
  altitude,
  watts,
  heart,
  rpm,
  children,
}: {
  readonly ctx: UiContext;
  readonly athlete: ReturnType<typeof useAthlete>;
  readonly workout: ReturnType<typeof useWorkoutSegment>;
  readonly preview?: boolean;
  readonly seconds: number | undefined;
  readonly distance: number | undefined;
  readonly speed: number | undefined;
  readonly gradient: number | undefined;
  readonly altitude: number | undefined;
  readonly watts: MetricReading | undefined;
  readonly heart: MetricReading | undefined;
  readonly rpm: MetricReading | undefined;
  readonly children: ReactNode;
}) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const hud = useHud(ctx);
  const test = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!test.current) return undefined;
    return ctx.slot('hud/ftp-test', test.current, { for: preview ? 'preview' : 'ride' });
  }, [ctx, preview]);
  const number = (value: number, decimals: number) =>
    localizeNumber(formatDecimal(value, decimals), language);
  const metric = (reading: MetricReading | undefined) =>
    describeMetricReading(reading, language).text;
  function fact(kind: HudMetric): { value: string; unit?: string } {
    switch (kind) {
      case 'time':
        return { value: seconds !== undefined ? formatDuration(seconds) : EN_DASH };
      case 'distance':
        return { value: distance !== undefined ? number(distance / 1000, 2) : EN_DASH, unit: 'km' };
      case 'speed':
        return { value: speed !== undefined ? number(speed * 3.6, 1) : EN_DASH, unit: 'km/h' };
      case 'power':
        return { value: metric(watts), unit: 'W' };
      case 'heartRate':
        return { value: metric(heart), unit: 'bpm' };
      case 'cadence':
        return { value: metric(rpm), unit: 'rpm' };
      case 'gradient':
        return {
          value: gradient !== undefined ? formatGrade(gradient * 100, language) : EN_DASH,
          unit: '%',
        };
      case 'elevation':
        return { value: altitude === undefined ? EN_DASH : number(altitude, 0), unit: 'm' };
      case 'percentFtp':
        return {
          value:
            athlete.ftp && watts?.status === 'available'
              ? number((100 * watts.value) / athlete.ftp, 0)
              : EN_DASH,
          unit: '%',
        };
    }
  }

  // Keep the units clear of the next column on century rides and multi-hour sessions.
  const longReadout = (distance ?? 0) >= 99995 || (seconds ?? 0) >= 36000;
  const metrics = hud.fields.filter((kind) => kind !== null);
  const count = hud.fields.length;
  const width = `clamp(${112 * count}px, ${(26 * count) / 3}vw, ${Math.round((392 * count) / 3)}px)`;
  return (
    <section
      data-testid="ride-facts"
      data-hud-part="fields"
      aria-label={metrics.map((kind) => text[kind]).join(', ') || undefined}
      style={{
        ...HUD_PANEL_GLASS,
        position: 'absolute',
        // Below the window's title bar; at the top edge in fullscreen.
        top: 'var(--ridrs-hud-inset-top)',
        left: '50%',
        transform: 'translateX(-50%)',
        width,
        // Keep clear of the right-hand map. Extra fields wrap on smaller displays.
        maxWidth: 'max(336px, calc(100% - 744px))',
        containerType: 'inline-size',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        pointerEvents: 'none',
      }}
    >
      {hud.progressRing && workout.step?.durationSeconds ? (
        <WorkoutProgressRing
          trailRef={workout.trailRef}
          progress={workout.step.progress}
          colour={stepColour(workout.step.percentFtp, athlete.powerZones)}
        />
      ) : null}
      {metrics.length > 0 && (
        <div
          data-hud-fields
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(93px, 1fr))',
            rowGap: 8,
            columnGap: 12,
            fontSize: longReadout
              ? 'min(var(--ridrs-size-value), 1.4em)'
              : 'var(--ridrs-size-value)',
            padding: '10px 16px',
          }}
        >
          {hud.fields.map((kind, index) =>
            kind === null ? (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: An empty cell belongs to this fixed position.
                key={index}
                aria-hidden="true"
                style={{ minHeight: 'calc(var(--ridrs-size-label) * 1.15 + 2px + 1.08em)' }}
              />
            ) : (
              <Fact key={kind} kind={kind} label={text[kind]} {...fact(kind)} />
            ),
          )}
        </div>
      )}
      <div data-testid="slot-hud-ftp-test" ref={test} />
      {children}
    </section>
  );
}

/**
 * The gauge HUD's layer: the `hud/widget` slot of the plain HUD in the lower corners, above the
 * room the screen keeps at the bottom (`--ridrs-hud-inset-bottom`), so every
 * other widget keeps its place. It lets pointer events through; only the widgets take them.
 */
function GaugeHudView({ ctx }: { readonly ctx: UiContext }) {
  const widgets = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!widgets.current) return undefined;
    return ctx.slot('hud/widget', widgets.current);
  }, [ctx]);

  return (
    <div data-testid="hud" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      <div
        data-testid="slot-hud-widget"
        ref={widgets}
        style={{
          position: 'absolute',
          left: 16,
          right: 16,
          bottom: 'var(--ridrs-hud-inset-bottom-left, var(--ridrs-hud-inset-bottom))',
          display: 'flex',
          // Widgets that do not fit wrap upwards, keeping the first ones in the bottom row.
          flexWrap: 'wrap-reverse',
          gap: 8,
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          pointerEvents: 'none',
        }}
      />
    </div>
  );
}

export const GaugeHud: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<GaugeHudView ctx={ctx} />);
  return () => root.unmount();
};

export const Telemetry: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<TelemetryView ctx={ctx} />);
  return () => root.unmount();
};

export const RideFacts: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<RideFactsView ctx={ctx} />);
  return () => root.unmount();
};

export const RouteBox: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<RouteBoxView ctx={ctx} container={container} />);
  return () => root.unmount();
};

type ZoneGaugeInput = UiCapabilityInput<typeof zoneGaugeCapability>;

/**
 * The power or heart rate dial of the ride as a preview (ADR 0142): the same scale and zone colours
 * as the HUD. Without a value every zone is drawn at full width and the FTP or LTHR stands at the
 * centre, named where the average's label stands; with a value (a zone pointed at) the dial looks
 * as in the ride: the thin track, lit up to the value in its zone's colour. No average, no target.
 */
function ZoneGaugeView({
  ctx,
  input,
}: {
  readonly ctx: UiContext;
  readonly input: ZoneGaugeInput;
}) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const { ftp, lthr, maxHeartRate, powerZones, heartRateZones } = input.athlete;
  const power = input.kind === 'power';
  const scale = power
    ? powerScale(ftp, powerZones)
    : heartRateScale(heartRateZones, lthr, maxHeartRate);
  const value = input.value ?? (power ? ftp : lthr);
  // A value in the open last zone lights the whole scale: that zone has no end of its own.
  const zones = power
    ? (powerZones ?? defaultPowerZones())
    : (heartRateZones ?? (lthr === undefined ? undefined : defaultHeartRateZones(lthr)));
  const open =
    zones !== undefined && zones.length > 0 && zones[zones.length - 1]?.upTo === undefined;
  const last = scale.bands[scale.bands.length - 1];
  const litTo =
    input.value !== undefined && open && last && input.value > last.from ? scale.max : undefined;
  const unit = power ? 'W' : 'bpm';
  const reading: MetricReading | undefined =
    value === undefined
      ? undefined
      : { status: 'available', value, unit, deviceId: 'preview', measuredAt: 0, receivedAt: 0 };
  return (
    <div
      data-testid={`zone-gauge-${input.kind}`}
      style={{ display: 'flex', justifyContent: 'center' }}
    >
      <Gauge
        kind={power ? 'power' : 'heart-rate'}
        label={power ? text.power : text.heartRate}
        unit={unit}
        reading={reading}
        scale={scale}
        language={language}
        threshold={power ? ftp : lthr}
        zoneName={text.zone}
        zones={input.value === undefined ? 'full' : 'track'}
        litTo={litTo}
        hysteresis={false}
        {...(input.value === undefined
          ? { caption: { text: power ? text.ftp : text.lthr, tone: 'threshold' as const } }
          : {})}
      />
    </div>
  );
}

export const ZoneGauge: UiCapabilityComponent<typeof zoneGaugeCapability> = (
  container,
  ctx,
  input,
) => {
  // React's own element inside the container: the shell empties the container on release.
  const host = document.createElement('div');
  container.append(host);
  const root = createRoot(host);
  let shown = JSON.stringify(input);
  root.render(<ZoneGaugeView ctx={ctx} input={input} />);
  return {
    update(next) {
      const key = JSON.stringify(next);
      if (key === shown) return;
      shown = key;
      root.render(<ZoneGaugeView ctx={ctx} input={next} />);
    },
    release() {
      root.unmount();
    },
  };
};
