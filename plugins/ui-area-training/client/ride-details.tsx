// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type CompletedWorkout,
  DEFAULT_PROVIDER,
  filesSaveService,
  isRideBinned,
  type RideAnalysis,
  rideBriefingSetService,
  type RideSummary,
  routeOfferState,
  trainingHistoryDetailService,
  trainingHistoryFitService,
  trainingHistoryPeaksService,
  trainingHistoryState,
  trashItemState,
} from '@ridrs/contracts';
import { BackPill, Button, iconStyle, PREVIEW_CSS } from '@ridrs/ui-preview';
import type { UiContext } from '@ridrs/ui-sdk';
import { useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import type { Messages } from './i18n/en.ts';
import { messages } from './i18n/index.ts';
import { RideMap } from './ride-map.tsx';
import { RIDE_CSS } from './ride-style.ts';

const PLAY = new URL('./assets/icons/play.svg', import.meta.url).href;
const DOWNLOAD = new URL('./assets/icons/download.svg', import.meta.url).href;
const icons = [
  new URL('./assets/icons/clock.svg', import.meta.url).href,
  new URL('./assets/icons/route.svg', import.meta.url).href,
  new URL('./assets/icons/mountain.svg', import.meta.url).href,
  new URL('./assets/icons/zap.svg', import.meta.url).href,
  new URL('./assets/icons/trending-up.svg', import.meta.url).href,
  new URL('./assets/icons/chart-column.svg', import.meta.url).href,
] as const;
const BACK = new URL('./assets/icons/chevron-left.svg', import.meta.url).href;
type Labels = Messages['history'];
type Interval = RideAnalysis['intervals'][number];
type Peaks = NonNullable<RideSummary['peakPower']>;
const windows = [
  ['s5', 5],
  ['m1', 60],
  ['m5', 300],
  ['m20', 1200],
] as const;
const channels = [
  ['power', 'W', 'accent'],
  ['heartRate', 'bpm', 'danger'],
  ['cadence', 'rpm', 'info'],
  ['speed', 'km/h', 'warn'],
] as const;

function time(seconds: number) {
  const s = Math.floor(seconds);
  const two = (n: number) => String(n).padStart(2, '0');
  return [s >= 3600 ? Math.floor(s / 3600) : undefined, two(Math.floor(s / 60) % 60), two(s % 60)]
    .filter((v) => v !== undefined)
    .join(':');
}
const rounded = (n?: number | null) => (n == null ? '—' : Math.round(n));

/** A failed or still pending comparison cannot confer a personal record. */
function Records({ ctx, data, text }: { ctx: UiContext; data: RideAnalysis; text: Labels }) {
  const source = useStateEntries(ctx, trainingHistoryState).get(DEFAULT_PROVIDER);
  const bin = useStateEntries(ctx, trashItemState);
  const ids = useMemo(
    () =>
      source?.data?.workouts
        .filter(
          (ride) =>
            ride.id !== data.summary.sessionId && !isRideBinned(bin, DEFAULT_PROVIDER, ride.id),
        )
        .map((ride) => ride.id) ?? [],
    [source, bin, data],
  );
  const own = data.summary.peakPower;
  const [comparison, setComparison] = useState<{ ids: string[]; best?: Peaks }>();
  useEffect(() => {
    if (source?.status !== 'ready') return;
    let cancelled = false;
    async function compare() {
      const best = { ...own };
      try {
        for (const id of ids) {
          const { peaks } = await ctx.call(trainingHistoryPeaksService, { id });
          if (cancelled) return;
          for (const [key] of windows) {
            const power = peaks?.[key];
            if (power !== undefined) best[key] = Math.max(best[key] ?? 0, power);
          }
        }
        setComparison({ ids, best });
      } catch (error) {
        ctx.logger.warn('Incomplete power records', error);
        if (!cancelled) setComparison({ ids });
      }
    }
    void compare();
    return () => {
      cancelled = true;
    };
  }, [ctx, ids, own, source?.status]);
  const pending = comparison?.ids !== ids;
  return (
    <section className="rh-panel rh-peaks">
      <h2>
        {text.peaks}
        <small>{text.local}</small>
      </h2>
      <div className="rh-row rh-label">
        <span>{text.period}</span>
        <span />
        <span>{text.ride}</span>
        <span>{text.best}</span>
      </div>
      {windows.map(([key, seconds]) => {
        const value = own?.[key];
        const best = pending ? undefined : comparison?.best?.[key];
        const record = value !== undefined && value > 0 && value === best;
        return (
          <div
            key={key}
            className="rh-row"
            data-record={record ? seconds : undefined}
            data-watts={rounded(value)}
          >
            <span>{seconds === 5 ? '5 s' : `${seconds / 60} min`}</span>
            <span className="rh-meter" aria-hidden="true">
              {value !== undefined && best !== undefined && best > 0 && (
                <i style={{ width: `${(100 * value) / best}%` }} />
              )}
            </span>
            <strong>{value === undefined ? '—' : `${rounded(value)} W`}</strong>
            <span>
              {record ? '★ ' : ''}
              {best === undefined ? '—' : `${rounded(best)} W`}
            </span>
          </div>
        );
      })}
      {pending || !comparison?.best ? (
        <small role="status">{pending ? text.pending : text.incomplete}</small>
      ) : null}
    </section>
  );
}

/** Each break in a sensor stream starts a new path. Keep the peaks and troughs when reducing
 * long rides to screen resolution. A solitary reading still paints a short stroke. */
function trace(values: (number | null)[], low: number, high: number) {
  let path = '';
  let pen = false;
  let area = '';
  let lastX = 0;
  const draw = (i: number, v: number) => {
    const x = Math.round((i * 10000) / values.length) / 10;
    const y = Math.round(96 - ((v - low) * 90) / (high - low));
    if (!pen) area += `M${x} 100`;
    area += `L${x} ${y}`;
    lastX = x;
    path += pen ? `L${x} ${y}` : `M${x} ${y}h0.5`;
    pen = true;
  };
  const stride = Math.max(1, Math.ceil(values.length / 1000));
  for (let i = 0; i < values.length; ) {
    if (values[i] == null) {
      if (pen) area += `L${lastX} 100Z`;
      pen = false;
      i++;
      continue;
    }
    let min = i;
    let max = i;
    const end = i + stride;
    while (i < end && values[i] != null) {
      if ((values[i] as number) < (values[min] as number)) min = i;
      if ((values[i] as number) > (values[max] as number)) max = i;
      i++;
    }
    draw(Math.min(min, max), values[Math.min(min, max)] as number);
    if (min !== max) draw(Math.max(min, max), values[Math.max(min, max)] as number);
  }
  if (pen) area += `L${lastX} 100Z`;
  return { path, area };
}

function Timeline({
  data,
  text,
  selected,
  at,
  setCursor,
  clear,
}: {
  data: RideAnalysis;
  text: Labels;
  selected?: Interval;
  at?: number;
  setCursor: (time?: number) => void;
  clear: () => void;
}) {
  const n = data.tracks.power.length;
  const plots = useMemo(
    () =>
      channels.map(([key, unit, colour]) => {
        const values = data.tracks[key];
        const target = key === 'power' ? data.tracks.target : [];
        const samples = values.filter((v) => v !== null);
        const scale = samples.concat(target.filter((v) => v !== null));
        const min = scale.reduce((a, b) => Math.min(a, b), Infinity);
        const max = scale.reduce((a, b) => Math.max(a, b), 0);
        const tick = key === 'power' ? 20 : key === 'speed' ? 2 : 10;
        const low = scale.length ? Math.max(0, Math.floor(min / tick - 0.5) * tick) : 0;
        const high = Math.ceil(max / tick + 0.5) * tick;
        const mean =
          key === 'power'
            ? data.summary.averagePower
            : samples.length
              ? samples.reduce((a, b) => a + b, 0) / samples.length
              : undefined;
        const { path: line, area } = trace(values, low, high);
        return {
          key,
          unit,
          colour,
          values,
          mean,
          line,
          area,
          low,
          high,
          goal: trace(target, low, high).path,
        };
      }),
    [data],
  );
  const pos = (s: number) => `${(100 * s) / Math.max(1, n)}%`;
  return (
    <section className="rh-panel rh-timeline">
      <h2>
        {text.chart}
        {selected && (
          <button className="pv-button pv-link" type="button" onClick={clear}>
            {text.reset}
          </button>
        )}
        {plots[0]?.goal && (
          <small className="rh-goal">
            {text.target}
            {at === undefined ? '' : ` ${rounded(data.tracks.target[at])} W`}
          </small>
        )}
        {at === undefined && <small>{text.averages}</small>}
      </h2>
      <div className="rh-tracks">
        {plots.map(({ key, unit, colour, values, mean, line, goal, area, low, high }) => {
          const value = at === undefined ? mean : values[at];
          return (
            <div
              className="rh-track"
              key={key}
              data-track={key}
              data-second={at}
              style={{ color: `var(--ridrs-${colour})` }}
            >
              <div className="rh-reading">
                <span>{text[key]}</span>
                <strong>{rounded(value)}</strong> {unit}
              </div>
              <div className="rh-graph">
                {key === 'power' && at !== undefined && (
                  <b
                    className="rh-timestamp"
                    style={{ left: `clamp(34px,${pos(at)},100% - 34px)` }}
                  >
                    {time(at)}
                  </b>
                )}
                {(line || goal) && (
                  <div className="rh-scale" aria-hidden="true">
                    <span>{high}</span>
                    <span>{(high + low) / 2}</span>
                    <span>{low}</span>
                  </div>
                )}
                {selected && (
                  <i
                    data-highlight=""
                    style={{ left: pos(selected.from), width: pos(selected.to - selected.from) }}
                  />
                )}
                {!line && <small>{text.empty}</small>}
                <svg
                  viewBox="0 0 1000 100"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                  fill="none"
                  stroke="currentColor"
                >
                  <defs>
                    <linearGradient id={`rh-fill-${key}`} x2="0" y2="1">
                      <stop stopColor="currentColor" stopOpacity=".24" />
                      <stop offset="1" stopColor="currentColor" stopOpacity=".015" />
                    </linearGradient>
                  </defs>
                  <path d={area} fill={`url(#rh-fill-${key})`} stroke="none" />
                  <path d={line} vectorEffect="non-scaling-stroke" strokeWidth="1.5" />
                  {goal && (
                    <>
                      <path
                        d={goal}
                        stroke="var(--ridrs-bg)"
                        strokeDasharray="6 4"
                        vectorEffect="non-scaling-stroke"
                        strokeWidth="3"
                      />
                      <path
                        d={goal}
                        stroke="var(--ridrs-text)"
                        strokeDasharray="6 4"
                        vectorEffect="non-scaling-stroke"
                        strokeWidth="1.5"
                      />
                    </>
                  )}
                </svg>
                {at !== undefined && (
                  <i className="rh-marker" style={{ left: pos(at) }}>
                    {value != null && (
                      <i
                        style={{ top: `${9 + 0.82 * (96 - ((value - low) * 90) / (high - low))}%` }}
                      />
                    )}
                  </i>
                )}
              </div>
            </div>
          );
        })}
        {n > 0 && (
          <input
            className="rh-scrub"
            type="range"
            min={0}
            max={n - 1}
            value={at ?? 0}
            aria-label={text.cursor}
            aria-valuetext={[
              time(at ?? 0),
              ...plots.map(
                ({ key, unit, values }) => `${text[key]} ${rounded(values[at ?? 0])} ${unit}`,
              ),
            ].join(', ')}
            onPointerMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setCursor(
                Math.max(
                  0,
                  Math.min(n - 1, Math.floor(((e.clientX - rect.left) * n) / rect.width)),
                ),
              );
            }}
            onFocus={() => setCursor(at ?? 0)}
            onBlur={() => setCursor(undefined)}
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse' && !e.currentTarget.matches(':focus-visible'))
                setCursor(undefined);
            }}
            onChange={(e) => setCursor(e.currentTarget.valueAsNumber)}
          />
        )}
      </div>
      <div className="rh-axis">
        {[0, 1, 2, 3, 4].map((t) => (
          <span key={t} style={{ left: `${t * 25}%` }}>
            {time((data.summary.rideTimeMs * t) / 4000)}
          </span>
        ))}
      </div>
    </section>
  );
}

function Dashboard({
  ctx,
  data,
  text,
  stats,
  route,
}: {
  ctx: UiContext;
  data: RideAnalysis;
  text: Labels;
  stats: ReactNode;
  route?: string;
}) {
  const [selected, setSelected] = useState<Interval>();
  const [cursor, setCursor] = useState<number>();
  const at = cursor ?? (selected ? Math.floor((selected.from + selected.to) / 2) : undefined);
  const select = (step?: Interval) => {
    setCursor(undefined);
    setSelected(step);
  };
  return (
    <>
      {data.positions.length > 1 ? (
        <div className="rh-overview">
          {stats}
          <RideMap
            positions={data.positions}
            selected={selected}
            at={at}
            title={route}
            text={text}
          />
        </div>
      ) : (
        stats
      )}
      <div className="rh-body">
        <Timeline
          at={at}
          setCursor={setCursor}
          data={data}
          text={text}
          selected={selected}
          clear={() => select(undefined)}
        />
        <div className="rh-side">
          <section className="rh-panel rh-steps">
            <h2>
              {text.intervals}
              <small>{data.intervals.length || ''}</small>
            </h2>
            {!data.intervals.length ? (
              <small>{text.free}</small>
            ) : (
              <>
                <div className="rh-row rh-label">
                  <span>#</span>
                  <span>{text.period}</span>
                  <span>{text.target} W</span>
                  <span>{text.actual} W</span>
                  <span>Δ W</span>
                </div>
                <div className="rh-scroll">
                  {data.intervals.map((step, index) => {
                    const { from, to, target, actual } = step;
                    const delta =
                      actual == null || target == null
                        ? undefined
                        : Math.round(actual) - Math.round(target);
                    return (
                      <button
                        type="button"
                        className="rh-row"
                        data-interval={index}
                        key={from}
                        aria-pressed={selected === step}
                        aria-label={`${text.intervals} ${step.index + 1}, ${time(to - from)}, ${text.target} ${rounded(target)} W, ${text.actual} ${rounded(actual)} W`}
                        onClick={() => select(selected === step ? undefined : step)}
                      >
                        <span>{step.index + 1}</span>
                        <span>{time(to - from)}</span>
                        <span>{rounded(target)}</span>
                        <strong>{rounded(actual)}</strong>
                        <span>{delta === undefined ? '—' : `${delta > 0 ? '+' : ''}${delta}`}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </section>
          <Records ctx={ctx} data={data} text={text} />
        </div>
      </div>
    </>
  );
}

export function RideDetails({
  ctx,
  ride,
  id,
  close,
}: {
  ctx: UiContext;
  ride: CompletedWorkout;
  id?: string;
  close: () => void;
}) {
  const { history: text, dateLocale } = useMessages(ctx, messages);
  const routes = useStateEntries(ctx, routeOfferState);
  const [data, setData] = useState<RideAnalysis>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    header.current?.querySelector('button')?.focus();
    if (!id) return;
    let active = true;
    ctx.call(trainingHistoryDetailService, { id }).then(
      (result) => {
        if (active) setData(result);
      },
      (error) => {
        ctx.logger.warn('Cannot open ride', error);
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [id, ctx]);
  const perform = async (action: 'fit' | 'repeat' | 'workout' | 'route') => {
    if (!id || busy) return;
    setBusy(true);
    setNotice('');
    try {
      if (action === 'fit') {
        const { data } = await ctx.call(trainingHistoryFitService, { id });
        const answer = await ctx.call(filesSaveService, {
          fileName: `ridrs-${ride.date}${ride.startedAt === undefined ? '' : '-' + ride.startedAt}.fit`,
          mediaType: 'application/vnd.ant.fit',
          data,
        });
        if (answer.saved) setNotice(text.saved);
      } else {
        const workout = action === 'route' ? undefined : data?.workout;
        await ctx.call(rideBriefingSetService, {
          key: 'fixed',
          briefing: {
            world: action === 'workout' ? null : (data?.world ?? null),
            workout: workout ? { kind: 'recorded', workout } : { kind: 'none' },
          },
        });
        ctx.navigate('briefing');
      }
    } catch (error) {
      ctx.logger.warn('Ride action failed', error);
      setNotice(text.error);
    } finally {
      setBusy(false);
    }
  };
  const summary = data?.summary;
  const duration = summary ? summary.rideTimeMs / 1000 : ride.durationSeconds;
  const load = summary?.trainingLoad ?? ride.trainingLoad;
  const date = new Intl.DateTimeFormat(dateLocale, { dateStyle: 'long' }).format(
    new Date(ride.date + 'T12:00:00'),
  );
  const stats = [
    { label: text.duration, value: duration === undefined ? undefined : time(duration), unit: '' },
    {
      label: text.distance,
      value:
        summary?.distance === undefined
          ? undefined
          : (summary.distance / 1000).toLocaleString(dateLocale, { maximumFractionDigits: 2 }),
      unit: 'km',
    },
    { label: text.ascent, value: summary?.ascent, unit: 'm' },
    { label: text.average, value: summary?.averagePower, unit: 'W' },
    { label: 'NP', value: summary?.normalizedPower, unit: 'W' },
    { label: text.load, value: load, unit: 'TSS' },
  ];
  const both = data?.workout && data.world;
  const world = data?.world;
  const route =
    world &&
    [...routes.values()].find(
      (offer) => offer.world.landscape === world.landscape && offer.world.route === world.route,
    );
  const info = stats.some((stat) => stat.value !== undefined) && (
    <div className="rh-stats">
      {stats.map(({ label, value, unit }, i) =>
        value === undefined ? null : (
          <div key={label}>
            <i className="pv-glyph" aria-hidden="true" style={iconStyle(icons[i] as string)} />
            <div>
              <span>{label}</span>
              <strong>{typeof value === 'number' ? rounded(value) : value}</strong> {unit}
            </div>
          </div>
        ),
      )}
    </div>
  );
  const title = ride.name === 'Ride' && route ? route.title : ride.name;
  return (
    <div className="pv-page rh" data-testid="ride-analysis">
      <style>{PREVIEW_CSS}</style>
      <style>{RIDE_CSS}</style>
      <header ref={header} className="rh-head">
        <BackPill icon={BACK} onClick={close}>
          {text.calendar}
        </BackPill>
        <div className="rh-title">
          <div className="rh-label">
            {text.title} · {date}
          </div>
          <h1>{title}</h1>
        </div>
        {id && (
          <Button icon={DOWNLOAD} disabled={busy} onClick={() => void perform('fit')}>
            {text.fit}
          </Button>
        )}
        {data && ctx.hasScreen('briefing') && (
          <>
            {both && (
              <>
                <Button disabled={busy} title={route?.title} onClick={() => void perform('route')}>
                  {text.route}
                </Button>
                <Button
                  disabled={busy}
                  title={text.recorded}
                  onClick={() => void perform('workout')}
                >
                  {text.workout}
                </Button>
              </>
            )}
            <Button
              icon={PLAY}
              variant="primary"
              disabled={busy}
              title={data.workout ? text.recorded : undefined}
              onClick={() => void perform('repeat')}
            >
              {text.repeat}
            </Button>
          </>
        )}
      </header>
      {notice && <div role="status">{notice}</div>}
      {data ? (
        <Dashboard ctx={ctx} data={data} text={text} stats={info} route={route?.title} />
      ) : (
        <>
          {info}
          <p className="pv-muted" role="status">
            {!id ? text.summary : failed ? text.failed : text.loading}
          </p>
        </>
      )}
    </div>
  );
}
