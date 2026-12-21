// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  activityAthleteEvent,
  activityWorkoutRequestedEvent,
  activityWorldRequestedEvent,
  cardPicture,
  athleteProfileState,
  dataSourceState,
  type EventDefinition,
  listedOffers,
  type MetricReading,
  metricHeartRateEvent,
  metricPowerEvent,
  type RideSummary,
  type RideWorkout,
  type RideWorld,
  type RouteOffer,
  rideSummaryState,
  routeOfferState,
  routeProfileCapability,
  trainingCalendarState,
  trainingLibraryState,
  trashItemState,
  type UiCapabilityInput,
  workoutChartCapability,
  withoutBinned,
} from '@ridrs/contracts';
import { buttonClass, DurationStepper } from '@ridrs/ui-preview';
import type { UiCapabilityHandle, UiContext } from '@ridrs/ui-sdk';
import { useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { type SelectionFilter, type SelectionItem, SELECTION_CSS, SelectionView } from '@ridrs/ui-selection';
import { type TrainingZones, templateLengths, type WorkoutAthlete, workoutMetrics } from '@ridrs/workout';
import {
  type CSSProperties,
  memo,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  type ChartBox,
  clock,
  HEART_RATE_BINS,
  heartRateZonesOf,
  histogram,
  POWER_BINS,
  performanceChart,
  powerZonesInWatts,
} from './dashboard-model.ts';
import type { Messages } from './i18n/en.ts';
import { messages } from './i18n/index.ts';
import {
  availableWorkouts,
  choiceAtLength,
  offerOf,
  type Refusal,
  resolveAthlete,
  resolveWorkoutForRide,
  sameRideWorkout,
  sameWorld,
} from './menu-choice.ts';
import { RIDE_MENU_CSS } from './ride-menu-style.ts';

/** Screens of other plugins the ride menu opens, when they are there (ADR 0098, ADR 0108). */
const SETTINGS = 'settings';
const DEVICES = 'setup';
const DEFAULT_PROVIDER = 'ridrs';

const icon = (name: string) => new URL(`./assets/icons/${name}.svg`, import.meta.url).href;
const ICONS = {
  clock: icon('clock'),
  distance: icon('route'),
  power: icon('zap'),
  heart: icon('heart'),
  elevation: icon('mountain'),
  play: icon('play'),
  map: icon('map'),
  devices: icon('bluetooth'),
  settings: icon('settings'),
  finish: icon('flag'),
  chevron: icon('chevron-right'),
  chart: icon('chart-column'),
  menu: icon('menu'),
} as const;

/** The series of the chart, in the colours of the legend. */
const SERIES_COLOURS = { power: '#ffb62e', heartRate: '#ff5a8a', target: '#a9bddb' } as const;

/**
 * Where the focus goes when the ride menu mounts again: the row that opened the devices or the
 * settings, so Back from them lands where the rider was (AGENTS.md rule 12). Kept by the client
 * module, which outlives the screen.
 */
let returnFocus: 'devices' | 'settings' | undefined;

/** Planned calendar entries count from the local day on. */
function localDate(now: number): string {
  const at = new Date(now);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

function Icon({ src, className }: { readonly src: string; readonly className?: string }) {
  return (
    <span
      className={`rm-icon${className ? ` ${className}` : ''}`}
      aria-hidden="true"
      style={{ '--icon': `url("${src}")` } as CSSProperties}
    />
  );
}

/** The latest reading of a live metric while it is available; `undefined` without one. */
function useLive(ctx: UiContext, event: EventDefinition<MetricReading>): number | undefined {
  const [value, setValue] = useState<number>();
  useEffect(
    () =>
      ctx.events.subscribe(event, ({ payload }) =>
        setValue(payload.status === 'available' ? payload.value : undefined),
      ),
    [ctx, event],
  );
  return value;
}

/** The athlete's zones and FTP as the HUD has them: the ride's FTP over the profile's. */
function useAthlete(ctx: UiContext) {
  const profiles = useStateEntries(ctx, athleteProfileState);
  const chosen = useStateEntries(ctx, dataSourceState).get('athlete.profile')?.provider ?? DEFAULT_PROVIDER;
  const profile = profiles.get(chosen)?.data;
  const [rideFtp, setRideFtp] = useState<number>();
  useEffect(
    () => ctx.events.subscribe(activityAthleteEvent, ({ payload }) => setRideFtp(payload.athlete.ftp)),
    [ctx],
  );
  return useMemo(() => ({ ...profile, ftp: rideFtp ?? profile?.ftp }), [profile, rideFtp]);
}

function useSummary(ctx: UiContext, sessionId: string | undefined): RideSummary | undefined {
  const summaries = useStateEntries(ctx, rideSummaryState);
  return sessionId ? summaries.get(sessionId) : undefined;
}

function useNumbers(text: Messages) {
  return useMemo(() => {
    const format = (digits: number) => new Intl.NumberFormat(text.locale, { maximumFractionDigits: digits, minimumFractionDigits: digits });
    return { whole: format(0), one: format(1), two: format(2) };
  }, [text.locale]);
}

// ---- The header and the strip of the ride's numbers -----------------------------------------

function LiveSummary({ ctx, sessionId }: { readonly ctx: UiContext; readonly sessionId: string | undefined }) {
  const text = useMessages(ctx, messages);
  const numbers = useNumbers(text);
  const summary = useSummary(ctx, sessionId);
  const power = useLive(ctx, metricPowerEvent);
  const heartRate = useLive(ctx, metricHeartRateEvent);
  const items: readonly { key: string; icon: string; label: string; value: ReactNode }[] = [
    { key: 'time', icon: ICONS.clock, label: text.time, value: summary ? clock(summary.rideTimeMs) : '–' },
    {
      key: 'distance',
      icon: ICONS.distance,
      label: text.distance,
      value:
        summary?.distance === undefined
          ? '–'
          : withUnit(numbers.one.format(summary.distance / 1000), 'km') +
            (summary.skipped ? ` · ↷ ${numbers.whole.format(summary.skipped)} m` : ''),
    },
    {
      key: 'power',
      icon: ICONS.power,
      label: text.power,
      value: power === undefined ? '–' : withUnit(numbers.whole.format(power), 'W'),
    },
    {
      key: 'heart-rate',
      icon: ICONS.heart,
      label: text.heartRate,
      value: heartRate === undefined ? '–' : withUnit(numbers.whole.format(heartRate), 'bpm'),
    },
    {
      key: 'elevation',
      icon: ICONS.elevation,
      label: text.elevation,
      value: summary?.ascent === undefined ? '–' : withUnit(numbers.whole.format(summary.ascent), 'm'),
    },
  ];
  return (
    <dl className="rm-strip" data-testid="ride-menu-summary" aria-label={text.summary}>
      {items.map((item) => (
        <div key={item.key} data-metric={item.key}>
          <Icon src={item.icon} />
          <dt>{item.label}</dt>
          <dd data-value="">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

const withUnit = (value: string, unit: string) => (
  <>
    {value} <small>{unit}</small>
  </>
);

// ---- The controls ---------------------------------------------------------------------------

type ChartInput = UiCapabilityInput<typeof workoutChartCapability>;

/** The workout's structure through `ui.workout-chart` (ADR 0083), variant `micro`. */
function WorkoutProfile({
  ctx,
  input,
  className = 'rm-card-graphic',
}: {
  readonly ctx: UiContext;
  readonly input: ChartInput;
  readonly className?: string;
}) {
  const place = useRef<HTMLDivElement>(null);
  const handle = useRef<UiCapabilityHandle<typeof workoutChartCapability>>(undefined);
  const drawn = useRef(input);
  useEffect(() => {
    const element = place.current;
    if (!element) return undefined;
    const chart = ctx.render(workoutChartCapability, element, drawn.current);
    handle.current = chart;
    return () => {
      chart.release();
      handle.current = undefined;
    };
  }, [ctx]);
  useEffect(() => {
    if (drawn.current === input) return;
    drawn.current = input;
    handle.current?.update(input);
  }, [input]);
  return <div ref={place} className={className} data-testid="ride-menu-workout-chart" />;
}

/** The route's elevation through `ui.route-profile` (ADR 0083): variant `card` on the dashboard, `panel` in the list. */
function RouteProfile({
  ctx,
  route,
  variant = 'card',
  className = 'rm-card-graphic',
}: {
  readonly ctx: UiContext;
  readonly route: string;
  readonly variant?: 'card' | 'panel';
  readonly className?: string;
}) {
  const place = useRef<HTMLDivElement>(null);
  const handle = useRef<UiCapabilityHandle<typeof routeProfileCapability>>(undefined);
  const drawn = useRef<{ route: string; variant: 'card' | 'panel' }>({ route, variant });
  useEffect(() => {
    const element = place.current;
    if (!element) return undefined;
    const profile = ctx.render(routeProfileCapability, element, drawn.current);
    handle.current = profile;
    return () => {
      profile.release();
      handle.current = undefined;
    };
  }, [ctx]);
  useEffect(() => {
    if (drawn.current.route === route && drawn.current.variant === variant) return;
    drawn.current = { route, variant };
    handle.current?.update(drawn.current);
  }, [route, variant]);
  return <div ref={place} className={className} data-testid="ride-menu-route-profile" />;
}

/** One card that shows what the ride has and opens the choice of another. */
function ChoiceCard({
  focus,
  iconSrc,
  label,
  title,
  detail,
  graphic,
  onOpen,
}: {
  readonly focus: string;
  readonly iconSrc: string;
  readonly label: string;
  readonly title: string;
  readonly detail: string;
  readonly graphic: ReactNode;
  readonly onOpen: () => void;
}) {
  const id = useId();
  return (
    <button
      type="button"
      className="rm-card"
      data-focus={focus}
      aria-label={label}
      aria-describedby={id}
      onClick={onOpen}
    >
      <Icon src={iconSrc} />
      <span className="rm-card-text" id={id}>
        <span className="rm-label" aria-hidden="true">
          {label}
        </span>
        <span className="rm-card-title">{title}</span>
        <span className="rm-card-detail">{detail}</span>
      </span>
      <Icon src={ICONS.chevron} className="rm-chevron" />
      {graphic}
    </button>
  );
}

interface ControlsProps {
  readonly ctx: UiContext;
  readonly world: RideWorld | undefined;
  readonly workout: RideWorkout | undefined;
  readonly activeOffer: RouteOffer | undefined;
  readonly athlete: ChartInput['athlete'];
  readonly backButton: RefObject<HTMLButtonElement | null>;
  readonly onChoose: (what: 'workout' | 'route') => void;
  readonly onFinish: () => void;
}

/**
 * The left column: everything the rider does from here. Back to ride and Finish ride sit one above the
 * other at its foot, where the keys reach them from the rows above. It does not follow the live numbers.
 */
const Controls = memo(function Controls({
  ctx,
  world,
  workout,
  activeOffer,
  athlete,
  backButton,
  onChoose,
  onFinish,
}: ControlsProps) {
  const text = useMessages(ctx, messages);
  const numbers = useNumbers(text);
  const chartInput = useMemo<ChartInput | undefined>(
    () => (workout ? { workout: workout.workout, athlete, variant: 'micro' } : undefined),
    [workout, athlete],
  );
  const routeTitle = world ? (activeOffer?.title ?? world.route ?? text.freeRide) : text.freeRide;
  const routeDetail = activeOffer
    ? `${numbers.one.format(activeOffer.distance / 1000)} km · ↗ ${numbers.whole.format(activeOffer.ascent)} m`
    : text.chooseRoute;
  const open = (screen: typeof DEVICES | typeof SETTINGS) => {
    returnFocus = screen === DEVICES ? 'devices' : 'settings';
    ctx.navigate(screen);
  };
  return (
    <nav className="rm-controls" aria-label={text.controls}>
      <ChoiceCard
        focus="workout"
        iconSrc={ICONS.power}
        label={text.workout}
        title={workout?.workout.name ?? text.noWorkout}
        detail={workout ? (workout.workout.description ?? text.workoutRunning) : text.chooseWorkout}
        graphic={chartInput ? <WorkoutProfile ctx={ctx} input={chartInput} /> : null}
        onOpen={() => onChoose('workout')}
      />
      <ChoiceCard
        focus="route"
        iconSrc={ICONS.map}
        label={text.route}
        title={routeTitle}
        detail={routeDetail}
        graphic={activeOffer ? <RouteProfile ctx={ctx} route={activeOffer.id} /> : null}
        onOpen={() => onChoose('route')}
      />
      {ctx.hasScreen(DEVICES) ? (
        <button type="button" className="rm-row" data-focus="devices" onClick={() => open(DEVICES)}>
          <Icon src={ICONS.devices} />
          <span>{text.devices}</span>
          <Icon src={ICONS.chevron} className="rm-chevron" />
        </button>
      ) : null}
      {ctx.hasScreen(SETTINGS) ? (
        <button type="button" className="rm-row" data-focus="settings" onClick={() => open(SETTINGS)}>
          <Icon src={ICONS.settings} />
          <span>{text.settings}</span>
          <Icon src={ICONS.chevron} className="rm-chevron" />
        </button>
      ) : null}
      <div className="rm-finish-area">
        <button
          ref={backButton}
          type="button"
          className={buttonClass('primary', 'lg', 'rm-primary')}
          data-focus="back"
          onClick={() => ctx.leave()}
        >
          <Icon src={ICONS.play} />
          {text.backToRide}
        </button>
        <button type="button" className={buttonClass('danger', 'lg', 'rm-finish')} onClick={onFinish}>
          <Icon src={ICONS.finish} />
          {text.finishRide}
        </button>
      </div>
    </nav>
  );
});

// ---- The analysis ---------------------------------------------------------------------------

/** Room around the histogram's plot: the zone labels inside the bands at the top, the ticks below. */
const HISTOGRAM_PAD = { left: 10, right: 40, bottom: 20, labels: 24 } as const;
/** A bin narrower than this is too thin to read: the bins widen instead. */
const MIN_BAR_PX = 5;

/** A zone's colour as its band's label: lit to a readable lightness on the navy, hue kept. */
const labelColour = (colour: string) => `oklch(from ${colour} max(l, 0.8) c h)`;

/**
 * How the ride's power or heart rate was distributed: a bar per small range of values (5 W, 2 bpm,
 * wider on a long axis) with the time spent there, over muted bands of the athlete's zones at their
 * real widths; the maximum and the average above it, the average also marked in the chart.
 */
function DistributionPanel({
  ctx,
  kind,
  title,
  iconSrc,
  iconClass,
  unit,
  binWidths,
  fromZero,
  zones,
  secondsAt,
  noZones,
  noData,
}: {
  readonly ctx: UiContext;
  readonly kind: 'power' | 'heart-rate';
  readonly title: string;
  readonly iconSrc: string;
  readonly iconClass?: string;
  readonly unit: string;
  readonly binWidths: readonly number[];
  readonly fromZero: boolean;
  readonly zones: TrainingZones | undefined;
  readonly secondsAt: Readonly<Record<string, number>> | undefined;
  readonly noZones: string;
  readonly noData: string;
}) {
  const text = useMessages(ctx, messages);
  const numbers = useNumbers(text);
  const [place, setPlace] = useState<HTMLDivElement | null>(null);
  const box = useBox(place);
  const plot = {
    x: HISTOGRAM_PAD.left,
    width: Math.max(box.width - HISTOGRAM_PAD.left - HISTOGRAM_PAD.right, 1),
    bottom: box.height - HISTOGRAM_PAD.bottom,
  };
  const chart = useMemo(
    () =>
      zones && secondsAt
        ? histogram(secondsAt, zones, { binWidths, fromZero, maxBins: Math.floor(plot.width / MIN_BAR_PX) })
        : undefined,
    [zones, secondsAt, binWidths, fromZero, plot.width],
  );
  const [hover, setHover] = useState<number>();
  const xOf = (value: number) =>
    chart ? plot.x + ((value - chart.min) / (chart.max - chart.min)) * plot.width : plot.x;
  const barTop = HISTOGRAM_PAD.labels;
  const barRoom = Math.max(plot.bottom - barTop, 1);
  const hovered = chart?.bars.find((bar) => bar.from === hover);
  const range = (from: number, to: number) => `${numbers.whole.format(from)}–${numbers.whole.format(to)} ${unit}`;

  const figure = (name: 'max' | 'avg', label: string, value: number | undefined) => (
    <div data-figure={name}>
      <dt>{label}</dt>
      <dd data-value="">
        {value === undefined ? '–' : numbers.whole.format(value)}
        {value === undefined ? null : <small> {unit}</small>}
      </dd>
    </div>
  );

  // The chart's place stays while there is no data yet, so that it is measured from the start.
  const body = !zones ? (
    <p className="rm-empty">{noZones}</p>
  ) : !chart ? (
    <div ref={setPlace} className="rm-chart rm-histogram">
      <p className="rm-empty">{noData}</p>
    </div>
  ) : (
    <div
      ref={setPlace}
      className="rm-chart rm-histogram"
      onPointerMove={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const value = chart.min + ((event.clientX - rect.left - plot.x) / plot.width) * (chart.max - chart.min);
        const from = chart.min + Math.floor((value - chart.min) / chart.binWidth) * chart.binWidth;
        setHover(chart.bars.some((bar) => bar.from === from) ? from : undefined);
      }}
      onPointerLeave={() => setHover(undefined)}
    >
      <svg viewBox={`0 0 ${box.width} ${box.height}`} role="img" aria-label={title}>
        {chart.bands.map((band) => {
          const x = xOf(band.from);
          const width = xOf(band.to) - x;
          return (
            <g
              key={band.zone}
              data-band={text.zone(band.zone)}
              data-from={Math.round(band.from)}
              data-to={Math.round(band.to)}
            >
              <rect x={x} y={0} width={width} height={plot.bottom} fill={band.colour} fillOpacity={0.2} />
              {width >= 16 ? (
                <text
                  className="rm-band-label"
                  x={x + width / 2}
                  y={15}
                  textAnchor="middle"
                  style={{ fill: labelColour(band.colour) }}
                >
                  {text.zone(band.zone)}
                </text>
              ) : null}
            </g>
          );
        })}
        {chart.bars.map((bar) => {
          const x = xOf(bar.from) + 0.5;
          const width = Math.max(xOf(bar.from + chart.binWidth) - xOf(bar.from) - 1, 1);
          const height = Math.max((bar.seconds / chart.peakSeconds) * barRoom, 1);
          const y = plot.bottom - height;
          const r = Math.min(2, width / 2, height);
          return (
            <path
              key={bar.from}
              data-bar=""
              data-range={range(bar.from, bar.to)}
              data-zone={text.zone(bar.zone)}
              data-seconds={Math.round(bar.seconds)}
              className="rm-bar"
              data-hover={bar.from === hover ? 'true' : undefined}
              d={`M${x} ${plot.bottom}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + width - r}Q${x + width} ${y} ${x + width} ${y + r}V${plot.bottom}Z`}
            />
          );
        })}
        <line
          className="rm-average"
          x1={xOf(chart.average)}
          x2={xOf(chart.average)}
          y1={barTop - 4}
          y2={plot.bottom}
        />
        <line className="rm-baseline" x1={plot.x} x2={plot.x + plot.width} y1={plot.bottom} y2={plot.bottom} />
        {chart.ticks.map((tick) => (
          <text key={tick} x={xOf(tick)} y={box.height - 4} textAnchor="middle">
            {numbers.whole.format(tick)}
          </text>
        ))}
        <text x={box.width} y={box.height - 4} textAnchor="end" className="rm-axis-unit">
          {unit}
        </text>
      </svg>
      {hovered ? (
        <div
          className="rm-tip"
          style={{
            left: Math.min(Math.max(xOf(hovered.from + chart.binWidth / 2), 70), box.width - 70),
            top: HISTOGRAM_PAD.labels,
          }}
        >
          <b>{range(hovered.from, hovered.to)}</b>
          <div>
            {text.zone(hovered.zone)} · {clock(hovered.seconds * 1000)} ·{' '}
            {text.percent(numbers.one.format(hovered.percent))}
          </div>
        </div>
      ) : null}
    </div>
  );
  return (
    <section className="rm-panel" data-testid={`distribution-${kind}`} aria-label={title}>
      <h2 className="rm-panel-title">
        <Icon src={iconSrc} {...(iconClass ? { className: iconClass } : {})} />
        {title}
      </h2>
      {zones ? (
        <dl className="rm-figures">
          {figure('max', text.maximum, chart?.maximum)}
          {figure('avg', text.average, chart === undefined ? undefined : Math.round(chart.average))}
        </dl>
      ) : null}
      {body}
    </section>
  );
}

const DEFAULT_BOX: ChartBox = { width: 640, height: 220 };

/**
 * The size of an element as it is laid out, following it; a default where nothing is laid out. The
 * element comes from a callback ref, so a chart whose place appears later (once the data or the
 * athlete's zones are there) is measured too.
 */
function useBox(target: HTMLElement | null): ChartBox {
  const [box, setBox] = useState<ChartBox>(DEFAULT_BOX);
  useLayoutEffect(() => {
    if (!target) return undefined;
    const take = (width: number, height: number) => {
      const next = { width: Math.round(width), height: Math.round(height) };
      if (next.width > 0 && next.height > 0)
        setBox((old) => (old.width === next.width && old.height === next.height ? old : next));
    };
    // Measured at once, before the first paint, and then followed.
    take(target.clientWidth, target.clientHeight);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => take(entry?.contentRect.width ?? 0, entry?.contentRect.height ?? 0));
    observer.observe(target);
    return () => observer.disconnect();
  }, [target]);
  return box;
}

/** Power, heart rate and the target power of the ride so far, on one time axis. */
function PerformancePanel({ ctx, summary }: { readonly ctx: UiContext; readonly summary: RideSummary | undefined }) {
  const text = useMessages(ctx, messages);
  const numbers = useNumbers(text);
  const [place, setPlace] = useState<HTMLDivElement | null>(null);
  const box = useBox(place);
  const series = summary?.series;
  const chart = useMemo(() => (series ? performanceChart(series, box) : undefined), [series, box]);
  const [hover, setHover] = useState<number>();
  const count = series ? Math.max(series.power.length, series.heartRate.length, series.targetPower.length) : 0;
  const tip =
    series && chart && hover !== undefined && hover < count
      ? {
          left: chart.plot.x + ((hover + 0.5) / count) * chart.plot.width,
          time: clock(hover * series.bucketMs),
          power: series.power[hover],
          heartRate: series.heartRate[hover],
          target: series.targetPower[hover],
        }
      : undefined;
  const show = (value: number | null | undefined, unit: string) =>
    value === null || value === undefined ? '–' : `${numbers.whole.format(value)} ${unit}`;
  return (
    <section className="rm-panel" data-testid="ride-performance" aria-label={text.performance}>
      <h2 className="rm-panel-title">
        <Icon src={ICONS.chart} />
        {text.performance}
      </h2>
      <ul className="rm-legend">
        <li>
          <span className="rm-key" style={{ '--key': SERIES_COLOURS.power } as CSSProperties} />
          {text.legendPower}
        </li>
        <li>
          <span className="rm-key" style={{ '--key': SERIES_COLOURS.heartRate } as CSSProperties} />
          {text.legendHeartRate}
        </li>
        <li>
          <span className="rm-key" data-dashed="" style={{ '--key': SERIES_COLOURS.target } as CSSProperties} />
          {text.legendTarget}
        </li>
      </ul>
      <div
        ref={setPlace}
        className="rm-chart"
        onPointerMove={(event) => {
          if (!chart || count === 0) return;
          const rect = event.currentTarget.getBoundingClientRect();
          const x = event.clientX - rect.left - chart.plot.x;
          const index = Math.floor((x / chart.plot.width) * count);
          setHover(index >= 0 && index < count ? index : undefined);
        }}
        onPointerLeave={() => setHover(undefined)}
      >
        {chart ? (
          <svg viewBox={`0 0 ${box.width} ${box.height}`} role="img" aria-label={text.performance}>
            <g>
              {chart.wattTicks.map((tick) => (
                <g key={`w${tick.label}`}>
                  <line
                    x1={chart.plot.x}
                    x2={chart.plot.x + chart.plot.width}
                    y1={tick.at}
                    y2={tick.at}
                    stroke="rgb(255 255 255 / .07)"
                  />
                  <text x={chart.plot.x - 8} y={tick.at + 4} textAnchor="end">
                    {tick.label}
                  </text>
                </g>
              ))}
            </g>
            <g className="rm-bpm-axis">
              {chart.bpmTicks.map((tick) => (
                <text key={`b${tick.label}`} x={chart.plot.x + chart.plot.width + 8} y={tick.at + 4}>
                  {tick.label}
                </text>
              ))}
            </g>
            <g>
              {chart.timeTicks.map((tick) => (
                <text key={`t${tick.label}`} x={tick.at} y={box.height - 4} textAnchor="middle">
                  {tick.label}
                </text>
              ))}
            </g>
            <path d={chart.targetArea} fill={SERIES_COLOURS.target} fillOpacity={0.12} />
            <path
              data-series="target power"
              d={chart.targetPower}
              fill="none"
              stroke={SERIES_COLOURS.target}
              strokeWidth={2}
              strokeDasharray="7 5"
              strokeOpacity={0.9}
            />
            <path data-series="heart rate" d={chart.heartRate} fill="none" stroke={SERIES_COLOURS.heartRate} strokeWidth={2} strokeLinejoin="round" />
            <path data-series="power" d={chart.power} fill="none" stroke={SERIES_COLOURS.power} strokeWidth={2.2} strokeLinejoin="round" />
            {tip ? (
              <line
                x1={tip.left}
                x2={tip.left}
                y1={chart.plot.y}
                y2={chart.plot.y + chart.plot.height}
                stroke="rgb(255 255 255 / .35)"
              />
            ) : null}
          </svg>
        ) : (
          <p className="rm-empty">{text.noRideData}</p>
        )}
        {tip ? (
          <div className="rm-tip" style={{ left: tip.left, top: 0 }}>
            <b>{tip.time}</b>
            {text.legendPowerShort}: {show(tip.power, 'W')} · {text.legendHeartRateShort}: {show(tip.heartRate, 'bpm')} ·{' '}
            {text.legendTargetShort}: {show(tip.target, 'W')}
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** The ride's numbers so far, as the summary has them; a dash for one it cannot know. */
function StatsPanel({ ctx, summary }: { readonly ctx: UiContext; readonly summary: RideSummary | undefined }) {
  const text = useMessages(ctx, messages);
  const numbers = useNumbers(text);
  const value = (number: number | undefined, format: Intl.NumberFormat, unit?: string) =>
    number === undefined ? '–' : unit ? `${format.format(number)} ${unit}` : format.format(number);
  const rows = [
    ...(summary?.skipped ? [[text.skippedDistance, value(summary.skipped, numbers.whole, 'm')] as const] : []),
    [text.averagePower, value(summary?.averagePower, numbers.whole, 'W')],
    [text.normalizedPower, value(summary?.normalizedPower, numbers.whole, 'W')],
    [text.intensityFactor, value(summary?.intensityFactor, numbers.two)],
    [text.trainingLoad, value(summary?.trainingLoad, numbers.whole)],
    [text.energy, value(summary?.energy, numbers.whole, 'kcal')],
    [text.averageCadence, value(summary?.averageCadence, numbers.whole, 'rpm')],
  ] as const;
  return (
    <section className="rm-panel" data-testid="ride-stats" aria-label={text.stats}>
      <h2 className="rm-panel-title">
        <Icon src={ICONS.chart} />
        {text.stats}
      </h2>
      <dl className="rm-stats">
        {rows.map(([label, shown]) => (
          <div key={label} data-stat="">
            <dt>{label}</dt>
            <dd>{shown}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Analysis({ ctx, sessionId }: { readonly ctx: UiContext; readonly sessionId: string | undefined }) {
  const text = useMessages(ctx, messages);
  const summary = useSummary(ctx, sessionId);
  const athlete = useAthlete(ctx);
  const powerZones = useMemo(() => powerZonesInWatts(athlete.ftp, athlete.powerZones), [athlete.ftp, athlete.powerZones]);
  const heartRateZones = useMemo(
    () => heartRateZonesOf(athlete.heartRateZones, athlete.lthr),
    [athlete.heartRateZones, athlete.lthr],
  );
  return (
    <div className="rm-analysis">
      <div className="rm-analysis-row rm-zones">
        <DistributionPanel
          ctx={ctx}
          kind="power"
          title={text.powerDistribution}
          iconSrc={ICONS.power}
          iconClass="rm-power-icon"
          unit="W"
          binWidths={POWER_BINS}
          fromZero
          zones={powerZones}
          secondsAt={summary?.powerSeconds}
          noZones={text.noPowerZones}
          noData={text.noPowerData}
        />
        <DistributionPanel
          ctx={ctx}
          kind="heart-rate"
          title={text.heartRateDistribution}
          iconSrc={ICONS.heart}
          unit="bpm"
          binWidths={HEART_RATE_BINS}
          fromZero={false}
          zones={heartRateZones}
          secondsAt={summary?.heartRateSeconds}
          noZones={text.noHeartRateZones}
          noData={text.noHeartRateData}
        />
      </div>
      <div className="rm-analysis-row rm-perf">
        <PerformancePanel ctx={ctx} summary={summary} />
        <StatsPanel ctx={ctx} summary={summary} />
      </div>
    </div>
  );
}

// ---- The choice of a workout or a route ----------------------------------------------------

/** The key of riding on without a workout or without a route. */
const NONE = 'none';
const FREE_RIDE = 'free-ride';
const ON_DEVICE = 'on-device';

/** "1 h 3 min", "45 min", "30 s". */
function durationText(seconds: number): string {
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h > 0) return m > 0 ? `${h} h ${m} min` : `${h} h`;
  if (m > 0) return total % 60 > 0 ? `${m} min ${total % 60} s` : `${m} min`;
  return `${total} s`;
}

/** Only the filters that some, but not all, of the items belong to: the others change nothing. */
function useful(items: readonly SelectionItem[], filters: readonly SelectionFilter[]): readonly SelectionFilter[] {
  const filtered = items.filter((item) => item.filters);
  return filters.filter(({ id }) => {
    const count = filtered.filter((item) => item.filters?.includes(id)).length;
    return count > 0 && count < filtered.length;
  });
}

/** The workouts on offer, in the briefing's list (ADR 0130); Confirm asks the ride for the change. */
function WorkoutChoice({
  ctx,
  workout,
  athlete,
  problem,
  onCancel,
  onPick,
}: {
  readonly ctx: UiContext;
  readonly workout: RideWorkout | undefined;
  readonly athlete: WorkoutAthlete;
  readonly problem: Refusal | undefined;
  readonly onCancel: () => void;
  readonly onPick: (choice: RideWorkout | undefined) => void;
}) {
  const text = useMessages(ctx, messages);
  const libraries = useStateEntries(ctx, trainingLibraryState);
  const calendars = useStateEntries(ctx, trainingCalendarState);
  const bin = useStateEntries(ctx, trashItemState);
  const choices = useMemo(
    () => availableWorkouts(libraries, withoutBinned(calendars, bin), localDate(Date.now())),
    [libraries, calendars, bin],
  );
  const all = useMemo(() => [...choices.planned, ...choices.library], [choices]);
  const items = useMemo<readonly SelectionItem[]>(
    () => [
      { key: NONE, name: text.noWorkout, content: () => ({ facts: [text.withoutWorkout] }) },
      ...all.map((each) => ({
        key: each.key,
        name: each.name,
        filters: [each.date === undefined ? 'library' : 'planned', ...(each.folder ? [`folder/${each.folder}`] : [])],
        content: () => {
          const { durationSeconds, trainingLoad } = workoutMetrics(each.ride.workout, athlete);
          return {
            facts: [
              durationText(durationSeconds),
              ...(trainingLoad === undefined ? [] : [`${text.trainingLoad} ${Math.round(trainingLoad)}`]),
              ...(each.date ? [`${text.planned} ${each.date}`] : []),
              ...(each.folder ? [each.folder] : []),
            ],
            preview: (
              <WorkoutProfile
                ctx={ctx}
                className="br-chart"
                input={{ workout: each.ride.workout, athlete, variant: 'micro' }}
              />
            ),
          };
        },
      })),
    ],
    [ctx, all, athlete, text],
  );
  const filters = useful(items, [
    { id: 'planned', label: text.planned },
    { id: 'library', label: text.library },
    ...[...new Set(choices.library.flatMap(({ folder }) => folder ?? []))]
      .sort((a, b) => a.localeCompare(b))
      .map((folder) => ({ id: `folder/${folder}`, label: folder })),
  ]);
  const committed =
    workout === undefined ? NONE : all.find((each) => sameRideWorkout(workout, each.ride))?.key;
  // The length chosen for each template (ADR 0174); the ridden one's to begin with, else its usual length.
  const [lengths, setLengths] = useState<Readonly<Record<string, number>>>({});
  const lengthOf = (key: string): number | undefined =>
    lengths[key] ?? (key === committed ? workout?.library?.durationSeconds : undefined);
  const adjust = (key: string) => {
    const choice = all.find((each) => each.key === key);
    const offered = choice?.ride.planned ? undefined : templateLengths(choice?.template);
    if (!offered || offered.choices.length < 2) return null;
    const value = lengthOf(key);
    return (
      <span className="rm-length" data-testid="selection-duration">
        <DurationStepper
          label={text.length}
          shorter={text.shorter}
          longer={text.longer}
          choices={offered.choices}
          value={value !== undefined && offered.choices.includes(value) ? value : offered.usual}
          format={(seconds) => `${Math.round(seconds / 60)} min`}
          onChange={(seconds) => setLengths((was) => ({ ...was, [key]: seconds }))}
        />
      </span>
    );
  };
  return (
    <div className="rm-select">
      <SelectionView
        kind="workout"
        text={text}
        hint={problem ? text.refusal[problem] : undefined}
        items={items}
        filters={filters}
        committed={committed}
        credits={[]}
        cancelLabel={text.cancel}
        onCancel={onCancel}
        adjust={adjust}
        onConfirm={(key) => {
          const choice = key === NONE ? undefined : all.find((each) => each.key === key);
          onPick(choice ? choiceAtLength(choice, lengthOf(key)) : undefined);
        }}
      />
    </div>
  );
}

/** The routes on offer, in the briefing's list (ADR 0130); one not on this device is shown but not taken. */
function RouteChoice({
  ctx,
  world,
  offers,
  onCancel,
  onPick,
}: {
  readonly ctx: UiContext;
  readonly world: RideWorld | undefined;
  readonly offers: readonly RouteOffer[];
  readonly onCancel: () => void;
  readonly onPick: (world: RideWorld | undefined) => void;
}) {
  const text = useMessages(ctx, messages);
  const numbers = useNumbers(text);
  const items = useMemo<readonly SelectionItem[]>(
    () => [
      { key: FREE_RIDE, name: text.freeRide, content: () => ({ facts: [text.withoutRoute] }) },
      ...offers.map((each) => {
        const ready = each.availability.state === 'ready';
        return {
          key: each.id,
          name: each.title,
          ...cardPicture(each),
          disabled: !ready,
          filters: ready ? [ON_DEVICE] : [],
          content: () => ({
            facts: [
              `${numbers.one.format(each.distance / 1000)} km`,
              `${numbers.whole.format(each.ascent)} m`,
              ...(each.duration === undefined ? [] : [durationText(each.duration)]),
              ...(ready ? [] : [text.notDownloaded]),
            ],
            preview: each.sparkline ? <RouteProfile ctx={ctx} route={each.id} variant="panel" className="br-profile" /> : undefined,
          }),
        };
      }),
    ],
    [ctx, offers, numbers, text],
  );
  const filters = useful(items, [{ id: ON_DEVICE, label: text.onDevice }]);
  const credits = useMemo(
    () => [
      ...new Set(offers.flatMap(({ credits }) => (credits ? [`${credits.author} · ${credits.source} · ${credits.license}`] : []))),
      ...(offers.some((each) => cardPicture(each).generated) ? [text.aiExplained] : []),
    ],
    [offers, text],
  );
  const committed = world === undefined ? FREE_RIDE : offers.find((each) => sameWorld(world, each.world))?.id;
  return (
    <div className="rm-select">
      <SelectionView
        kind="route"
        text={text}
        hint={undefined}
        items={items}
        filters={filters}
        defaultFilter={ON_DEVICE}
        committed={committed}
        credits={credits}
        cancelLabel={text.cancel}
        onCancel={onCancel}
        onConfirm={(key) => {
          if (key === FREE_RIDE) return onPick(undefined);
          const picked = offers.find((each) => each.id === key);
          if (picked && picked.availability.state === 'ready') onPick(picked.world);
        }}
      />
    </div>
  );
}

// ---- The ride menu --------------------------------------------------------------------------

type View = 'dashboard' | 'workout' | 'route';

/**
 * The ride menu over a ride that goes on (ADR 0147): a live dashboard of the ride and its
 * controls. It owns no part of the ride: it reads the ride summary and the live metrics, and asks
 * for a change of workout or route on the bus, as before (ADR 0108).
 */
export function RideMenu({
  ctx,
  sessionId,
  world,
  workout,
  rideFtp,
  onFinish,
}: {
  readonly ctx: UiContext;
  readonly sessionId: string | undefined;
  readonly world: RideWorld | undefined;
  readonly workout: RideWorkout | undefined;
  readonly rideFtp: number | undefined;
  readonly onFinish: () => void;
}) {
  const text = useMessages(ctx, messages);
  const profiles = useStateEntries(ctx, athleteProfileState);
  const sources = useStateEntries(ctx, dataSourceState);
  const offers = useStateEntries(ctx, routeOfferState);
  const athlete = useAthlete(ctx);

  const root = useRef<HTMLElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const [view, setView] = useState<View>('dashboard');
  const [problem, setProblem] = useState<Refusal>();
  // What gets the focus once the view is drawn: on the first draw, Back to ride or the row that
  // opened the devices or the settings. Live numbers never move it.
  const focusNext = useRef<string | undefined>(returnFocus ?? 'back');
  returnFocus = undefined;

  // biome-ignore lint/correctness/useExhaustiveDependencies: each view, once drawn, puts the focus where it belongs.
  useEffect(() => {
    const next = focusNext.current;
    if (next === undefined) return;
    focusNext.current = undefined;
    const scope = root.current;
    if (next === 'pick') {
      const target =
        scope?.querySelector<HTMLElement>('[data-picker] [aria-pressed="true"]:not(:disabled)') ??
        scope?.querySelector<HTMLElement>('[data-picker] button:not(:disabled)');
      target?.focus();
      return;
    }
    scope?.querySelector<HTMLElement>(`[data-focus="${next}"]`)?.focus();
  }, [view]);

  const back = useRef(() => {});
  back.current = () => {
    if (view !== 'dashboard') {
      focusNext.current = view;
      setProblem(undefined);
      setView('dashboard');
      return;
    }
    ctx.leave();
  };
  useEffect(() => ctx.onBack(() => back.current()), [ctx]);

  const choiceAthlete = useMemo(() => resolveAthlete(profiles, sources, rideFtp), [profiles, sources, rideFtp]);
  const sortedOffers = useMemo(() => listedOffers(offers.values()).sort((a, b) => a.title.localeCompare(b.title)), [offers]);
  const activeOffer = useMemo(() => offerOf(world, offers.values()), [world, offers]);
  const chartAthlete = useMemo<ChartInput['athlete']>(
    () => ({
      ...(athlete.ftp === undefined ? {} : { ftp: athlete.ftp }),
      ...(athlete.lthr === undefined ? {} : { lthr: athlete.lthr }),
      ...(athlete.maxHeartRate === undefined ? {} : { maxHeartRate: athlete.maxHeartRate }),
      ...(athlete.powerZones === undefined ? {} : { powerZones: athlete.powerZones }),
      ...(athlete.heartRateZones === undefined ? {} : { heartRateZones: athlete.heartRateZones }),
    }),
    [athlete],
  );

  // Stable for the controls, which do not draw again for the live numbers.
  const finish = useRef(onFinish);
  finish.current = onFinish;
  const onFinishStable = useRef(() => finish.current());
  const choose = useRef((what: 'workout' | 'route') => {
    focusNext.current = 'pick';
    setView(what);
  });

  const onPickWorkout = (choice: RideWorkout | undefined) => {
    if (choice) {
      const resolved = resolveWorkoutForRide(choice, choiceAthlete);
      if (!resolved.ok) {
        setProblem(resolved.refusal);
        return;
      }
      ctx.events.publish(activityWorkoutRequestedEvent, { workout: resolved.ride });
    } else {
      ctx.events.publish(activityWorkoutRequestedEvent, {});
    }
    setProblem(undefined);
    focusNext.current = 'workout';
    setView('dashboard');
  };

  const onPickWorld = (next: RideWorld | undefined) => {
    ctx.events.publish(activityWorldRequestedEvent, next ? { world: next } : {});
    focusNext.current = 'route';
    setView('dashboard');
  };

  return (
    <main ref={root} className="rm" data-testid="debriefing">
      <style>{SELECTION_CSS}</style>
      <style>{RIDE_MENU_CSS}</style>
      <header className="rm-head">
        <Icon src={ICONS.menu} className="rm-head-icon" />
        <h1>{text.menuTitle}</h1>
        <p className="rm-intro">{text.menuSubtitle}</p>
      </header>
      {/* The dialog's close, 16 px from its corner like every dialog's (the kit's). */}
      <button type="button" className="pv-dialog-close" aria-label={text.close} onClick={() => ctx.leave()} />
      <LiveSummary ctx={ctx} sessionId={sessionId} />
      {view === 'dashboard' ? (
        <div className="rm-body">
          <Controls
            ctx={ctx}
            world={world}
            workout={workout}
            activeOffer={activeOffer}
            athlete={chartAthlete}
            backButton={backButton}
            onChoose={choose.current}
            onFinish={onFinishStable.current}
          />
          <Analysis ctx={ctx} sessionId={sessionId} />
        </div>
      ) : view === 'workout' ? (
        <WorkoutChoice
          ctx={ctx}
          workout={workout}
          athlete={choiceAthlete}
          problem={problem}
          onCancel={() => back.current()}
          onPick={onPickWorkout}
        />
      ) : (
        <RouteChoice
          ctx={ctx}
          world={world}
          offers={sortedOffers}
          onCancel={() => back.current()}
          onPick={onPickWorld}
        />
      )}
    </main>
  );
}
