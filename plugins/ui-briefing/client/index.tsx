// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  cardPicture,
  activityStartRequestedEvent,
  type AthleteProfile,
  athleteProfileState,
  type Bicycle,
  type DataSource,
  type DataSourceChoice,
  dataSourceState,
  type DeviceStatus,
  deviceStatusState,
  equipmentBicycleChangedEvent,
  listedOffers,
  offlineRoutes,
  routeStreamInfo,
  mergeDeviceStatuses,
  type RideBriefing,
  type RideWorkout,
  type RouteDownloadOption,
  type RouteOffer,
  rideBriefingSetService,
  rideBriefingState,
  routeDownloadOptionsService,
  routeFetchService,
  type StreamStart,
  streamStart,
  streamStartState,
  routeOfferState,
  routeProfileCapability,
  type StateDefinition,
  trainingCalendarState,
  trainingLibraryState,
  type UiCapabilityInput,
  type Workout,
  workoutChartCapability,
  trashItemState,
  withoutBinned,
} from '@ridrs/contracts';
import { Button, buttonClass, DialogHeader, DurationStepper } from '@ridrs/ui-preview';
import { localizeNumber, type UiCapabilityHandle, type UiComponent, type UiContext } from '@ridrs/ui-sdk';
import { streamNotice, useLanguage, useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { templateLengths, type WorkoutAthlete, type WorkoutMetrics, workoutMetrics } from '@ridrs/workout';
import { type MouseEvent, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  type Answers,
  type Calendar,
  chosenAthlete,
  DIFFICULTIES,
  difficultyOf,
  type Fixed,
  type Found,
  findWorkout,
  type Library,
  offerOf,
  rememberedChoice,
  resolveForRide,
  startingAnswers,
  stillLoading,
  type World,
  type WorkoutPick,
  workoutOptions,
} from './choice.ts';
import { type Messages, messages } from './i18n/index.ts';
import { Icon } from './icons.tsx';
import { type SelectionFilter, type SelectionItem, SelectionView } from '@ridrs/ui-selection';
import { useReadiedVideos } from './ready-videos.ts';
import { BriefingStyles } from './theme.tsx';

/** The ridrs wordmark, and ridrs' own picture of a mountain road (see its folder's README). */
const LOGO = new URL('./assets/logo.svg', import.meta.url).href;
const PICTURE = new URL('./assets/pictures/header.jpg', import.meta.url).href;

/** The filter of the routes that can be ridden now. */
const ON_DEVICE = 'on-device';

/** The screen the briefing opens: pairing, a dialog of the main screen (ADR 0071). */
const SETUP = 'setup';

/** Every entry of an app state topic once it has delivered, and again when it changes; `undefined` before. */
/** A quality as the briefing names it: resolution, frame rate and HDR or SDR where known. */
function qualityName(option: RouteDownloadOption): string {
  if (option.height === undefined) return option.label;
  return [
    `${option.height}p`,
    ...(option.fps ? [`${Math.round(option.fps)} fps`] : []),
    ...(option.hdr === undefined ? [] : [option.hdr ? 'HDR' : 'SDR']),
  ].join(' · ');
}

function useWatched<T>(ctx: UiContext, topic: StateDefinition<T>): ReadonlyMap<string, T> | undefined {
  const [entries, setEntries] = useState<ReadonlyMap<string, T>>();
  useEffect(() => ctx.state.watch(topic, (view) => setEntries(view.entries)), [ctx, topic]);
  return entries;
}

/** "1 h 3 min", "45 min", "30 s". */
function durationText(seconds: number): string {
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h > 0) return m > 0 ? `${h} h ${m} min` : `${h} h`;
  if (m > 0) return total % 60 > 0 ? `${m} min ${total % 60} s` : `${m} min`;
  return `${total} s`;
}

/** A length to choose in steps of minutes: "63 min". */
const minutesText = (seconds: number) => `${Math.round(seconds / 60)} min`;

/** The rider's local date of `now`, `YYYY-MM-DD`: the UI reads the wall clock and drives nothing with it. */
function localDate(now: number): string {
  const at = new Date(now);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

/** A pick as the key of its item; the key of no pick is `undefined`. */
function pickKey(pick: WorkoutPick | undefined): string | undefined {
  if (!pick || pick.kind === 'none') return pick?.kind;
  return pick.kind === 'library' ? `library/${pick.from}/${pick.workoutId}` : `planned/${pick.from}/${pick.id}`;
}

/** The key of riding without a route; every other route's key is its offer id, which has a slash. */
const FREE_RIDE = 'free-ride';

/** What the download of the route `key` asks for, where its source offers several qualities (ADR 0105). */
type Quality = { readonly key: string } & (
  | { readonly phase: 'reading' }
  | { readonly phase: 'failed'; readonly reason: string }
  | { readonly phase: 'choosing'; readonly options: readonly RouteDownloadOption[] }
);

type ChartInput = UiCapabilityInput<typeof workoutChartCapability>;

/**
 * The workout's structure through `ui.workout-chart` (ADR 0083), variant `micro`. Its container
 * belongs to the shell while the provider draws; the fallback is a sibling, shown while there is
 * no provider.
 */
function ChartPreview({
  ctx,
  workout,
  athlete,
  fallback,
}: {
  readonly ctx: UiContext;
  readonly workout: Workout;
  readonly athlete: WorkoutAthlete;
  readonly fallback?: string;
}) {
  const place = useRef<HTMLDivElement>(null);
  const handle = useRef<UiCapabilityHandle<typeof workoutChartCapability>>(undefined);
  const [available, setAvailable] = useState(false);
  const input = useMemo<ChartInput>(() => ({ workout, athlete, variant: 'micro' }), [workout, athlete]);
  const drawn = useRef(input);
  useEffect(() => {
    const element = place.current;
    if (!element) return undefined;
    const chart = ctx.render(workoutChartCapability, element, drawn.current);
    handle.current = chart;
    const stop = chart.onAvailability(setAvailable);
    return () => {
      stop();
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
    <>
      <div ref={place} className="br-chart" data-testid="briefing-workout-chart" data-available={String(available)} />
      {available || !fallback ? null : (
        <p className="br-hint" data-testid="briefing-workout-chart-fallback">
          {fallback}
        </p>
      )}
    </>
  );
}

/** The route's profile through `ui.route-profile` (ADR 0083), variant `panel`; without a provider, nothing. */
function RoutePreview({ ctx, offer }: { readonly ctx: UiContext; readonly offer: RouteOffer }) {
  const place = useRef<HTMLDivElement>(null);
  const handle = useRef<UiCapabilityHandle<typeof routeProfileCapability>>(undefined);
  const drawn = useRef({ route: offer.id, variant: 'panel' as const });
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
    if (drawn.current.route === offer.id) return;
    drawn.current = { route: offer.id, variant: 'panel' };
    handle.current?.update(drawn.current);
  }, [offer.id]);
  return <div ref={place} className="br-profile" data-testid="briefing-route-profile" />;
}

const kilometres = (metres: number, language: 'en' | 'de') =>
  `${localizeNumber((metres / 1000).toFixed(1), language)} km`;
const metresUp = (metres: number, text: Messages) =>
  `${new Intl.NumberFormat(text.locale, { maximumFractionDigits: 0 }).format(metres)} m`;

/** The ride at a glance: duration, distance, elevation and difficulty; a dash where one is not known. */
function Summary({
  text,
  language,
  metrics,
  offer,
}: {
  readonly text: Messages;
  readonly language: 'en' | 'de';
  readonly metrics: WorkoutMetrics | undefined;
  readonly offer: RouteOffer | undefined;
}) {
  const seconds = metrics?.durationSeconds ?? offer?.duration;
  const difficulty = difficultyOf(offer, metrics);
  // Four levels on five dots: an easy ride already shows two.
  const dots = difficulty ? DIFFICULTIES.indexOf(difficulty) + 2 : 0;
  return (
    <section className="br-summary" aria-label={text.summary} data-testid="briefing-summary-section">
      <dl data-testid="briefing-summary">
        <div>
          <Icon name="clock" />
          <dt>{text.duration}</dt>
          <dd>{seconds === undefined ? '–' : durationText(seconds)}</dd>
        </div>
        <div>
          <Icon name="road" />
          <dt>{text.distance}</dt>
          <dd>{offer ? kilometres(offer.distance, language) : '–'}</dd>
        </div>
        <div>
          <Icon name="mountain" />
          <dt>{text.elevation}</dt>
          <dd>{offer ? metresUp(offer.ascent, text) : '–'}</dd>
        </div>
        <div>
          <span className="br-bars" aria-hidden="true">
            {[1, 2, 3].map((bar) => (
              <i key={bar} data-on={dots > bar} />
            ))}
          </span>
          <dt>{text.difficulty}</dt>
          <dd className="br-difficulty">
            <span className="br-dots" aria-hidden="true">
              {[1, 2, 3, 4, 5].map((dot) => (
                <i key={dot} data-on={dots >= dot} />
              ))}
            </span>
            {difficulty ? text.difficulties[difficulty] : '–'}
          </dd>
        </div>
      </dl>
    </section>
  );
}

/**
 * Opens a row's selection. It is the row's one control for it: its `::after` covers the whole row,
 * so a click anywhere in the row is a click on this button.
 */
function ChangeButton({
  focus,
  title,
  onClick,
  children,
}: {
  readonly focus: string;
  /** The whole name of what is chosen, which the row may cut off. */
  readonly title: string;
  readonly onClick: () => void;
  readonly children: string;
}) {
  return (
    <button
      type="button"
      className="br-change"
      title={title}
      data-focus={focus}
      data-highlight="delegate"
      onClick={onClick}
    >
      {children}
      <Icon name="chevron-right" />
    </button>
  );
}

/**
 * Handlers that keep the rest of a double click from the control its first click brought under the
 * pointer: Start Ride takes the place of Confirm, Back that of Cancel, and a list that of its row.
 * Only the control the first click hit gets the others; keys click with a `detail` of 0.
 */
function useWholeDoubleClicks() {
  const first = useRef<Element | null>(null);
  const controlOf = ({ target }: MouseEvent) => (target instanceof Element ? target.closest('button') : null);
  const guard = (event: MouseEvent) => {
    if (controlOf(event) === first.current) return;
    event.preventDefault();
    event.stopPropagation();
  };
  return {
    onClickCapture: (event: MouseEvent) => {
      if (event.detail > 1) guard(event);
      else first.current = controlOf(event);
    },
    onDoubleClickCapture: guard,
  };
}

function Loaded({
  ctx,
  last,
  fixed: fixedAtOpen,
  offers,
  libraries,
  calendars,
  athlete,
  devices,
  bicycle,
}: {
  readonly ctx: UiContext;
  readonly last: Parameters<typeof startingAnswers>[0];
  readonly fixed: Parameters<typeof startingAnswers>[1];
  readonly offers: readonly RouteOffer[];
  readonly libraries: ReadonlyMap<string, Library>;
  readonly calendars: ReadonlyMap<string, Calendar>;
  readonly athlete: WorkoutAthlete;
  readonly devices: ReturnType<typeof mergeDeviceStatuses>;
  readonly bicycle: Bicycle | undefined;
}) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const root = useRef<HTMLElement>(null);
  const [{ answers: first, fixed: fixedFirst }] = useState(() => startingAnswers(last, fixedAtOpen));
  const [answers, setAnswers] = useState<Answers>(first);
  const [fixed, setFixed] = useState<Fixed>(fixedFirst);
  const [editing, setEditing] = useState<'route' | 'workout'>();
  const [problem, setProblem] = useState<'no-ftp' | 'no-power-zones'>();
  const [quality, setQuality] = useState<Quality>();
  const recommendedQuality = useRef<HTMLButtonElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new choice moves the focus to its recommended quality.
  useEffect(() => recommendedQuality.current?.focus(), [quality]);

  const wholeDoubleClicks = useWholeDoubleClicks();

  const offer = offerOf(answers.world, offers);
  useReadiedVideos(ctx, offer, offers);
  // Only what was asked for this route: another one has qualities of its own.
  const asked = quality && quality.key === offer?.id ? quality : undefined;
  const qualities = asked?.phase === 'choosing' ? asked.options : undefined;
  const found: Found = useMemo(() => findWorkout(answers.workout, libraries, calendars), [answers.workout, libraries, calendars]);
  const loadingWorkout = found.state === 'missing' && stillLoading(answers.workout, libraries, calendars);
  const routeMissing = !!answers.world && !offer;
  const workoutMissing = found.state === 'missing' && !loadingWorkout;
  // What the dialog selects now, in place of its panels: what the rider changes, else what is still
  // to be answered, the route first.
  const routeOpen = answers.world === undefined || routeMissing || editing === 'route';
  const workoutOpen = answers.workout === undefined || workoutMissing || editing === 'workout';
  const selecting = editing ?? (routeOpen ? 'route' : workoutOpen ? 'workout' : undefined);
  // What is in the bin (ADR 0096) is not offered; a pick of it is still found.
  const bin = useStateEntries(ctx, trashItemState);
  const options = useMemo(
    () => workoutOptions(libraries, withoutBinned(calendars, bin), localDate(Date.now())),
    [libraries, calendars, bin],
  );
  const offline = useMemo(() => offlineRoutes(offers), [offers]);
  const sortedOffers = useMemo(() => listedOffers(offers).sort((a, b) => a.title.localeCompare(b.title)), [offers]);

  const metrics = useMemo(
    () => (found.state === 'found' ? workoutMetrics(found.ride.workout, athlete) : undefined),
    [found, athlete],
  );

  // The lengths a library template can be ridden at (ADR 0174); none for any other workout.
  const lengths = useMemo(() => {
    const pick = answers.workout;
    if (pick?.kind !== 'library') return undefined;
    const entry = libraries.get(pick.from)?.data?.workouts.find((each) => each.id === pick.workoutId);
    return templateLengths(entry?.template);
  }, [answers.workout, libraries]);
  const length = found.state === 'found' ? (found.ride.library?.durationSeconds ?? lengths?.usual) : undefined;
  const chooseLength = (durationSeconds: number) => {
    setAnswers((a) => (a.workout?.kind === 'library' ? { ...a, workout: { ...a.workout, durationSeconds } } : a));
    setProblem(undefined);
  };

  // Where the focus goes after the next render: the first open choice, the start, or back to the
  // control whose choice was just made (the one that opened it vanished).
  const focusNext = useRef<string | undefined>(routeOpen ? 'pick-route' : workoutOpen ? 'pick-workout' : 'start');
  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = undefined;
    const section = root.current;
    const element =
      target === 'start' || target.startsWith('change-')
        ? section?.querySelector<HTMLElement>(`[data-focus="${target}"]:not(:disabled)`)
        : (section?.querySelector<HTMLElement>(`[data-picker="${target.slice(5)}"] [aria-pressed="true"]`) ??
          section?.querySelector<HTMLElement>(`[data-picker="${target.slice(5)}"] button`));
    // The start can be disabled (the route is not here yet): then the control that led to it.
    (element ?? section?.querySelector<HTMLElement>('[data-focus^="change-"]'))?.focus();
  });

  const clearFixed = () => {
    ctx
      .call(rideBriefingSetService, { key: 'fixed', briefing: {} })
      .catch((error: unknown) => ctx.logger.warn('The briefing could not forget what was fixed', error));
  };
  const leave = () => {
    clearFixed();
    ctx.leave();
  };
  const back = useRef(() => {});
  back.current = () => {
    if (editing) {
      focusNext.current = `change-${editing}`;
      setEditing(undefined);
      return;
    }
    if (asked && !selecting) {
      setQuality(undefined);
      return;
    }
    leave();
  };
  useEffect(() => ctx.onBack(() => back.current()), [ctx]);

  const pickWorld = (world: World | null) => {
    setAnswers((a) => ({ ...a, world }));
    setFixed((f) => ({ ...f, world: false }));
    setEditing(undefined);
    focusNext.current = workoutOpen ? 'pick-workout' : 'start';
  };
  const pickWorkout = (workout: WorkoutPick) => {
    setAnswers((a) => ({ ...a, workout }));
    setFixed((f) => ({ ...f, workout: false }));
    setEditing(undefined);
    setProblem(undefined);
    focusNext.current = routeOpen ? 'pick-route' : 'start';
  };

  const routeItems = useMemo<readonly SelectionItem[]>(
    () => [
      { key: FREE_RIDE, name: text.freeRide, content: () => ({ facts: [text.withoutRoute] }) },
      ...sortedOffers.map((each) => {
        const level = difficultyOf(each, undefined);
        return {
          key: each.id,
          name: each.title,
          ...cardPicture(each),
          filters: [...(offline.has(each.id) ? [ON_DEVICE] : []), ...(level ? [level] : [])],
          content: () => ({
            facts: [
              kilometres(each.distance, language),
              metresUp(each.ascent, text),
              ...(each.duration === undefined ? [] : [durationText(each.duration)]),
            ],
            preview: each.sparkline ? <RoutePreview ctx={ctx} offer={each} /> : undefined,
          }),
        };
      }),
    ],
    [ctx, sortedOffers, text, language, offline],
  );
  const workoutItems = useMemo<readonly SelectionItem[]>(
    () => [
      { key: 'none', name: text.noWorkout, content: () => ({ facts: [text.withoutWorkout] }) },
      ...[...options.planned, ...options.library].map((each) => ({
        key: pickKey(each.pick) ?? '',
        name: each.name,
        filters: [each.pick.kind, ...(each.folder ? [`folder/${each.folder}`] : [])],
        content: () => {
          const entry = findWorkout(each.pick, libraries, calendars);
          if (entry.state !== 'found') return { facts: [] };
          const { workout } = entry.ride;
          const { durationSeconds, trainingLoad } = workoutMetrics(workout, athlete);
          return {
            facts: [
              durationText(durationSeconds),
              ...(trainingLoad === undefined ? [] : [`${text.trainingLoad} ${Math.round(trainingLoad)}`]),
              ...(each.date ? [`${text.planned} ${each.date}`] : []),
              ...(each.folder ? [each.folder] : []),
            ],
            preview: <ChartPreview ctx={ctx} workout={workout} athlete={athlete} />,
          };
        },
      })),
    ],
    [ctx, options, libraries, calendars, athlete, text],
  );
  /** Only the filters that some, but not all, of the items belong to: the others change nothing. */
  const useful = (items: readonly SelectionItem[], filters: readonly SelectionFilter[]) => {
    const filtered = items.filter((item) => item.filters);
    return filters.filter(({ id }) => {
      const count = filtered.filter((item) => item.filters?.includes(id)).length;
      return count > 0 && count < filtered.length;
    });
  };
  const routeFilters = useful(routeItems, [
    { id: ON_DEVICE, label: text.onDevice },
    ...DIFFICULTIES.map((id) => ({ id, label: text.difficulties[id] })),
  ]);
  const workoutFilters = useful(workoutItems, [
    { id: 'planned', label: text.planned },
    { id: 'library', label: text.library },
    ...[...new Set(options.library.flatMap(({ folder }) => folder ?? []))]
      .sort((a, b) => a.localeCompare(b))
      .map((folder) => ({ id: `folder/${folder}`, label: folder })),
  ]);
  const routeCredits = useMemo(
    () => [
      ...new Set(
        offers.flatMap(({ credits }) => (credits ? [text.credits(credits.author, credits.source, credits.license)] : [])),
      ),
      ...(offers.some((each) => cardPicture(each).generated) ? [text.aiExplained] : []),
    ],
    [offers, text],
  );
  const confirmRoute = (key: string) => {
    if (key === FREE_RIDE) return pickWorld(null);
    const picked = offers.find(({ id }) => id === key);
    if (picked) pickWorld(picked.world);
  };
  const confirmWorkout = (key: string) => {
    if (key === 'none') return pickWorkout({ kind: 'none' });
    const picked = [...options.planned, ...options.library].find(({ pick }) => pickKey(pick) === key);
    if (picked) pickWorkout(picked.pick);
  };

  const removeWorkout = () => {
    pickWorkout({ kind: 'none' });
    // The button that had the focus is gone: go on in its row.
    focusNext.current = 'change-workout';
  };

  const start = () => {
    let ride: RideWorkout | undefined;
    if (found.state === 'found') {
      const resolved = resolveForRide(found.ride, athlete);
      if (!resolved.ok) {
        setProblem(resolved.refusal);
        return;
      }
      ride = resolved.ride;
    }
    ctx
      .call(rideBriefingSetService, { key: 'last', briefing: rememberedChoice(answers.world, found, bicycle?.name) })
      .catch((error: unknown) => ctx.logger.warn('The briefing could not remember the choice', error));
    clearFixed();
    ctx.events.publish(activityStartRequestedEvent, {
      ...(answers.world ? { world: answers.world } : {}),
      ...(ride ? { workout: ride } : {}),
    });
  };

  const trainer = devices.find((device) => device.kind === 'trainer');
  const heartRate = devices.find((device) => device.kind === 'heart-rate');
  const downloadable = offer && (offer.availability.state === 'fetchable' || offer.availability.state === 'failed');
  const recommended = qualities?.find((option) => option.recommended) ?? qualities?.[0];
  const fetchRoute = (key: string, option?: string) =>
    ctx
      .call(routeFetchService, { key, ...(option ? { option } : {}) })
      .catch((error: unknown) => ctx.logger.warn('The route could not be downloaded', error));
  /**
   * Downloads the route: in its one quality at once, or asks which where its source offers several;
   * while the qualities are read it says so, and why when they could not be, with Try again.
   */
  const download = (key: string) => {
    setQuality({ key, phase: 'reading' });
    // An answer that comes after Back, or after another route was asked for, changes nothing.
    const answer = (next?: Quality) =>
      setQuality((now) => (now?.key === key && now.phase === 'reading' ? next : now));
    ctx
      .call(routeDownloadOptionsService, { key })
      .then(({ options }) => {
        if (options.length > 1) {
          answer({ key, phase: 'choosing', options });
          return undefined;
        }
        answer();
        return fetchRoute(key, options[0]?.id);
      })
      .catch((error: unknown) =>
        answer({ key, phase: 'failed', reason: error instanceof Error ? error.message : String(error) }),
      );
  };
  const routeReady = !offer || offer.availability.state === 'ready';
  // A route ridden by its GPX: how many of its videos are on the device (ADR 0155). A stretch
  // whose video is missing is ridden on the road in 3D.
  const videoKeys = offer?.videos?.offers ?? [];
  const videoAvailabilities = videoKeys.map((key) => offers.find(({ id }) => id === key)?.availability);
  const videoStates = videoAvailabilities.map((availability) => availability?.state);
  // Streamed videos (ADR 0178), or a streamed video chosen as the route: they need the internet.
  const streamed =
    (offer?.availability.state === 'ready' && offer.availability.streamed === true) ||
    videoAvailabilities.some((availability) => availability?.state === 'ready' && availability.streamed === true);
  const { height, cached, health, saving, saveFailed, unavailable } = routeStreamInfo(offer, offers);
  const videoCount =
    videoKeys.length > 0
      ? {
          loaded: videoStates.filter((state) => state === 'ready').length,
          total: videoKeys.length,
          // Some are missing, can be downloaded and none of them is loading (ADR 0159).
          loadable:
            videoStates.some((state) => state === 'fetchable' || state === 'failed') && !videoStates.includes('fetching'),
        }
      : undefined;
  /** Downloads the route's missing videos (ADR 0159); the focus goes on in the route's row. */
  const loadVideos = () => {
    if (!offer) return;
    focusNext.current = 'change-route';
    ctx.call(routeFetchService, { key: offer.id }).catch((error: unknown) =>
      ctx.logger.warn(`The videos of "${offer.id}" cannot be loaded`, error),
    );
  };

  // Start streams what is missing where it can (ADR 0178): a route not on the device, or the videos
  // a download left missing, and starts the ride once they are there. Download stays, to ride offline.
  const streams =
    offer?.streamable === true && (downloadable === true || (routeReady && videoCount?.loadable === true));
  const [streaming, setStreaming] = useState<StreamStart>();
  const streamState = streaming && offer ? streamStartState(offer.id, streaming, offers) : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the stream's state decides.
  useEffect(() => {
    if (streamState === 'ready') start();
    if (streamState !== undefined && streamState !== 'waiting') setStreaming(undefined);
  }, [streamState]);
  // Another route ends the wait for the one before.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the chosen route decides.
  useEffect(() => setStreaming(undefined), [offer?.id]);
  const startOrStream = () => {
    if (!streams || !offer) {
      start();
      return;
    }
    setStreaming(streamStart(offer, offers));
    ctx.call(routeFetchService, { key: offer.id, stream: true }).catch((error: unknown) => {
      setStreaming(undefined);
      ctx.logger.warn(`"${offer.id}" cannot be streamed`, error);
    });
  };

  const pair = (link: typeof trainer, label: string, pairLabel: string, kind: string) => {
    const connected = link?.state === 'connected';
    return (
      <div className="br-row" data-testid={`briefing-${kind}`} data-connected={String(connected)}>
        <span className="br-status" data-ok={String(connected)}>
          <strong>{label}</strong>
          <span>{connected ? text.connected(link?.deviceName ?? '') : text.notConnected}</span>
        </span>
        {connected || !ctx.hasScreen(SETUP) ? null : (
          <button type="button" className={buttonClass('secondary', 'sm')} aria-label={pairLabel} onClick={() => ctx.navigate(SETUP)}>
            {text.pair}
          </button>
        )}
      </div>
    );
  };

  const workoutName =
    found.state === 'found' ? found.ride.workout.name : loadingWorkout ? text.loading : text.noWorkout;
  const routeName = answers.world ? (offer?.title ?? '') : text.freeRide;

  return (
    <main className="br-stage pv-dialog-backdrop" data-testid="briefing" ref={root}>
      <BriefingStyles />
      <div className="br-dialog pv-dialog-frame" role="dialog" aria-modal="true" aria-label={text.title} {...wholeDoubleClicks}>
      <div className="br-header">
        <div className="br-picture" aria-hidden="true">
          <img src={PICTURE} alt="" decoding="async" />
        </div>
        <DialogHeader title={text.title} intro={text.subtitle}>
          <img className="br-logo" src={LOGO} alt="" aria-hidden="true" />
        </DialogHeader>
        <button type="button" className="pv-dialog-close" aria-label={text.close} onClick={leave} />
      </div>
      {selecting ? (
        // A selection of its own for each kind: a draft never outlives the one it was made in.
        <SelectionView
          key={selecting}
          kind={selecting}
          text={text}
          // Back leaves the briefing while there is an answer to give; a change is only cancelled.
          cancelLabel={editing ? text.cancel : text.back}
          onCancel={() => back.current()}
          {...(selecting === 'route'
            ? {
                hint: routeMissing ? text.routeMissing : undefined,
                items: routeItems,
                filters: routeFilters,
                defaultFilter: ON_DEVICE,
                committed: answers.world === null ? FREE_RIDE : offer?.id,
                credits: routeCredits,
                onConfirm: confirmRoute,
              }
            : {
                hint: workoutMissing ? text.workoutMissing : undefined,
                items: workoutItems,
                filters: workoutFilters,
                committed: pickKey(answers.workout),
                credits: [],
                onConfirm: confirmWorkout,
              })}
        />
      ) : (
      <>
      <div className="br-body">

      <section className="br-section" aria-label={text.route} data-testid="briefing-route">
        <Icon name="route" />
        <h2 data-label>{text.route}</h2>
            <p className="br-value" data-testid="briefing-route-chosen" data-fixed={String(fixed.world)}>
              {routeName}
            </p>
            {offer ? (
              <p className="br-meta">
                <span><Icon name="road" />{kilometres(offer.distance, language)}</span>
                <span><Icon name="ascent" />{metresUp(offer.ascent, text)}</span>
                {videoCount ? <span>{text.videosLoaded(videoCount.loaded, videoCount.total)}</span> : null}
                {offer.streamable && offline.has(offer.id) ? <span role="status">{text.offlineReady}</span> : null}
                {routeReady && unavailable ? <span role="status">{text.streamFailed}</span> : null}
                {streamed ? <span data-streamed>{cached ? text.cached : text.needsInternet}{height ? ' · ' + height + 'p' : ''}</span> : null}
                {saving !== undefined ? <span role="status">{Math.floor(saving * 100)} %</span> : null}
                {saveFailed ? <span role="alert">{saveFailed}</span> : null}
                {health ? <span role="status">{streamNotice(health, language)}</span> : null}
                {offer.stream && !routeReady ? <span role="status">{offer.availability.state === 'failed' ? [text.streamFailed, offer.availability.reason].join(' · ') : text.connecting}</span> : null}
              </p>
            ) : null}
            <div className="br-preview">{offer ? <RoutePreview ctx={ctx} offer={offer} /> : null}</div>
            <ChangeButton
              focus="change-route"
              title={routeName}
              onClick={() => {
                setEditing('route');
                focusNext.current = 'pick-route';
              }}
            >
              {text.changeRoute}
            </ChangeButton>
            {/* Beside the row's button, not in it, as Remove workout is. */}
            {(routeReady && (streamed || videoCount?.loadable)) || (offer?.streamable && downloadable && offer.kind === 'video') ? (
              <button
                type="button"
                className="br-load"
                disabled={saving !== undefined}
                data-highlight="delegate"
                aria-label={streamed || !routeReady ? text.offline : text.loadVideos}
                title={streamed || !routeReady ? text.offline : text.loadVideos}
                onClick={() => loadVideos()}
              >
                <Icon name="download" />
              </button>
            ) : null}
      </section>

      <section className="br-section" aria-label={text.workout} data-testid="briefing-workout">
        <Icon name="workout" />
        <h2 data-label>{text.workout}</h2>
            <p className="br-value" data-testid="briefing-workout-chosen" data-fixed={String(fixed.workout)}>
              {workoutName}
            </p>
            <div className="br-preview">
              {found.state === 'found' ? (
                <ChartPreview
                  ctx={ctx}
                  workout={found.ride.workout}
                  athlete={athlete}
                  fallback={durationText(metrics?.durationSeconds ?? 0)}
                />
              ) : (
                <span className="br-empty" aria-hidden="true">
                  <i /><i /><i /><i />
                </span>
              )}
            </div>
            {lengths && lengths.choices.length > 1 && length !== undefined ? (
              <div className="br-length" data-testid="briefing-duration">
                <DurationStepper
                  label={text.length}
                  shorter={text.shorter}
                  longer={text.longer}
                  choices={lengths.choices}
                  value={length}
                  format={minutesText}
                  onChange={chooseLength}
                />
              </div>
            ) : null}
            <ChangeButton
              focus="change-workout"
              title={workoutName}
              onClick={() => {
                setEditing('workout');
                focusNext.current = 'pick-workout';
              }}
            >
              {text.changeWorkout}
            </ChangeButton>
            {/* Beside the row's button, not in it: its click never reaches that one. */}
            {found.state === 'none' ? null : (
              <button
                type="button"
                className="br-remove"
                data-highlight="delegate"
                aria-label={text.removeWorkout}
                title={text.removeWorkout}
                onClick={removeWorkout}
              >
                <Icon name="trash" />
              </button>
            )}
      </section>

      <Summary text={text} language={language} metrics={metrics} offer={offer} />
      {problem ? (
        <p className="br-problem" role="alert" data-testid="briefing-problem">
          {text.refusal[problem]}
        </p>
      ) : null}
      </div>
      <footer className="br-footer pv-dialog-foot">
      <Button size="lg" onClick={leave}>
        <Icon name="chevron-left" />
        {text.back}
      </Button>
      <section className="br-ready" aria-label={text.ready} data-testid="briefing-ready">
        {pair(trainer, text.trainer, text.pairTrainer, 'trainer')}
        {pair(heartRate, text.heartRate, text.pairHeartRate, 'heart-rate')}
        {offer ? (
          <div className="br-row" data-testid="briefing-route-ready" data-ready={String(routeReady)}>
            <span className="br-status" data-ok={String(routeReady)}>
              <strong>{text.route}</strong>
              <span>{routeReady ? text.routeReady : text.routeNotReady}</span>
            </span>
            {downloadable && asked?.phase === 'reading' ? (
              <span role="status">{text.readingQualities}</span>
            ) : downloadable && asked?.phase === 'failed' ? (
              <span className="br-choices">
                <span role="alert">{text.qualitiesFailed(asked.reason)}</span>
                <button ref={recommendedQuality} type="button" className={buttonClass('secondary', 'sm')} onClick={() => download(offer.id)}>
                  {text.tryAgain}
                </button>
              </span>
            ) : downloadable && qualities ? (
              <div className="br-choices" role="group" aria-label={text.chooseQuality}>
                {qualities.map((option) => (
                  <button
                    key={option.id}
                    ref={option === recommended ? recommendedQuality : undefined}
                    type="button"
                    className={buttonClass('secondary', 'sm')}
                    title={option.label}
                    onClick={() => {
                      setQuality(undefined);
                      fetchRoute(offer.id, option.id);
                    }}
                  >
                    {qualityName(option)}
                  </button>
                ))}
              </div>
            ) : downloadable ? (
              <span className="br-choices">
                <button type="button" className={buttonClass('secondary', 'sm')} aria-label={text.downloadRoute} onClick={() => download(offer.id)}>
                  {text.download}
                </button>
              </span>
            ) : null}
          </div>
        ) : null}
      </section>

      <div className="pv-dialog-foot-end">
        <Button
          variant="primary"
          size="lg"
          data-focus="start"
          data-testid="briefing-start"
          disabled={!(routeReady || streams || streaming) || loadingWorkout}
          aria-busy={streaming ? true : undefined}
          onClick={startOrStream}
        >
          <Icon name="play" />
          {text.start}
        </Button>
      </div>
      </footer>
      </>
      )}
      </div>
    </main>
  );
}

function BriefingView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const briefing = useWatched<RideBriefing>(ctx, rideBriefingState);
  const offers = useWatched<RouteOffer>(ctx, routeOfferState);
  const libraries = useWatched<Library>(ctx, trainingLibraryState);
  const calendars = useWatched<Calendar>(ctx, trainingCalendarState);
  const profiles = useWatched<DataSource<AthleteProfile>>(ctx, athleteProfileState);
  const choices = useWatched<DataSourceChoice>(ctx, dataSourceState);
  const devices = useWatched<DeviceStatus>(ctx, deviceStatusState);
  const [bicycle, setBicycle] = useState<Bicycle>();
  useEffect(() => ctx.events.subscribe(equipmentBicycleChangedEvent, ({ payload }) => setBicycle(payload)), [ctx]);
  const athlete = useMemo(
    () => (profiles && choices ? chosenAthlete(profiles, choices) : {}),
    [profiles, choices],
  );
  const merged = useMemo(() => mergeDeviceStatuses(devices?.values() ?? []), [devices]);
  const offerList = useMemo(() => [...(offers?.values() ?? [])], [offers]);

  // The briefing starts from what it knows when it opens; later changes of the state do not move
  // the rider's choices under them.
  if (!briefing || !offers || !libraries || !calendars || !profiles || !choices || !devices) {
    return (
      <main className="br-stage pv-dialog-backdrop" data-testid="briefing-loading">
        <BriefingStyles />
        <p className="br-hint">{text.loading}</p>
      </main>
    );
  }
  return (
    <Loaded
      ctx={ctx}
      last={briefing.get('last')}
      fixed={briefing.get('fixed')}
      offers={offerList}
      libraries={libraries}
      calendars={calendars}
      athlete={athlete}
      devices={merged}
      bicycle={bicycle}
    />
  );
}

export const Briefing: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<BriefingView ctx={ctx} />);
  return () => root.unmount();
};
