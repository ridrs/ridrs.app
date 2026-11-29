// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  athleteProfileState,
  carries,
  DEFAULT_PROVIDER,
  DRAG_REMOVABLE,
  DRAG_ROUTE,
  DRAG_WORKOUT,
  type DragData,
  dataSourceState,
  draggedRouteSchema,
  draggedWorkoutSchema,
  NEXT_RIDE_KEY,
  type NextRide,
  type NextRideChange,
  nextRideSetService,
  nextRideState,
  type RideBriefing,
  readDragged,
  routeOfferState,
  setDragged,
  trainingCalendarState,
  trainingHistoryState,
  trainingLibraryState,
  trashItemState,
} from '@ridrs/contracts';
import { iconStyle, reactComponent } from '@ridrs/ui-preview';
import type { UiContext } from '@ridrs/ui-sdk';
import { useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { doneToday, offeredPlan, plannedLater } from '@ridrs/workout';
import { type DragEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { calendarProvider, planView } from '../plan-view.ts';
import { openBriefing } from './briefing.ts';
import { dayLabel, durationLabel } from './format.ts';
import { type Messages, messages } from './i18n/index.ts';
import { chartAthlete, chartWorkout, WorkoutChartSlot } from './workout-chart.tsx';

/** From Lucide (ISC, see the folder's LICENSE), painted as masks in the text colour. */
const WORKOUT = new URL('./assets/icons/dumbbell.svg', import.meta.url).href;
const ROUTE = new URL('./assets/icons/route.svg', import.meta.url).href;
const PLAY = new URL('./assets/icons/play.svg', import.meta.url).href;

/**
 * A tile on the Ride page (ADR 0123): the title and where the plan comes from, then the workout
 * and the route side by side (stacked on a narrow window), then Start. The workout is the plan's
 * of now, by itself, or the rider's; an empty place names the next planned workout. Each filled
 * part has its Remove button and can be dragged onto the bin; the tile takes a dropped workout or
 * route. Every control is a button in the tile's order, for the keyboard and the controller.
 */
const CSS = `
.nr { display: flex; flex-direction: column; gap: 14px; height: 100%; box-sizing: border-box; padding: 18px 20px;
  border-radius: var(--ridrs-radius-card, 16px); background: var(--ridrs-card-quiet); box-shadow: var(--ridrs-edge);
  color: var(--ridrs-text); font: var(--ridrs-size-small) var(--ridrs-font-text); transition: box-shadow var(--ridrs-ease); }
/* Over the picture behind the greeting, with its two diagonal bands (ADR 0125), the tile is one pane
   of dark glass: thicker on the left, behind the title and the workout, thinner to the right, so
   the bands and the picture show through and both lines run on under it. No layer lies over the
   tile's edge (an inset shadow of 1 px), so it stays whole all the way round. */
@supports (backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)) {
  .nr { background: linear-gradient(90deg, rgb(10 15 26 / .62) 0%, rgb(12 18 31 / .46) 55%, rgb(14 21 36 / .3) 100%);
    backdrop-filter: blur(2px); -webkit-backdrop-filter: blur(2px); }
  .nr-source { color: var(--ridrs-text); text-shadow: 0 1px 2px rgb(0 0 0 / .8), 0 0 8px rgb(0 0 0 / .6); }
}
.nr-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.nr-title { margin: 0; color: var(--ridrs-accent); font: 600 var(--ridrs-size-label) var(--ridrs-font-mono);
  letter-spacing: .12em; text-transform: uppercase; }
.nr-source { color: var(--ridrs-text-muted); font-size: var(--ridrs-size-label); }
/* The workout and the route stand on the glass itself, apart by a hairline, not as cards. */
.nr-parts { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: 24px; flex: 1; }
[data-breakpoint="compact"] .nr-parts { grid-template-columns: minmax(0, 1fr); gap: 16px; }
.nr-part { position: relative; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.nr-parts > .nr-part + .nr-part { padding-left: 24px; border-left: 1px solid rgb(255 255 255 / .14); }
[data-breakpoint="compact"] .nr-parts > .nr-part + .nr-part { padding: 16px 0 0; border-left: 0;
  border-top: 1px solid rgb(255 255 255 / .14); }
.nr-part:not([data-empty]) { cursor: grab; }
.nr-part[data-empty] { color: var(--ridrs-text-muted); }
.nr-row { display: flex; align-items: center; gap: 10px; min-width: 0; }
.nr-badge { flex: none; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 50%;
  background: rgb(204 255 0 / .14); color: var(--ridrs-accent); }
.nr-part[data-empty] .nr-badge { background: none; color: var(--ridrs-text-muted); }
.nr-glyph { flex: none; width: 16px; height: 16px; background: currentColor;
  mask: var(--icon) center / contain no-repeat; -webkit-mask: var(--icon) center / contain no-repeat; }
.nr-text { display: flex; flex-direction: column; min-width: 0; line-height: 1.25; }
.nr-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; color: var(--ridrs-text); }
.nr-part[data-empty] .nr-name { font-weight: 500; }
.nr-fact { color: var(--ridrs-text); opacity: .78; font-size: var(--ridrs-size-label); }
.nr-fact > span + span::before { content: "·"; margin: 0 6px; }
.nr-fact[data-gone] { color: var(--ridrs-warn); opacity: 1; }
.nr-origin { color: var(--ridrs-text-muted); font-size: var(--ridrs-size-label); }
.nr-done { color: var(--ridrs-accent); font-weight: 600; }
.nr-chart { min-height: 0; }
.nr-button { align-self: flex-start; min-height: 32px; padding: 4px 12px; border: 1px solid var(--ridrs-line);
  border-radius: var(--ridrs-radius-pill); background: none; color: var(--ridrs-text); font: inherit;
  font-size: var(--ridrs-size-label); cursor: pointer; }
.nr-offer { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; color: var(--ridrs-text-muted);
  font-size: var(--ridrs-size-label); }
.nr-start { display: inline-flex; align-items: center; justify-content: center; gap: 10px; align-self: flex-start;
  min-height: 44px; padding: 0 22px; border: none; border-radius: var(--ridrs-radius-pill); cursor: pointer;
  background: var(--ridrs-accent); color: var(--ridrs-accent-text); font: 600 var(--ridrs-size-small) var(--ridrs-font-text); }
.nr-start:disabled { cursor: default; background: var(--ridrs-surface-raised); color: var(--ridrs-text-muted); }
.nr-button:focus-visible, .nr-start:focus-visible { outline: 2px solid var(--ridrs-accent); outline-offset: 2px; }
/* While a workout or a route is dragged, the tile shows its edge in volt; over it, solid. */
.nr[data-armed] { box-shadow: 0 0 0 1px var(--ridrs-accent); }
.nr[data-over] { box-shadow: 0 0 0 2px var(--ridrs-accent); }
@media (prefers-reduced-motion: reduce) { .nr { transition: none; } }
`;

/** What a drop of `data` changes: the dropped workout or route in its place. */
function dropped(data: DragData | null): NextRideChange | undefined {
  const workout = readDragged(data, DRAG_WORKOUT, draggedWorkoutSchema);
  const route = readDragged(data, DRAG_ROUTE, draggedRouteSchema);
  if (!workout && !route) return undefined;
  return { action: 'set', ...(workout ? { workout } : {}), ...(route ? { route } : {}) };
}

/** Whether a drag carries something the next ride takes: all a target sees while it hovers. */
const takes = (data: DragData | null) => carries(data, DRAG_WORKOUT) || carries(data, DRAG_ROUTE);

/** What starting the next ride fixes in the briefing: the workout the briefing finds, and the route. */
function fixedOf(next: NextRide): RideBriefing {
  const { workout, route } = next;
  return {
    ...(route ? { world: route.world } : {}),
    ...(workout?.kind === 'library'
      ? { workout: { kind: 'library' as const, from: workout.from, workoutId: workout.workoutId } }
      : workout?.kind === 'planned'
        ? { workout: { kind: 'planned' as const, from: workout.from, id: workout.id } }
        : {}),
  };
}

const Glyph = ({ icon }: { readonly icon: string }) => (
  <span className="nr-badge">
    <span className="nr-glyph" aria-hidden="true" style={iconStyle(icon)} />
  </span>
);

/** A filled part: dragged onto the bin, it is taken out (the bin takes it as a move and keeps nothing). */
function Filled({
  attribute,
  name,
  text,
  onTakenOut,
  testId,
  children,
}: {
  readonly attribute: string;
  readonly name: string;
  readonly text: Messages;
  readonly onTakenOut: () => void;
  readonly testId?: string;
  readonly children: ReactNode;
}) {
  return (
    <div
      className="nr-part"
      {...{ [attribute]: '' }}
      {...(testId ? { 'data-testid': testId } : {})}
      title={`${name} · ${text.dragToBin}`}
      draggable
      onDragStart={(event: DragEvent<HTMLElement>) => {
        event.dataTransfer?.setData('text/plain', name);
        setDragged(event.dataTransfer, DRAG_REMOVABLE, { kind: 'dismissed', title: name });
        if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
      }}
      onDragEnd={(event: DragEvent<HTMLElement>) => {
        if (event.dataTransfer?.dropEffect === 'move') onTakenOut();
      }}
    >
      {children}
    </div>
  );
}

function NextRideView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const next = useStateEntries(ctx, nextRideState).get(NEXT_RIDE_KEY) ?? {};
  const libraries = useStateEntries(ctx, trainingLibraryState);
  const calendars = useStateEntries(ctx, trainingCalendarState);
  const histories = useStateEntries(ctx, trainingHistoryState);
  const choices = useStateEntries(ctx, dataSourceState);
  const bin = useStateEntries(ctx, trashItemState);
  const profiles = useStateEntries(ctx, athleteProfileState);
  const offers = useStateEntries(ctx, routeOfferState);
  // The UI reads the wall clock for "today", never drives anything with it.
  const now = Date.now();
  // The plan is read again when the app state changes; the day changes with it (the host settles it at midnight).
  const view = useMemo(
    () => planView({ now: Date.now(), choices, calendars, histories, bin }),
    [choices, calendars, histories, bin],
  );
  const provider = calendarProvider(choices, calendars);
  const calendar = calendars.get(provider);
  const athlete = useMemo(
    () => chartAthlete(profiles.get(choices.get('athlete.profile')?.provider ?? DEFAULT_PROVIDER)?.data),
    [profiles, choices],
  );
  // Whether the chart is drawn: it says the duration and the load itself then.
  const [chartDrawn, setChartDrawn] = useState(false);
  // Marked while something it takes is dragged anywhere in the window, and while it hovers.
  const [armed, setArmed] = useState(false);
  const [over, setOver] = useState(false);
  useEffect(() => {
    const start = (event: globalThis.DragEvent) => setArmed(takes(event.dataTransfer));
    const end = () => {
      setArmed(false);
      setOver(false);
    };
    document.addEventListener('dragstart', start);
    document.addEventListener('dragend', end);
    document.addEventListener('drop', end);
    return () => {
      document.removeEventListener('dragstart', start);
      document.removeEventListener('dragend', end);
      document.removeEventListener('drop', end);
    };
  }, []);
  // A drag outlives the render it started in.
  const latest = useRef(ctx);
  latest.current = ctx;

  const change = (what: NextRideChange) => {
    latest.current
      .call(nextRideSetService, { key: NEXT_RIDE_KEY, change: what })
      .catch((error: unknown) => ctx.logger.warn(`Could not change the next ride: ${String(error)}`));
  };

  // What the providers say of the workout and the route now; gone once a loaded list lacks it.
  const { workout, route } = next;
  const library = workout?.kind === 'library' ? libraries.get(workout.from) : undefined;
  const plannedIn = workout?.kind === 'planned' ? calendars.get(workout.from) : undefined;
  const listed =
    workout?.kind === 'library'
      ? library?.data?.workouts.find((each) => each.id === workout.workoutId)
      : workout?.kind === 'planned'
        ? plannedIn?.data?.workouts.find((each) => each.id === workout.id)
        : undefined;
  const workoutGone = workout !== undefined && listed === undefined && (library ?? plannedIn)?.data !== undefined;
  const offer = route ? offers.get(route.offer) : undefined;
  const routeGone = route !== undefined && offers.size > 0 && offer === undefined;
  const km = offer
    ? new Intl.NumberFormat(text.numberLocale, { maximumFractionDigits: 1 }).format(offer.distance / 1000)
    : undefined;
  const startable = workout !== undefined || route !== undefined;
  const start = () => {
    if (startable) openBriefing(ctx, fixedOf(next));
  };

  const source = calendar?.data ? calendar.label : undefined;
  const fromPlan = workout !== undefined && next.workoutFrom === 'plan';
  const later = view && !workout ? plannedLater(view) : undefined;
  const offered = view ? offeredPlan(next, view) : undefined;
  const done = view !== undefined && !workout && doneToday(view);
  const origin =
    workout === undefined
      ? undefined
      : !fromPlan
        ? text.chosenByYou
        : workout.kind === 'planned' && view && workout.date < view.today
          ? text.fromPlanMissed(source ?? provider)
          : text.fromPlan(source ?? provider);
  // The workout the tile draws: the one in it, else the next planned one.
  const shown = listed ?? later;
  const chart = shown ? chartWorkout(shown) : undefined;
  const chartSlot = chart ? (
    <div className="nr-chart" data-testid="next-workout-chart">
      <WorkoutChartSlot ctx={ctx} workout={chart} athlete={athlete} variant="mini" onAvailability={setChartDrawn} />
    </div>
  ) : null;
  // The day of a planned workout; its duration and load while the chart does not say them itself.
  const plannedOn = workout?.kind === 'planned' ? workout.date : later?.date;
  const facts = (
    <span className="nr-fact">
      {plannedOn ? <span data-testid="next-workout-day">{dayLabel(plannedOn, now, text)}</span> : null}
      {!chart || !chartDrawn ? (
        <>
          {shown?.durationSeconds === undefined ? null : (
            <span data-testid="next-workout-duration">{durationLabel(shown.durationSeconds)}</span>
          )}
          {shown?.trainingLoad === undefined ? null : (
            <span data-testid="next-workout-load">{text.load(Math.round(shown.trainingLoad))}</span>
          )}
        </>
      ) : null}
    </span>
  );

  return (
    <section
      className="nr"
      data-next-ride
      aria-label={text.nextRide}
      data-armed={armed || undefined}
      data-over={(armed && over) || undefined}
      onDragOver={(event) => {
        if (!takes(event.dataTransfer)) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        const what = dropped(event.dataTransfer);
        if (!what) return;
        event.preventDefault();
        setOver(false);
        change(what);
      }}
    >
      <style>{CSS}</style>
      <header className="nr-head">
        <h2 className="nr-title">{text.nextRide}</h2>
        {source ? (
          <span className="nr-source" data-next-ride-source>
            {calendar?.status === 'offline' ? `${source} · ${text.offline}` : source}
          </span>
        ) : null}
      </header>
      <div className="nr-parts">
        {workout ? (
          <Filled
            attribute="data-next-ride-workout"
            name={workout.name}
            text={text}
            onTakenOut={() => change({ action: 'remove', part: 'workout' })}
            {...(workout.kind === 'planned' ? { testId: 'next-workout' } : {})}
          >
            <div className="nr-row">
              <Glyph icon={WORKOUT} />
              <span className="nr-text">
                <span className="nr-name" data-next-ride-name data-testid="next-workout-name">
                  {workout.name}
                </span>
                {workoutGone ? (
                  <span className="nr-fact" data-gone>
                    {text.gone}
                  </span>
                ) : (
                  facts
                )}
                <span className="nr-origin" data-next-ride-origin>
                  {origin}
                </span>
              </span>
            </div>
            {chartSlot}
            <button type="button" className="nr-button" onClick={() => change({ action: 'remove', part: 'workout' })}>
              {text.removeWorkout}
            </button>
          </Filled>
        ) : (
          <div className="nr-part" data-empty data-next-ride-workout {...(later ? { 'data-testid': 'next-workout' } : {})}>
            <div className="nr-row">
              <Glyph icon={WORKOUT} />
              <span className="nr-text">
                {done ? (
                  <span className="nr-done" data-next-ride-done>
                    {text.todayDone}
                  </span>
                ) : null}
                {later ? (
                  <>
                    <span className="nr-origin">{text.nextPlanned}</span>
                    <span className="nr-name" data-testid="next-workout-name">
                      {later.name}
                    </span>
                    {facts}
                  </>
                ) : done ? null : (
                  <span className="nr-name">{text.noWorkoutPlanned}</span>
                )}
              </span>
            </div>
            {chartSlot}
          </div>
        )}
        {route ? (
          <Filled
            attribute="data-next-ride-route"
            name={route.title}
            text={text}
            onTakenOut={() => change({ action: 'remove', part: 'route' })}
          >
            <div className="nr-row">
              <Glyph icon={ROUTE} />
              <span className="nr-text">
                <span className="nr-name" data-next-ride-name>
                  {route.title}
                </span>
                {routeGone ? (
                  <span className="nr-fact" data-gone>
                    {text.gone}
                  </span>
                ) : km ? (
                  <span className="nr-fact">{text.kilometres(km)}</span>
                ) : null}
              </span>
            </div>
            <button type="button" className="nr-button" onClick={() => change({ action: 'remove', part: 'route' })}>
              {text.removeRoute}
            </button>
          </Filled>
        ) : (
          <div className="nr-part" data-empty data-next-ride-route>
            <div className="nr-row">
              <Glyph icon={ROUTE} />
              <span className="nr-text">
                <span>{text.dropRoute}</span>
              </span>
            </div>
          </div>
        )}
      </div>
      {offered ? (
        <div className="nr-offer" data-next-ride-offer>
          <span>
            {offered.missed
              ? text.plannedMissed(dayLabel(offered.workout.date, now, text), offered.workout.name)
              : text.plannedToday(offered.workout.name)}
          </span>
          <button type="button" className="nr-button" onClick={() => change({ action: 'take-planned' })}>
            {text.takePlanned}
          </button>
        </div>
      ) : null}
      <button type="button" className="nr-start" disabled={!startable} onClick={start}>
        <span className="nr-glyph" aria-hidden="true" style={iconStyle(PLAY)} />
        {text.start}
      </button>
    </section>
  );
}

export const NextRideTile = reactComponent((ctx) => <NextRideView ctx={ctx} />);
