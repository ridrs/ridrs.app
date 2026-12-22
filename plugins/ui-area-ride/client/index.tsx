// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  activityStartRequestedEvent,
  DEFAULT_PROVIDER,
  DRAG_ROUTE,
  type RouteDownloadOption,
  type RouteImport,
  type RouteOffer,
  routeCancelService,
  routeFetchService,
  routeImportService,
  routeImportState,
  routeOfferState,
  routeProfileCapability,
  routeRemoveService,
  setDragged,
  trainingHistoryRoutesService,
  trainingHistoryState,
  type VideoRefinement,
  videoRefinementState,
  videoRefineService,
} from '@ridrs/contracts';
import { cardPicture } from '@ridrs/presentation';
import {
  offlineRoutes,
  routeEstimator,
  routeStreamInfo,
  type StreamStart,
  streamStart,
  streamStartState,
} from '@ridrs/ride';
import {
  AreaPage,
  Badge,
  Card,
  type CardFact,
  DetailPage,
  iconStyle,
  MenuEntry,
  PREVIEW_CSS,
  reactComponent,
  Toggle,
  useBack,
  useBriefing,
  userDocument,
} from '@ridrs/ui-preview';
import type { UiCapabilityHandle, UiContext } from '@ridrs/ui-sdk';
import { useAthleteProfile, useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import {
  type AreaFilters,
  AreaSearch,
  areaMessages,
  type DownloadChoice as Choice,
  type Course,
  courses,
  findTraining,
  type RouteDownload,
  routeDownload,
  useAreaSearch,
} from '@ridrs/ui-selection';
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { z } from 'zod';
import { type Messages, messages } from './i18n/index.ts';
import {
  climbCategory,
  describeClimb,
  describeRoute,
  FILTERS,
  type Filter,
  filterRoutes,
  formatAscent,
  formatDistance,
  formatDuration,
  formatSize,
  isDownloaded,
  kindName,
  orderOffers,
  type RouteVideos,
  routeVideos,
} from './routes.ts';

/** From Lucide (ISC, see the folder's LICENSE), painted as masks in the text colour. */
const BIKE = new URL('./assets/icons/bike.svg', import.meta.url).href;
const STAR = new URL('./assets/icons/star.svg', import.meta.url).href;
const STAR_FILLED = new URL('./assets/icons/star-filled.svg', import.meta.url).href;
const DISTANCE = new URL('./assets/icons/route.svg', import.meta.url).href;
const ASCENT = new URL('./assets/icons/trending-up.svg', import.meta.url).href;
const MOUNTAIN = new URL('./assets/icons/mountain.svg', import.meta.url).href;
const VIDEO = new URL('./assets/icons/video.svg', import.meta.url).href;
const DOWNLOAD = new URL('./assets/icons/download.svg', import.meta.url).href;
const CANCEL = new URL('./assets/icons/x.svg', import.meta.url).href;
const ON_DEVICE = new URL('./assets/icons/check.svg', import.meta.url).href;
const DURATION = new URL('./assets/icons/clock.svg', import.meta.url).href;
const IMPORT = new URL('./assets/icons/upload.svg', import.meta.url).href;

/** The icon of what a route is: a video, a GPX route (its line) or a world's route (a mountain). */
const kindIcon = (offer: RouteOffer) =>
  offer.kind === 'video' ? VIDEO : offer.kind === 'route' ? DISTANCE : MOUNTAIN;

/**
 * What the rider changed in this area, kept at once (ADR 0059). Not strict: documents kept before
 * ADR 0118 still hold `showOnToday`, and those kept before ADR 0125 `lastRoute`, which are dropped
 * on reading.
 */
const useRide = userDocument(
  {
    name: 'preview',
    version: 1,
    schema: z.object({
      favourites: z.array(z.string()),
      filters: z.array(z.enum(FILTERS)),
    }),
  },
  { favourites: [], filters: [] },
);

/** Every route the plugins offer: the app state `route.offer` (ADR 0068), in the page's order. */
function useOffers(ctx: UiContext): readonly RouteOffer[] {
  const [offers, setOffers] = useState<readonly RouteOffer[]>([]);
  useEffect(
    () =>
      ctx.state.watch(routeOfferState, ({ entries }) => setOffers(orderOffers(entries.values()))),
    [ctx],
  );
  return offers;
}

/** The providers that import routes of their own (`route.import`), by their key. */
function useImporters(ctx: UiContext): ReadonlyMap<string, RouteImport> {
  const [importers, setImporters] = useState<ReadonlyMap<string, RouteImport>>(new Map());
  useEffect(
    () => ctx.state.watch(routeImportState, ({ entries }) => setImporters(new Map(entries))),
    [ctx],
  );
  return importers;
}

/** What a refused call says to the rider: the reason of the plugin that refused. */
const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * The route's elevation profile through `ui.route-profile` (ADR 0083): the provider reads the
 * elevations itself. Its container is the one element of the place, so the card's backdrop sizes
 * it; the shell owns it while the provider draws. Without the provider nothing is drawn.
 */
function RouteProfileSlot({
  ctx,
  offer,
  variant,
}: {
  readonly ctx: UiContext;
  readonly offer: RouteOffer;
  readonly variant: 'card' | 'full';
}) {
  const place = useRef<HTMLDivElement>(null);
  const handle = useRef<UiCapabilityHandle<typeof routeProfileCapability>>(undefined);
  const drawn = useRef({ route: offer.id, variant });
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
    if (drawn.current.route === offer.id && drawn.current.variant === variant) return;
    drawn.current = { route: offer.id, variant };
    handle.current?.update(drawn.current);
  }, [offer.id, variant]);
  return <div ref={place} style={{ width: '100%', height: '100%' }} />;
}

/** Over the route's picture: what it is, in small capitals. */
const KICKER = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 8,
  color: 'var(--ridrs-text)',
  font: '700 12px/1.2 var(--ridrs-font-text)',
  letterSpacing: '.08em',
  textTransform: 'uppercase',
} as const;
/** The route's numbers in a row of large figures, its actions beside them. */
const SUMMARY = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '16px 32px',
} as const;
const STATS = { display: 'flex', flexWrap: 'wrap', gap: '12px 32px', margin: 0 } as const;
const STAT = { display: 'grid', gap: 2 } as const;
const STAT_LABEL = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  color: 'var(--ridrs-text-muted)',
  fontSize: 12,
  fontWeight: 500,
  letterSpacing: '.06em',
  textTransform: 'uppercase',
} as const;
const STAT_VALUE = { margin: 0, font: '800 24px/1.2 var(--ridrs-font-text)' } as const;
const CLIMBS = { listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 10 } as const;
const CLIMB = { display: 'flex', alignItems: 'center', gap: 12 } as const;
/** A climb's category in a red disc. */
const CATEGORY_BADGE = {
  display: 'inline-grid',
  placeItems: 'center',
  width: 30,
  height: 30,
  borderRadius: '50%',
  background: 'var(--ridrs-danger)',
  color: 'var(--ridrs-accent-text)',
  fontSize: 12,
  fontWeight: 500,
  flex: 'none',
} as const;

function FavouriteToggle({
  ctx,
  offer,
  label,
}: {
  readonly ctx: UiContext;
  readonly offer: RouteOffer;
  readonly label?: string;
}) {
  const text = useMessages(ctx, messages);
  const [state, change] = useRide(ctx);
  const favourite = state.favourites.includes(offer.id);
  return (
    <Toggle
      className={label ? 'pv-chip pv-favourite' : 'pv-icon pv-favourite'}
      label={label ?? text.favouriteOf(offer.title)}
      on={favourite}
      onChange={(on) =>
        change((s) => ({
          ...s,
          favourites: on
            ? [...s.favourites, offer.id]
            : s.favourites.filter((id) => id !== offer.id),
        }))
      }
    >
      {/* A favourite's star is filled; the toggle's look stays the same, so it never looks focused. */}
      <span
        className="pv-glyph"
        aria-hidden="true"
        style={iconStyle(favourite ? STAR_FILLED : STAR)}
      />
      {label}
    </Toggle>
  );
}

/** How far a download is, for a route that is not ready: e.g. `Downloading: 45 %`. */
function downloadState(offer: RouteOffer, text: Messages): string | undefined {
  const { availability } = offer;
  switch (availability.state) {
    case 'fetchable':
      return text.notHere(formatSize(availability.size, text));
    case 'fetching':
      if (offer.stream) return text.connecting;
      return text.downloading(Math.floor((availability.received / availability.size) * 100));
    case 'failed':
      return offer.stream
        ? [text.streamFailed, availability.reason].join(' · ')
        : text.failedBecause(availability.reason);
    case 'importing':
      if (offer.stream) return text.connecting;
      return availability.progress === undefined
        ? text.importingRoute
        : text.importingPercent(Math.floor(availability.progress * 100));
    case 'ready':
      return undefined;
  }
}

/**
 * How far a downloaded route's in-between frames are (ADR 0110): none while there is nothing to
 * say, such as on a device that cannot compute them or a route that needs none.
 */
function refinementState(
  refinement: VideoRefinement | undefined,
  text: Messages,
): string | undefined {
  switch (refinement?.status) {
    case 'waiting':
      return text.refinementWaiting;
    case 'refining':
      return text.refinementRefining(Math.floor(refinement.progress * 100));
    case 'done':
      return refinement.stretches > 0 ? text.refinementDone : undefined;
    case 'skipped':
      return refinement.reason === CANCELLED ? text.refinementCancelled : undefined;
    case 'failed':
      return text.refinementFailed(refinement.reason);
    default:
      return undefined;
  }
}

/** The reason `video-refine` gives for a refinement the rider cancelled. */
const CANCELLED = 'The refinement was cancelled';

/** The refinement of the route `id`, as `video-refine` says it (app state `video.refinement`). */
function useRefinement(ctx: UiContext, id: string): VideoRefinement | undefined {
  const [refinement, setRefinement] = useState<VideoRefinement>();
  useEffect(
    () => ctx.state.watch(videoRefinementState, ({ entries }) => setRefinement(entries.get(id))),
    [ctx, id],
  );
  return refinement;
}

/**
 * What a card says under the title: the route's length and climb, each by its icon. A route being
 * imported from a chosen package knows neither until its track is read.
 */
const facts = (offer: RouteOffer, text: Messages): CardFact[] =>
  offer.availability.state === 'importing' && offer.distance === 0
    ? []
    : [
        { icon: DISTANCE, text: formatDistance(offer, text) },
        { icon: ASCENT, text: formatAscent(offer, text) },
        ...(offer.videos
          ? [
              {
                icon: VIDEO,
                text: text.videosAlong(offer.videos.count, Math.round(offer.videos.share * 100)),
              },
            ]
          : []),
      ];

/**
 * A corner badge for a route that needs a download: the download's or the import's progress, a
 * failure, or an icon once it is on this device. A route still to download shows only its Download
 * button.
 */
function DownloadBadge({ offer, text }: { readonly offer: RouteOffer; readonly text: Messages }) {
  const { availability } = offer;
  if (offer.stream && availability.state !== 'ready') {
    return availability.state === 'failed' ? (
      <Badge tone="warn">{text.streamFailed}</Badge>
    ) : (
      <Badge tone="busy">{text.connecting}</Badge>
    );
  }
  switch (availability.state) {
    case 'fetchable':
      return null;
    case 'fetching':
      return (
        <Badge tone="busy">{Math.floor((availability.received / availability.size) * 100)} %</Badge>
      );
    case 'failed':
      return <Badge tone="warn">{text.failed}</Badge>;
    case 'importing':
      // How far it is, as a download says it, once the import started copying.
      return (
        <Badge tone="busy" label={text.importing}>
          {availability.progress === undefined
            ? text.importing
            : `${Math.floor(availability.progress * 100)} %`}
        </Badge>
      );
    case 'ready':
      return isDownloaded(offer) ? (
        <Badge tone="done" label={text.onDevice}>
          <span className="pv-glyph" aria-hidden="true" style={iconStyle(ON_DEVICE)} />
        </Badge>
      ) : null;
  }
}

/** Downloads a route, asking for the quality where its source offers several (ADR 0105). */
type Download = (offer: RouteOffer) => Promise<void>;

/** How long Download waits for the qualities before its dialog says it is reading them, in ms. */
const READING_SHOWN_AFTER = 150;

/** A quality as the dialog names it: resolution, frame rate and HDR or SDR where known. */
function qualityName(option: RouteDownloadOption, text: Messages): string {
  if (option.height === undefined) return option.label;
  return [
    `${option.height}p`,
    ...(option.fps ? [text.fps(Math.round(option.fps))] : []),
    ...(option.hdr === undefined ? [] : [option.hdr ? 'HDR' : 'SDR']),
  ].join(' · ');
}

const DIALOG_BACKDROP: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 50,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'rgb(5 9 16 / .7)',
};
const DIALOG: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
  minWidth: 320,
  maxWidth: 'min(560px, 90vw)',
  padding: 24,
  borderRadius: 'var(--ridrs-radius-lg)',
  background: 'var(--ridrs-surface)',
  boxShadow: 'var(--ridrs-edge)',
};

/**
 * The quality dialog of a download (ADR 0105): it says that the qualities are being read, why they
 * could not be (Try again reads them again), or lists them, the recommended one first in the focus
 * and named with its resolution, frame rate and HDR. Cancel and Back leave it without a download.
 */
function QualityDialog({
  ctx,
  choice,
  onChoose,
  onRetry,
  onCancel,
}: {
  readonly ctx: UiContext;
  readonly choice: Choice;
  readonly onChoose: (option: string) => Promise<unknown>;
  readonly onRetry: () => void;
  readonly onCancel: () => void;
}) {
  const text = useMessages(ctx, messages);
  const first = useRef<HTMLButtonElement>(null);
  const [refusal, setRefusal] = useState<string>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: each phase puts the focus on its first action.
  useEffect(() => first.current?.focus(), [choice]);
  const options = choice.phase === 'choosing' ? choice.options : [];
  const recommended = options.find((option) => option.recommended) ?? options[0];
  return (
    <div style={DIALOG_BACKDROP}>
      <div role="dialog" aria-modal="true" aria-label={text.chooseQuality} style={DIALOG}>
        <h3 style={{ margin: 0 }}>{text.chooseQuality}</h3>
        {choice.phase === 'reading' ? (
          <p role="status" className="pv-muted">
            {text.readingQualities}
          </p>
        ) : null}
        {choice.phase === 'failed' ? (
          <p role="alert">{text.qualitiesFailed(choice.reason)}</p>
        ) : null}
        {choice.phase === 'choosing' ? (
          <div
            className="pv-row"
            role="group"
            aria-label={text.qualities}
            aria-describedby="ride-quality-note"
            style={{ flexDirection: 'column', alignItems: 'stretch' }}
          >
            {options.map((option) => (
              <button
                key={option.id}
                ref={option === recommended ? first : undefined}
                type="button"
                className={option === recommended ? 'pv-button pv-primary' : 'pv-button'}
                title={option.label}
                onClick={() => {
                  setRefusal(undefined);
                  onChoose(option.id).catch((error: unknown) => setRefusal(reasonOf(error)));
                }}
              >
                {qualityName(option, text)}
                {option.size ? (
                  <span className="pv-muted"> · {formatSize(option.size, text)}</span>
                ) : null}
              </button>
            ))}
          </div>
        ) : null}
        {recommended ? (
          <p id="ride-quality-note" className="pv-muted">
            {text.recommendedQuality(qualityName(recommended, text))}
          </p>
        ) : null}
        {refusal ? <p role="alert">{refusal}</p> : null}
        <div className="pv-row">
          {choice.phase === 'failed' ? (
            <button ref={first} type="button" className="pv-button pv-primary" onClick={onRetry}>
              {text.tryAgain}
            </button>
          ) : null}
          <button
            ref={choice.phase === 'reading' ? first : undefined}
            type="button"
            className="pv-button"
            onClick={onCancel}
          >
            {text.cancel}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Download or Cancel on a card, beside its badge: a route that is not ready downloads from the list
 * as from its details. A refused call says why in the badge's place until the offer changes.
 */
function DownloadTool({
  ctx,
  offer,
  onDownload,
}: {
  readonly ctx: UiContext;
  readonly offer: RouteOffer;
  readonly onDownload: Download;
}) {
  const text = useMessages(ctx, messages);
  const { availability } = offer;
  const [refusal, setRefusal] = useState<string>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new state replaces the refusal.
  useEffect(() => setRefusal(undefined), [availability.state]);
  const call = (run: () => Promise<unknown>) => {
    setRefusal(undefined);
    run().catch((error: unknown) => setRefusal(reasonOf(error)));
  };
  // A route on this device, or one being imported, has nothing to download.
  if (availability.state === 'ready' || availability.state === 'importing')
    return <DownloadBadge offer={offer} text={text} />;
  const fetching = availability.state === 'fetching';
  return (
    <>
      {refusal ? <Badge tone="warn">{refusal}</Badge> : <DownloadBadge offer={offer} text={text} />}
      <button
        type="button"
        className="pv-icon"
        aria-label={fetching ? text.cancelDownloadOf(offer.title) : text.downloadOf(offer.title)}
        onClick={() =>
          call(() =>
            fetching ? ctx.call(routeCancelService, { key: offer.id }) : onDownload(offer),
          )
        }
      >
        <span
          className="pv-glyph"
          aria-hidden="true"
          style={iconStyle(fetching ? CANCEL : DOWNLOAD)}
        />
      </button>
    </>
  );
}

/** A route in a list: its picture fills the card, the profile rises behind its title. */
function RouteCard({
  match,
  offline,
  ctx,
  offer,
  onOpen,
  onDownload,
}: {
  readonly ctx: UiContext;
  readonly offer: RouteOffer;
  readonly match: Course | undefined;
  readonly offline: boolean;
  readonly onOpen: () => void;
  readonly onDownload: Download;
}) {
  const text = useMessages(ctx, messages);
  const kind = kindName(offer, text);
  const search = useMessages(ctx, areaMessages);
  const country = offer.tags.country;
  const availability = offline ? search.offline : search.online;
  const details = match
    ? [
        ...facts(offer, text).slice(0, 2),
        country && (search.countries[country] ?? country),
        match.seconds ? `≈ ${Math.ceil(match.seconds / 60)} min` : undefined,
        match.estimate.watts ? `${match.estimate.watts} W` : undefined,
        match.video
          ? { icon: VIDEO, text: `${match.video} % ${search.video} · ${availability}` }
          : availability,
      ]
    : facts(offer, text);
  // A card loads the small picture: it decodes quicker than the full one of the details.
  const { image, generated } = cardPicture(offer);
  return (
    <Card
      label={offer.title}
      classifier={generated ? `${kind} · ${text.aiPictureShort}` : kind}
      icon={kindIcon(offer)}
      title={offer.title}
      details={details}
      image={image}
      backdrop={<RouteProfileSlot ctx={ctx} offer={offer} variant="card" />}
      tools={
        <>
          {offer.availability.state === 'ready' && !offline ? (
            <Badge tone="busy">
              {offer.stream?.saving === undefined
                ? text.online
                : text.downloading(Math.floor(offer.stream.saving * 100))}
            </Badge>
          ) : (
            <DownloadTool ctx={ctx} offer={offer} onDownload={onDownload} />
          )}
          <FavouriteToggle ctx={ctx} offer={offer} />
        </>
      }
      onOpen={onOpen}
      // The route can be the next ride's (ADR 0096): dragged onto it in the menu.
      onDragStart={(event) => {
        event.dataTransfer?.setData('text/plain', offer.title);
        setDragged(event.dataTransfer, DRAG_ROUTE, {
          offer: offer.id,
          world: offer.world,
          title: offer.title,
        });
        if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copy';
      }}
    />
  );
}

/**
 * The first card of a list whose routes a provider can import (ADR 0090): it opens the system's
 * open dialog through `route.import`. A package being imported is a route of the list that says
 * how far it is, so the card says nothing of it and opens no second import meanwhile. When an
 * import failed or was refused, the card says why, until the next import.
 */
function ImportCard({
  ctx,
  provider,
  state,
}: {
  readonly ctx: UiContext;
  readonly provider: string;
  readonly state: RouteImport;
}) {
  const text = useMessages(ctx, messages);
  const [refusal, setRefusal] = useState<string>();
  const importing = state.state === 'importing';
  const start = () => {
    setRefusal(undefined);
    ctx
      .call(routeImportService, { key: provider })
      .catch((error: unknown) => setRefusal(reasonOf(error)));
  };
  const failure = refusal ?? (state.state === 'failed' ? state.reason : undefined);
  // A provider of routes ridden by their GPX imports a GPX file, the others a video package.
  const gpx = state.kind === 'route';
  const title = gpx ? text.importRoute : text.importVideo;
  return (
    <Card
      label={title}
      classifier={text.importKind}
      icon={IMPORT}
      title={title}
      details={[
        failure
          ? text.importFailedBecause(failure)
          : gpx
            ? text.importRouteAbout
            : text.importAbout,
      ]}
      tools={failure ? <Badge tone="warn">{text.importFailed}</Badge> : null}
      onOpen={importing ? undefined : start}
    />
  );
}

/** One of the route's numbers in the details: a small label with its icon over a large figure. */
function Stat({
  icon,
  label,
  value,
}: {
  readonly icon: string;
  readonly label: string;
  readonly value: string;
}) {
  return (
    <div style={STAT}>
      <dt style={STAT_LABEL}>
        <span
          className="pv-glyph"
          aria-hidden="true"
          style={{ ...iconStyle(icon), width: 14, height: 14 }}
        />
        {label}
      </dt>
      <dd style={STAT_VALUE}>{value}</dd>
    </div>
  );
}

/**
 * One route up close, two clicks from the list to the ride (tap the route, then Go): its picture
 * across the top with Back and its title, then its numbers and actions, its profile and its
 * climbs. A route that is not on this device yet says what it takes and downloads on Download, a
 * download on its way stops on Cancel download; a downloaded one can be removed again.
 */
function RouteDetails({
  ctx,
  offer,
  onClose,
  onDownload,
  choosing,
  videos,
  offers,
}: {
  readonly ctx: UiContext;
  readonly offer: RouteOffer;
  /** Every offer, including videos along the route. */
  readonly offers: readonly RouteOffer[];
  readonly onClose: () => void;
  readonly onDownload: Download;
  /** While Download asks for the quality: its dialog over the details. */
  readonly choosing?: ReactNode;
  /** Of a GPX route: how many of its videos are on the device (ADR 0159). */
  readonly videos?: RouteVideos | undefined;
}) {
  const text = useMessages(ctx, messages);
  const first = useRef<HTMLButtonElement>(null);
  const { availability, credits } = offer;
  // The first action of the current state, also when a download changes it under the rider, and
  // again once the quality dialog is gone.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the state decides which button is first.
  useEffect(() => first.current?.focus(), [availability.state, choosing === undefined]);
  const fetchable = availability.state === 'fetchable' || availability.state === 'failed';
  // Why the last Download, Cancel or Remove was refused, until the offer's state changes.
  const [refusal, setRefusal] = useState<string>();
  // Only a change of the state replaces the refusal, not the details' first commit: a refusal of
  // a Download pressed at once on a freshly opened screen stays.
  const shownState = useRef(availability.state);
  useEffect(() => {
    if (shownState.current === availability.state) return;
    shownState.current = availability.state;
    setRefusal(undefined);
  }, [availability.state]);
  const call = (run: () => Promise<unknown>) => {
    setRefusal(undefined);
    run().catch((error: unknown) => setRefusal(reasonOf(error)));
  };
  // Go opens the briefing immediately. Only hosts without a briefing go straight into a ride.
  const streams =
    offer.streamable === true &&
    (fetchable || (availability.state === 'ready' && videos?.loadable === true));
  const opening =
    offer.stream !== undefined &&
    (availability.state === 'fetching' || availability.state === 'importing');
  const [streaming, setStreaming] = useState<StreamStart>();
  const streamState = streaming ? streamStartState(offer.id, streaming, offers) : undefined;
  const start = () => ctx.events.publish(activityStartRequestedEvent, { world: offer.world });
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the pending direct start decides.
  useEffect(() => {
    if (streamState === 'ready') start();
    if (streamState !== undefined && streamState !== 'waiting') setStreaming(undefined);
  }, [streamState]);
  const briefing = useBriefing(ctx);
  const startStream = () => {
    if (!streams) return;
    call(() =>
      ctx.call(routeFetchService, { key: offer.id, stream: true }).catch((error: unknown) => {
        setStreaming(undefined);
        throw error;
      }),
    );
  };
  const goOn = () => {
    if (streaming) return;
    if (briefing.available) {
      void briefing.open({ world: offer.world }, startStream);
      return;
    }
    if (!streams && !opening) return start();
    setStreaming(streamStart(offer, offers));
    startStream();
  };
  const refinement = useRefinement(ctx, offer.id);
  const { cached, saving, saveFailed, unavailable } = routeStreamInfo(offer, offers);
  const state =
    refusal ??
    (saveFailed ? text.failedBecause(saveFailed) : undefined) ??
    downloadState(offer, text) ??
    refinementState(refinement, text);
  const refining = refinement?.status === 'waiting' || refinement?.status === 'refining';
  const refinable =
    (refinement?.status === 'skipped' && refinement.reason === CANCELLED) ||
    refinement?.status === 'failed';
  const { seconds, watts } = routeEstimator(useAthleteProfile(ctx))(offer);
  const duration =
    seconds === undefined
      ? undefined
      : [formatDuration(seconds, text), watts && `${watts} W`].filter(Boolean).join(' · ');
  const level = offer.tags.level;
  return (
    <DetailPage
      label={text.details(offer.title)}
      image={offer.thumbnail}
      onBack={onClose}
      hero={
        <>
          <span style={KICKER}>
            <span
              className="pv-glyph"
              aria-hidden="true"
              style={{ ...iconStyle(kindIcon(offer)), width: 15, height: 15 }}
            />
            {describeRoute(offer, text)}
          </span>
          <h2>{offer.title}</h2>
          {offer.generated?.includes('thumbnail') ? (
            <small className="pv-credits" data-credits data-generated>
              {text.aiPicture}
            </small>
          ) : null}
        </>
      }
    >
      <div style={SUMMARY}>
        <dl style={STATS}>
          <Stat icon={DISTANCE} label={text.distance} value={formatDistance(offer, text)} />
          <Stat icon={ASCENT} label={text.climb} value={formatAscent(offer, text)} />
          {duration ? <Stat icon={DURATION} label={text.duration} value={duration} /> : null}
          {level ? (
            <Stat icon={MOUNTAIN} label={text.level} value={text.levels[level] ?? level} />
          ) : null}
        </dl>
        {choosing ? null : (
          <div className="pv-row">
            {availability.state === 'ready' || streams || opening || streaming ? (
              <button
                ref={availability.state === 'fetching' && !opening ? undefined : first}
                type="button"
                className="pv-button pv-primary"
                aria-busy={streaming || briefing.pending ? true : undefined}
                onClick={goOn}
              >
                <span className="pv-glyph" aria-hidden="true" style={iconStyle(BIKE)} />
                {text.go}
              </button>
            ) : null}
            {fetchable && offer.kind === 'video' && offer.streamable ? (
              <button
                type="button"
                className="pv-button"
                onClick={() => call(() => ctx.call(routeFetchService, { key: offer.id }))}
              >
                {text.offline}
              </button>
            ) : null}
            {fetchable ? (
              <button
                ref={streams ? undefined : first}
                type="button"
                className={streams ? 'pv-button' : 'pv-button pv-primary'}
                onClick={() => call(() => onDownload(offer))}
              >
                <span className="pv-glyph" aria-hidden="true" style={iconStyle(DOWNLOAD)} />
                {text.download}
              </button>
            ) : null}
            {availability.state === 'fetching' && !opening ? (
              <button
                ref={first}
                type="button"
                className="pv-button"
                onClick={() => call(() => ctx.call(routeCancelService, { key: offer.id }))}
              >
                <span className="pv-glyph" aria-hidden="true" style={iconStyle(CANCEL)} />
                {text.cancelDownload}
              </button>
            ) : null}
            {availability.state === 'ready' &&
            (videos?.loadable || availability.streamed || (videos?.streamed ?? 0) > 0) ? (
              <button
                type="button"
                className="pv-button"
                disabled={saving !== undefined}
                onClick={() => call(() => ctx.call(routeFetchService, { key: offer.id }))}
              >
                <span className="pv-glyph" aria-hidden="true" style={iconStyle(DOWNLOAD)} />
                {saving !== undefined
                  ? text.downloading(Math.floor(saving * 100))
                  : availability.streamed || videos?.streamed
                    ? text.offline
                    : text.loadVideos}
              </button>
            ) : null}
            <FavouriteToggle ctx={ctx} offer={offer} label={text.favourite} />
            {availability.state === 'ready' && refining ? (
              <button
                type="button"
                className="pv-button"
                onClick={() =>
                  call(() => ctx.call(videoRefineService, { key: offer.id, action: 'cancel' }))
                }
              >
                {text.cancelRefinement}
              </button>
            ) : null}
            {availability.state === 'ready' && refinable ? (
              <button
                type="button"
                className="pv-button"
                onClick={() =>
                  call(() => ctx.call(videoRefineService, { key: offer.id, action: 'start' }))
                }
              >
                {text.startRefinement}
              </button>
            ) : null}
            {availability.state === 'ready' && availability.removable && saving === undefined ? (
              <button
                type="button"
                className="pv-button"
                onClick={() => call(() => ctx.call(routeRemoveService, { key: offer.id }))}
              >
                {text.remove}
              </button>
            ) : null}
          </div>
        )}
      </div>
      {briefing.error}
      {state ? (
        <p role="status" className="pv-muted">
          {state}
        </p>
      ) : null}
      {offer.streamable && offlineRoutes(offers).has(offer.id) ? (
        <p role="status" className="pv-muted">
          {text.offlineReady}
        </p>
      ) : null}
      {availability.state === 'ready' && unavailable ? (
        <p role="status" className="pv-muted">
          {text.streamFailed}
        </p>
      ) : null}
      {availability.state === 'ready' && (availability.streamed || (videos?.streamed ?? 0) > 0) ? (
        <p className="pv-muted" data-streamed>
          {cached ? text.cached : availability.streamed ? text.streamed : text.streamedVideos}
        </p>
      ) : null}
      {offer.videos ? (
        <p className="pv-muted">
          {text.videosAlong(offer.videos.count, Math.round(offer.videos.share * 100))}
          {availability.state === 'ready' && videos
            ? ` · ${text.videosLoaded(videos.loaded, videos.total)}`
            : null}
        </p>
      ) : null}
      {offer.sparkline ? (
        <section className="pv-section" aria-label={text.profile}>
          <h2>{text.profile}</h2>
          <RouteProfileSlot ctx={ctx} offer={offer} variant="full" />
        </section>
      ) : null}
      {offer.climbs?.length ? (
        <section className="pv-section" aria-label={text.climbs}>
          <h2>{text.climbs}</h2>
          <ul aria-label={text.climbs} style={CLIMBS}>
            {offer.climbs.map((climb) => (
              <li key={climb.end} style={CLIMB}>
                <span role="img" aria-label={climbCategory(climb, text)} style={CATEGORY_BADGE}>
                  {climb.category}
                </span>
                <span style={{ display: 'grid' }}>
                  {climb.name ? <strong>{climb.name}</strong> : null}
                  <span className={climb.name ? 'pv-muted' : undefined}>
                    {describeClimb(climb, text)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          {offer.climbNames === 'openstreetmap' ? (
            <p className="pv-muted" style={{ fontSize: 13 }}>
              {text.osmNames}
            </p>
          ) : null}
        </section>
      ) : null}
      {credits || offer.attribution ? (
        <p className="pv-muted" style={{ fontSize: 13, overflowWrap: 'anywhere' }}>
          {credits
            ? text.credits(credits.author, credits.source, credits.license, credits.url)
            : null}
          {credits && offer.attribution ? ' ' : null}
          {offer.attribution ? text.routeSources(offer.attribution) : null}
        </p>
      ) : null}
      {choosing}
    </DetailPage>
  );
}

/** The screen of a route's details (ADR 0120): the routes themselves are a tile of the main screen. */
const DETAILS = 'ride';

/** The main screen, where the Ride entry leads: the tiles, then the routes (ADR 0120). */
const MAIN = 'main';

// Only the card-to-details transition shares an unfinished lookup. The plugin's settings
// access identifies its host across component mounts (as in the profile editor).
const handoffs = new WeakMap<object, RouteDownload>();

/** The filters and the routes of the worlds and of the video sources, in their sections. */
function RouteSections({
  ctx,
  onOpen,
  onDownload,
}: {
  readonly ctx: UiContext;
  readonly onOpen: (offer: RouteOffer) => void;
  readonly onDownload: Download;
}) {
  const text = useMessages(ctx, messages);
  const [state, change] = useRide(ctx);
  const offers = useOffers(ctx);
  const importers = useImporters(ctx);
  const input = useAreaSearch(ctx);
  const searchText = useMessages(ctx, areaMessages);
  const athlete = useAthleteProfile(ctx);
  // Preserve Ride's saved presets. Terrain now has one mutually exclusive choice.
  const terrain = state.filters.find((f) => f === 'flat' || f === 'hilly');
  const presets = state.filters.filter((f) => f !== 'flat' && f !== 'hilly');
  const search = {
    ...input,
    filters: terrain ? { ...input.filters, terrain } : input.filters,
    change: ({ terrain: next, ...filters }: AreaFilters) => {
      if (terrain !== next) change((s) => ({ ...s, filters: next ? [...presets, next] : presets }));
      input.change(filters);
    },
  };
  const history = useStateEntries(ctx, trainingHistoryState).get(DEFAULT_PROVIDER);
  const rides = history?.status === 'ready' ? history.data?.workouts : undefined;
  const needsIndex = rides?.some((ride) => !ride.worlds);
  const inspectHistory = search.expanded || !!search.filters.history;
  useEffect(() => {
    if (inspectHistory && needsIndex)
      ctx
        .call(trainingHistoryRoutesService, {})
        .catch((error: unknown) =>
          ctx.logger.warn(`Cannot index the local routes: ${String(error)}`),
        );
  }, [ctx, inspectHistory, needsIndex]);
  const listed = useMemo(() => courses(offers, athlete, rides), [offers, athlete, rides]);
  const countries = [
    ...new Set(listed.flatMap(({ offer }) => (offer.tags.country ? [offer.tags.country] : []))),
  ].sort();
  const allowed = presets.length
    ? new Set(filterRoutes(offers, presets, state.favourites, offlineRoutes(offers), athlete))
    : undefined;
  const filtering = search.active || !!terrain || presets.length > 0;
  const candidates = allowed ? listed.filter(({ offer }) => allowed.has(offer)) : listed;
  const shown = filtering
    ? findTraining(candidates, search.query, search.filters, searchText)
    : candidates;
  const toggleFilter = (filter: Filter, on: boolean) =>
    change((s) => ({
      ...s,
      filters: on ? [...s.filters, filter] : s.filters.filter((f) => f !== filter),
    }));
  const section = (title: string, kinds: readonly RouteOffer['kind'][], none: string) => {
    const routes = shown.filter(({ offer }) => kinds.includes(offer.kind));
    const imports = input.active
      ? []
      : [...importers].filter(([, state]) => kinds.includes(state.kind));
    const any = listed.some(({ offer }) => kinds.includes(offer.kind));
    if (input.active && routes.length === 0) return null;
    return (
      <section className="pv-section" aria-label={title}>
        <h2>{title}</h2>
        {routes.length === 0 && (imports.length === 0 || any) ? (
          <p className="pv-muted">{any ? text.noMatch : none}</p>
        ) : null}
        {routes.length + imports.length > 0 ? (
          <div className="pv-cards" data-wide>
            {imports.map(([provider, state]) => (
              <ImportCard key={provider} ctx={ctx} provider={provider} state={state} />
            ))}
            {routes.map((course) => (
              <RouteCard
                key={course.offer.id}
                ctx={ctx}
                offer={course.offer}
                offline={course.offline}
                match={filtering || search.expanded ? course : undefined}
                onOpen={() => onOpen(course.offer)}
                onDownload={onDownload}
              />
            ))}
          </div>
        ) : null}
      </section>
    );
  };
  return (
    <AreaSearch
      ctx={ctx}
      kind="route"
      resultSelector=".pv-teaser-open"
      search={search}
      count={shown.length}
      history={!!history}
      countries={countries}
      presets={presets.map((filter) => ({
        label: text.filter[filter],
        remove: () => toggleFilter(filter, false),
      }))}
      onReset={() => {
        if (state.filters.length) change((s) => ({ ...s, filters: [] }));
      }}
      extra={(['favourites', 'downloaded', 'short'] as const).map((filter) => (
        <Toggle
          className="se-switch"
          key={filter}
          label={text.filter[filter]}
          on={state.filters.includes(filter)}
          onChange={(on) => toggleFilter(filter, on)}
        />
      ))}
      note={
        <p className="pv-muted">
          {athlete?.ftp ? searchText.estimated : searchText.fallback}
          {history && (!rides || needsIndex) ? ' ' + searchText.limited : ''}
        </p>
      }
    >
      {/* Scenic: its routes ridden by their GPX, then its videos (ADR 0153). */}
      {section(text.videos, ['route', 'video'], text.noVideo)}
      {section(text.worlds, ['world'], text.noWorld)}
    </AreaSearch>
  );
}

/** The routes on the main screen, after the tiles (ADR 0120): Ride is one page. */
function RoutesTileView({ ctx }: { readonly ctx: UiContext }) {
  const [flow] = useState(() => routeDownload(ctx));
  const handedOff = useRef(false);
  const releaseBack = useRef<() => void>(() => {});
  const cancel = useMemo(
    () => () => {
      releaseBack.current();
      if (!handedOff.current) flow.cancel();
    },
    [flow],
  );
  useEffect(() => {
    const stop = ctx.onNavigated((screen) => {
      if (screen !== MAIN) cancel();
    });
    return () => {
      stop();
      cancel();
    };
  }, [ctx, cancel]);
  const openRoute = (offer: RouteOffer) => {
    cancel();
    ctx.navigate(DETAILS, { route: offer.id });
  };
  const download: Download = (offer) => {
    // Back also applies in the short interval before the dialog has a handler of its own.
    releaseBack.current();
    const release = ctx.onBack(cancel);
    releaseBack.current = release;
    return flow
      .start(offer.id, READING_SHOWN_AFTER, () => {
        release();
        handedOff.current = true;
        handoffs.set(ctx.settings, flow);
        ctx.navigate(DETAILS, { route: offer.id });
      })
      .finally(release);
  };
  return (
    <div className="pv-page pv-routes" data-routes>
      <style>{PREVIEW_CSS}</style>
      <style>{ROUTES_TILE_CSS}</style>
      <RouteSections ctx={ctx} onOpen={openRoute} onDownload={download} />
    </div>
  );
}

/**
 * The routes sit in the tile grid's column: no padding of a page of their own. Under the hero they
 * are the page's discovery row: fewer, larger picture cards (at least 360 px wide, four across a
 * desktop window) than the Ride area's grid. Scoped to the tile, so it wins over the copies of the
 * preview style that every card brings.
 */
const ROUTES_TILE_CSS = `
.pv-page.pv-routes { gap: 24px; padding: 8px 0 0; }
/* The mobile page already has its gutter. Only the import rows give up the picture ratio. */
[data-mobile] [data-breakpoint="compact"] .pv-page.pv-routes { padding: 0; gap: var(--ridrs-gap); }
[data-mobile] [data-breakpoint="compact"] .pv-routes .pv-cards[data-wide] { grid-auto-rows: auto; }
[data-mobile] [data-breakpoint="compact"] .pv-routes .pv-cards[data-wide] > .pv-teaser[data-media] {
  aspect-ratio: 16 / 10; width: 100%; }
[data-mobile] .pv-routes .pv-cards[data-wide] > .pv-teaser:not([data-media]) {
  padding: 12px 25% 12px 16px; gap: 6px; justify-content: center; }
[data-mobile] .pv-routes .pv-teaser:not([data-media])::before {
  width: 18%; right: 4%; translate: 0 -50%; opacity: .46; }
[data-mobile] .pv-routes .pv-teaser:not([data-media]) .pv-teaser-classifier { padding-right: 0; }
[data-mobile] .pv-routes .pv-teaser:not([data-media]) .pv-teaser-details {
  white-space: normal; font-size: var(--ridrs-size-small); overflow-wrap: anywhere; }
[data-mobile] .pv-routes .pv-teaser:not([data-media]) .pv-teaser-text { margin-top: 0; }
.pv-routes .pv-teaser-details { flex-wrap: wrap; row-gap: var(--ridrs-space-1); }
.pv-routes .pv-teaser-details > .pv-teaser-fact:nth-child(n+3):last-child {
  flex-basis: 100%; margin-left: 0; white-space: normal; }
/* Leave the profile the space above the text, even when a long title or the search facts wrap. */
.pv-routes .pv-teaser .pv-teaser-classifier { order: -1; }
.pv-routes .pv-teaser .pv-teaser-backdrop { position: relative; inset: auto; min-height: 0;
  margin: auto -21px 0 -15px; }
.pv-routes .pv-teaser .pv-teaser-open { flex-shrink: 0; margin-top: 0; }
.pv-routes .pv-teaser:not(:has(.pv-teaser-backdrop)) .pv-teaser-open { margin-top: auto; }
.pv-routes .pv-section > h2 { font-size: 22px; }
.pv-routes .pv-cards[data-wide] { grid-template-columns: minmax(0, 1fr); grid-auto-rows: calc(100cqw * 10 / 16); }
@container (min-width: 736px) { .pv-routes .pv-cards[data-wide] { grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-auto-rows: calc((100cqw - var(--ridrs-gap)) / 2 * 10 / 16); } }
@container (min-width: 1112px) { .pv-routes .pv-cards[data-wide] { grid-template-columns: repeat(3, minmax(0, 1fr));
  grid-auto-rows: calc((100cqw - 2 * var(--ridrs-gap)) / 3 * 10 / 16); } }
@container (min-width: 1488px) { .pv-routes .pv-cards[data-wide] { grid-template-columns: repeat(4, minmax(0, 1fr));
  grid-auto-rows: calc((100cqw - 3 * var(--ridrs-gap)) / 4 * 10 / 16); } }
@container (min-width: 2240px) { .pv-routes .pv-cards[data-wide] { grid-template-columns: repeat(5, minmax(0, 1fr));
  grid-auto-rows: calc((100cqw - 4 * var(--ridrs-gap)) / 5 * 10 / 16); } }
[data-breakpoint="compact"] .pv-routes .pv-cards[data-wide] { grid-template-columns: minmax(0, 1fr);
  grid-auto-rows: calc(100cqw * 10 / 16); }
/* A route without a picture is no empty navy card: its elevation profile takes the lower half of the card
   over a map grid, a cyan glow and a diagonal band. Import shows its own sign, large, on the same. */
.pv-routes .pv-teaser:not(:has(.pv-teaser-image)) { background:
  linear-gradient(115deg, transparent 0 52%, rgb(0 240 255 / .07) 52% 64%, transparent 64%),
  radial-gradient(70% 60% at 85% 10%, rgb(0 240 255 / .2), transparent 70%),
  radial-gradient(60% 50% at 10% 100%, rgb(204 255 0 / .1), transparent 70%),
  repeating-linear-gradient(0deg, rgb(255 255 255 / .05) 0 1px, transparent 1px 28px),
  repeating-linear-gradient(90deg, rgb(255 255 255 / .05) 0 1px, transparent 1px 28px),
  linear-gradient(160deg, #13223c, #070b14); }
.pv-routes .pv-teaser:not(:has(.pv-teaser-image)) .pv-teaser-backdrop { height: 50%; opacity: .8; }
.pv-routes .pv-teaser:not([data-media])::before { content: ""; position: absolute; top: 50%; right: 9%; z-index: -1;
  width: 38%; aspect-ratio: 1; translate: 0 -62%; background: var(--ridrs-accent); opacity: .22;
  mask: url("${IMPORT}") center / contain no-repeat; -webkit-mask: url("${IMPORT}") center / contain no-repeat; }
`;

/**
 * A route's details, with the quality dialog over them while Download asks for one. Back leaves
 * the dialog first, then the details, back to the routes on the main screen. Without an open
 * route (after a reload, say) the screen shows the routes.
 */
function RideAreaView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const offers = useOffers(ctx);
  const [id, setId] = useState<string>();
  const [flow] = useState(() => handoffs.get(ctx.settings) ?? routeDownload(ctx));
  const choice = useSyncExternalStore(flow.subscribe, flow.snapshot);
  useEffect(() => {
    handoffs.delete(ctx.settings);
    const stop = ctx.onNavigated((screen, _, params) => {
      if (screen !== DETAILS || flow.snapshot()?.key !== params?.route) flow.cancel();
      if (screen === DETAILS && params?.route) setId(params.route);
    });
    return () => {
      stop();
      flow.cancel();
    };
  }, [ctx, flow]);
  const openRoute = (offer: RouteOffer) => {
    flow.cancel();
    setId(offer.id);
  };
  const download: Download = (offer) => flow.start(offer.id, READING_SHOWN_AFTER);
  const open = offers.find((offer) => offer.id === id);
  const close = () => {
    flow.cancel();
    ctx.navigate(MAIN);
  };
  useBack(ctx, () => {
    flow.cancel();
    return !!choice;
  });

  if (open) {
    return (
      <RouteDetails
        ctx={ctx}
        offer={open}
        onClose={() => (choice ? flow.cancel() : close())}
        onDownload={download}
        videos={routeVideos(open, offers)}
        offers={offers}
        choosing={
          choice?.key === open.id ? (
            <QualityDialog
              ctx={ctx}
              choice={choice}
              onChoose={(option) => flow.choose(choice, option)}
              onRetry={() =>
                flow
                  .start(open.id)
                  .catch((error: unknown) => ctx.logger.warn('Download failed', error))
              }
              onCancel={flow.cancel}
            />
          ) : undefined
        }
      />
    );
  }
  return (
    <AreaPage title={text.title} intro={text.intro}>
      <RouteSections ctx={ctx} onOpen={openRoute} onDownload={download} />
    </AreaPage>
  );
}

export const RideArea = reactComponent((ctx) => <RideAreaView ctx={ctx} />);
export const RoutesTile = reactComponent((ctx) => <RoutesTileView ctx={ctx} />);
function RideMenuEntryView({ ctx }: { readonly ctx: UiContext }) {
  return (
    <MenuEntry
      ctx={ctx}
      screen={MAIN}
      pages={[DETAILS]}
      label={useMessages(ctx, messages).title}
      icon={BIKE}
    />
  );
}

export const RideMenuEntry = reactComponent((ctx) => <RideMenuEntryView ctx={ctx} />);
