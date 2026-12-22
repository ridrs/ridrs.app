// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type ActivityState,
  activityStateChangedEvent,
  activityWorldRequestedEvent,
  routeOfferState,
} from '@ridrs/contracts';
import { buildTrack, parseRouteLine, readPlayback, videoShare } from '@ridrs/ride';
import { Terrain } from '@ridrs/road-view';
import type { UiComponent, UiContext } from '@ridrs/ui-sdk';
import { streamNotice, useLanguage, useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import {
  type JunctionCard,
  JunctionChoice,
  type RoundOption,
  useTurns,
  VideoTurnControls,
} from '@ridrs/ui-selection/turns';
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { GapHud, type VideoGap } from './gap-hud.tsx';
import { GapTrack } from './gap-track.tsx';
import type { GodotShown } from './godot-view.ts';
import { messages } from './i18n/index.ts';
import { FADE, type Hint, type RiddenRoute } from './route-frame.ts';
import { startRouteSession } from './route-session.ts';
import {
  alignStretches,
  type PlacedVideo,
  parseStretches,
  placeVideo,
  type RouteStretch,
  SEGMENTS_FILE,
  type VideoWindow,
  windowsOf,
} from './route-videos.ts';

export type { RiddenRoute } from './route-frame.ts';

/** The contribution id of the landscape in the manifest: a ride's world names it. */
const LANDSCAPE = 'landscape';

/** The file of a downloaded route that holds its line (ADR 0153, `download-route-gpx`). */
export const ROUTE_FILE = 'route.gpx';

/** The file of a downloaded route that holds the terrain around it, if it has one (ADR 0163). */
export const TERRAIN_FILE = 'terrain.pmtiles';

/**
 * Makes `element` and everything round it transparent, so the native layer under the web view
 * shows there (ADR 0144, as in the video world); gives back what it changed.
 */
function seeThrough(element: HTMLElement): () => void {
  const changed: [HTMLElement, string][] = [];
  for (let at: HTMLElement | null = element; at; at = at.parentElement) {
    changed.push([at, at.style.background]);
    at.style.background = 'transparent';
  }
  return () => {
    for (const [at, background] of changed) at.style.background = background;
  };
}

/** The route of a running, paused or finished ride in this world; none for any other ride. */
function routeOf(ctx: UiContext, state: ActivityState): string | undefined {
  return 'world' in state && state.world?.landscape === `${ctx.pluginId}/${LANDSCAPE}`
    ? state.world.route
    : undefined;
}
type Loaded =
  | { readonly status: 'loading' }
  | { readonly status: 'failed'; readonly message: string }
  | ({ readonly status: 'ready' } & RiddenRoute);

/** The route's track from the GPX of its downloaded offer; the offer's title before the GPX's name. */
export async function loadRoute(
  id: string,
  title: string | undefined,
  files: Readonly<Record<string, string>> | undefined,
  revision?: string,
): Promise<RiddenRoute> {
  // A journal can name a different edition from the current catalog. Resolve both
  // files from that one directory, even if a newer download is ready.
  const dir = revision ? `scenic-road/${revision}/` : '';
  const url = files?.[revision ? dir + 'road.gpx' : ROUTE_FILE];
  const clockUrl = files?.[dir + 'playback.json'];
  if (revision && !clockUrl) throw new Error('The saved Scenic edition is unavailable');
  if (!url) {
    throw new Error(`The route "${id}" is not downloaded`);
  }
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`The GPX of the route "${id}" cannot be read (${response.status})`);
  }
  const line = parseRouteLine(await response.text());
  if (line.points.length < 2) {
    throw new Error(`The GPX of the route "${id}" has fewer than two points`);
  }
  const track = buildTrack(line.points);
  if (clockUrl) {
    const res = await fetch(clockUrl);
    if (!res.ok) throw new Error('Scenic clock unavailable');
    const clock = readPlayback(await res.text(), id.split('/').at(-1) ?? '', track.length);
    return {
      id,
      title: title ?? id,
      routeUrl: url,
      track,
      clock,
      stretches: [
        { offer: id, from: 0, to: clock.length_m, videoFrom: 0, videoTo: Number.MAX_SAFE_INTEGER },
      ],
    };
  }
  const [stretches, terrain] = await Promise.all([loadStretches(id, files), loadTerrain(files)]);
  return {
    id,
    title: title ?? line.title ?? id,
    track,
    routeUrl: url,
    stretches: alignStretches(track, stretches),
    ...(terrain ? { terrain: terrain.terrain, terrainUrl: terrain.url } : {}),
  };
}

/**
 * The route's terrain, read by byte ranges: the file of that name in the route's files, else the
 * one beside its GPX. None where the route has no terrain file or it cannot be read.
 */
async function loadTerrain(
  files: Readonly<Record<string, string>>,
): Promise<{ terrain: Terrain; url: string } | undefined> {
  const gpx = files[ROUTE_FILE];
  // The GPX's URL with the other file name: the native app's media URLs encode the whole path,
  // its slashes too, so the name is replaced at the URL's end rather than resolved against it.
  const beside = gpx?.endsWith(ROUTE_FILE)
    ? `${gpx.slice(0, -ROUTE_FILE.length)}${TERRAIN_FILE}`
    : undefined;
  const url = files[TERRAIN_FILE] ?? beside;
  if (!url) return undefined;
  try {
    return { terrain: await Terrain.open(url), url };
  } catch {
    // Most routes have none: the road runs on the plain.
    return undefined;
  }
}

/** The stretches of the route its videos cover; none for a route without them, such as an own GPX. */
async function loadStretches(
  id: string,
  files: Readonly<Record<string, string>>,
): Promise<RouteStretch[]> {
  const url = files[SEGMENTS_FILE];
  if (!url) return [];
  try {
    const response = await fetch(url);
    return response.ok ? parseStretches(id, await response.text()) : [];
  } catch {
    // Without its stretches the route is ridden on the road all along.
    return [];
  }
}

/**
 * The pieces of the videos of the route's stretches that are on the device, placed on the route
 * (ADRs 0155, 0157): from the app state `route.offer`, placed anew when a video's files changed,
 * such as once its download is done during the ride.
 */
function usePlacedVideos(ctx: UiContext, route: RiddenRoute): RefObject<readonly VideoWindow[]> {
  const placed = useRef<readonly VideoWindow[]>([]);
  useEffect(() => {
    const offers = [...new Set(route.stretches.map((stretch) => stretch.offer))];
    if (offers.length === 0) return undefined;
    /** The placed videos by their offer, and the files they were placed from. */
    const byOffer = new Map<
      string,
      { readonly files: string; readonly videos: readonly PlacedVideo[] }
    >();
    const loading = new Map<string, string>();
    let current = true;
    const publish = () => {
      placed.current = windowsOf([...byOffer.values()].flatMap(({ videos }) => videos));
    };
    const stop = ctx.state.watch(routeOfferState, ({ entries }) => {
      for (const offer of offers) {
        const availability = entries.get(offer)?.availability;
        const files = availability?.state === 'ready' ? availability.files : undefined;
        const signature = files ? JSON.stringify(files) : undefined;
        if (signature === (loading.get(offer) ?? byOffer.get(offer)?.files)) continue;
        if (!files || !signature) {
          loading.delete(offer);
          if (byOffer.delete(offer)) publish();
          continue;
        }
        loading.set(offer, signature);
        const stretches = route.stretches.filter((stretch) => stretch.offer === offer);
        Promise.all(
          stretches.map((stretch) => placeVideo(route.track, stretch, files, route.clock)),
        ).then(
          (videos) => {
            if (!current || loading.get(offer) !== signature) return;
            loading.delete(offer);
            byOffer.set(offer, { files: signature, videos });
            for (const video of videos) {
              const { stretch, onRoute } = video;
              const where = `${(stretch.from / 1000).toFixed(1)}–${(stretch.to / 1000).toFixed(1)} km`;
              if (onRoute.by === 'straight') {
                ctx.logger.warn(
                  `The track of "${offer}" is not on "${route.id}": its video runs straight along ${where}`,
                );
              } else {
                ctx.logger.info(
                  `"${offer}" shows ${Math.round(videoShare(onRoute) * 100)} % of ${where} of "${route.id}" in ${onRoute.pieces.length} piece(s)`,
                );
              }
            }
            publish();
          },
          (error: unknown) => {
            if (!current || loading.get(offer) !== signature) return;
            loading.delete(offer);
            ctx.logger.warn(`The video "${offer}" of "${route.id}" is left to the road`, error);
          },
        );
      }
    });
    return () => {
      current = false;
      stop();
      placed.current = [];
    };
  }, [ctx, route]);
  return placed;
}

/** What the app state said last about the route's offer: its title and its files once it is on the device. */
interface RouteFiles {
  readonly route: string;
  readonly title: string | undefined;
  readonly files: Readonly<Record<string, string>> | undefined;
}

/**
 * The files of the downloaded offer whose world names the route (ADR 0068): from the app state
 * `route.offer`, read anew only when that offer's key changed, not for another download's progress.
 */
function useRouteFiles(ctx: UiContext, id: string | undefined): RouteFiles | undefined {
  const [files, setFiles] = useState<RouteFiles>();
  useEffect(() => {
    if (id === undefined) {
      return undefined;
    }
    let first = true;
    let key: string | undefined;
    return ctx.state.watch(routeOfferState, ({ entries, changed }) => {
      key = [...entries].find(([, offer]) => offer.world.route === id)?.[0] ?? key;
      if (!first && (key === undefined || !changed.includes(key))) {
        return;
      }
      first = false;
      const offer = key === undefined ? undefined : entries.get(key);
      const availability = offer?.availability;
      const next = {
        route: id,
        title: offer?.title,
        files: availability?.state === 'ready' ? availability.files : undefined,
      };
      const same = (a: RouteFiles['files'], b: RouteFiles['files']) =>
        a?.[ROUTE_FILE] === b?.[ROUTE_FILE] &&
        a?.[SEGMENTS_FILE] === b?.[SEGMENTS_FILE] &&
        a?.[TERRAIN_FILE] === b?.[TERRAIN_FILE];
      // Another change of the offer (its last ride, a favourite) keeps the route as it is ridden:
      // loaded anew, the world would take the ride's distance for the start of a switch.
      setFiles((last) =>
        last &&
        last.route === next.route &&
        last.title === next.title &&
        same(last.files, next.files)
          ? last
          : next,
      );
    });
  }, [ctx, id]);
  return files;
}

/** The ride's route, once the activity state names one of this world, and its track. */
function useRoute(ctx: UiContext) {
  const [id, setId] = useState<string>();
  const [joinedAt, setJoinedAt] = useState<number>();
  const [revision, setRevision] = useState<string>();
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const routeFiles = useRouteFiles(ctx, id);
  useEffect(
    () =>
      ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
        setId(routeOf(ctx, payload));
        setJoinedAt('world' in payload ? payload.world?.road?.joinedAt : undefined);
        setRevision('world' in payload ? payload.world?.road?.revision : undefined);
      }),
    [ctx],
  );
  useEffect(() => {
    // Not before the app state told about this route's files.
    if (id === undefined || routeFiles?.route !== id) {
      return undefined;
    }
    let current = true;
    setLoaded({ status: 'loading' });
    loadRoute(id, routeFiles.title, routeFiles.files, revision).then(
      (route) => {
        if (current) setLoaded({ status: 'ready', ...route });
      },
      (error: unknown) => {
        ctx.logger.error(`Route "${id}" could not be loaded`, error);
        if (current)
          setLoaded({
            status: 'failed',
            message: error instanceof Error ? error.message : String(error),
          });
      },
    );
    return () => {
      current = false;
    };
  }, [ctx, id, routeFiles, revision]);
  return { id, loaded, joinedAt };
}

/**
 * The route world is the ride's sensor like every world (ADR 0044): every frame of the shell's
 * render clock it draws the road at the presented distance and tells the host the terrain ahead
 * and where the rider is, all from the route's GPX. It never steers the ride (rule 10).
 */
function useRouteWorld(ctx: UiContext, route: RiddenRoute) {
  const turns = useRef<((distance: number, speed: number, jump: number) => void) | undefined>(
    undefined,
  );
  const area = useRef<HTMLDivElement>(null);
  /** The videos' canvas over the road's: shown where a video plays, faded where the road comes. */
  const videoCanvas = useRef<HTMLCanvasElement>(null);
  const [finished, setFinished] = useState(false);
  /**
   * km to the next video ahead, to a tenth, while the road is shown, or the video ends soon: none
   * beyond the hint's reach.
   */
  const [hintShown, setHintShown] = useState<Hint>();
  const [videoKey, setVideoKey] = useState<string>();
  /** Whether the native layer below the page is open: the page is transparent down to it (ADR 0158). */
  const [native, setNative] = useState(false);
  /** What Godot does with the road under the page (ADR 0166). */
  const [godot, setGodot] = useState<GodotShown>({ kind: 'missing' });
  const placed = usePlacedVideos(ctx, route);
  const [gap, setGap] = useState<VideoGap>();
  const [riding, setRiding] = useState(false);

  useEffect(
    () =>
      startRouteSession(ctx, route, {
        area,
        videoCanvas,
        placed,
        turns,
        setNative,
        setGodot,
        setGap,
        setRiding,
        setVideoKey,
        setHintShown,
        setFinished,
      }),
    [ctx, route, placed],
  );

  // Where the layer is open, the page is transparent down to it; the road above it stays opaque.
  // So is it where Godot shows the road under it (ADR 0166).
  const clear = native || godot.kind === 'shown';
  useEffect(() => (clear && area.current ? seeThrough(area.current) : undefined), [clear]);

  return {
    area,
    videoCanvas,
    finished,
    hint: hintShown,
    clear,
    godot,
    videoKey,
    gap,
    riding,
    turns,
  };
}

/** The hint that a video comes: small, at the top, out of the way of the HUD. */
const HINT = {
  position: 'absolute',
  left: '50%',
  top: 16,
  transform: 'translateX(-50%)',
  padding: '4px 12px',
  borderRadius: 'var(--ridrs-radius)',
  background: 'rgb(11 18 32 / .6)',
  color: 'var(--ridrs-text)',
  font: '500 16px var(--ridrs-font-text)',
  pointerEvents: 'none',
} as const;

const OVERLAY = {
  position: 'absolute',
  left: '50%',
  top: '40%',
  transform: 'translateX(-50%)',
  padding: '8px 16px',
  borderRadius: 'var(--ridrs-radius)',
  background: 'rgb(11 18 32 / .7)',
  color: 'var(--ridrs-text)',
  font: '500 32px var(--ridrs-font-text)',
  pointerEvents: 'none',
} as const;

/** What the route world says where Godot does not draw the road: under the videos, at the middle. */
const NOTE = {
  position: 'absolute',
  left: '50%',
  top: '50%',
  transform: 'translate(-50%, -50%)',
  maxWidth: '70%',
  textAlign: 'center',
  color: 'var(--ridrs-text-muted)',
  font: '400 18px var(--ridrs-font-text)',
  pointerEvents: 'none',
} as const;

/** The credits of the terrain's sources, small in a corner, as a map's (LICENSING.md). */
const CREDITS = {
  position: 'absolute',
  right: 8,
  bottom: 6,
  maxWidth: '60%',
  color: 'rgb(255 255 255 / .75)',
  textShadow: '0 1px 2px rgb(0 0 0 / .6)',
  font: '400 11px var(--ridrs-font-text)',
  textAlign: 'right',
  pointerEvents: 'none',
} as const;

/** Follow the road coordinate, including an entry or a landing. A jump cancels
 * any choice made for a junction that the rider just skipped. */
function RoadTurns({
  ctx,
  route,
  turns,
}: {
  ctx: UiContext;
  route: RiddenRoute;
  turns: ReturnType<typeof useRouteWorld>['turns'];
}) {
  const text = useMessages(ctx, messages);
  const { junctions, reversals, usable } = useTurns(ctx, `${ctx.pluginId}/${LANDSCAPE}`, route.id);
  const choice = useRef(new JunctionChoice());
  const last = useRef(0);
  const [card, setCard] = useState<JunctionCard>({ phase: 'none' });
  const round = useRef<RoundOption | undefined>(undefined);
  const [roundTitle, setTitle] = useState<string>();
  const turnRound = useCallback(() => {
    const target = round.current;
    if (!target) return;
    round.current = undefined;
    setTitle(undefined);
    ctx.events.publish(activityWorldRequestedEvent, {
      world: { ...target.world, entry: target.entry },
    });
  }, [ctx]);
  useEffect(() => {
    const refresh = () => choice.current.set(junctions, (key) => usable.get(key), reversals);
    refresh();
    turns.current = (distance, speed, jump) => {
      if (last.current !== jump) {
        last.current = jump;
        choice.current = new JunctionChoice();
        refresh();
      }
      const { card, turn } = choice.current.update(distance, speed);
      setCard(card);
      round.current = turn ? undefined : choice.current.round(distance);
      setTitle(round.current?.title);
      if (turn)
        ctx.events.publish(activityWorldRequestedEvent, {
          world: { ...turn.world, entry: turn.entry },
        });
    };
    return () => {
      turns.current = undefined;
    };
  }, [ctx, turns, junctions, reversals, usable]);
  return (
    <VideoTurnControls
      card={card}
      choice={choice.current}
      title={route.title}
      text={text}
      onBack={ctx.onBack}
      roundTitle={roundTitle}
      onTurn={turnRound}
    />
  );
}

function RouteWorld({ ctx, route }: { readonly ctx: UiContext; readonly route: RiddenRoute }) {
  const text = useMessages(ctx, messages);
  const { area, videoCanvas, finished, hint, clear, godot, videoKey, gap, riding, turns } =
    useRouteWorld(ctx, route);
  const offer = useStateEntries(ctx, routeOfferState).get(videoKey ?? '');
  const language = useLanguage(ctx);
  const notice = streamNotice(
    offer?.stream && offer.availability.state === 'failed' ? 'interrupted' : offer?.stream?.status,
    language,
  );
  return (
    <div
      ref={area}
      data-testid="route-world"
      data-route={route.id}
      data-route-title={route.title}
      data-route-length={route.track.length.toFixed(1)}
      role={route.clock ? 'group' : 'img'}
      aria-label={text.road(route.title)}
      style={{
        position: 'absolute',
        inset: 0,
        background: clear ? 'transparent' : 'rgb(11 18 32)',
      }}
    >
      {/* Under the videos' canvas: a video that shows covers it. */}
      {godot.kind !== 'shown' && gap ? (
        <GapTrack track={route.track} distance={gap.end - gap.metres} end={gap.end} />
      ) : godot.kind !== 'shown' ? (
        <div data-testid="route-world-road-note" style={NOTE}>
          {godot.kind === 'starting'
            ? text.roadLoading
            : godot.kind === 'failed'
              ? text.roadFailed(godot.reason)
              : text.roadNeedsGodot}
        </div>
      ) : null}
      <canvas
        ref={videoCanvas}
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          display: 'block',
          objectFit: 'cover',
          opacity: 0,
          transition: FADE,
          pointerEvents: 'none',
        }}
      />
      {notice && !finished ? (
        <div role="status" style={HINT}>
          {notice}
        </div>
      ) : null}
      {route.clock && !finished ? (
        <GapHud gap={notice ? undefined : gap} running={riding} text={text} onBack={ctx.onBack}>
          <RoadTurns ctx={ctx} route={route} turns={turns} />
        </GapHud>
      ) : null}
      {!notice && !gap && hint !== undefined && !finished ? (
        <div data-testid="route-next-video" style={HINT}>
          {hint.kind === 'next'
            ? text.videoIn(
                hint.km.toLocaleString(language, {
                  minimumFractionDigits: 1,
                  maximumFractionDigits: 1,
                }),
              )
            : text.videoEnds}
        </div>
      ) : null}
      {route.terrain ? (
        <div data-testid="route-terrain-credits" style={CREDITS}>
          {text.terrainBy(route.terrain.credits.join(' · '))}
        </div>
      ) : null}
      {finished ? (
        <div data-testid="route-finished" style={OVERLAY}>
          {text.complete}
        </div>
      ) : null}
    </div>
  );
}

function RouteLandscapeView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const { id, loaded, joinedAt } = useRoute(ctx);
  // Another world's ride, or a free ride: this landscape shows and tells nothing.
  if (id === undefined) {
    return null;
  }
  if (loaded.status !== 'ready') {
    return (
      <div
        data-testid="route-world"
        data-status={loaded.status}
        style={{
          position: 'absolute',
          inset: 0,
          display: 'grid',
          placeItems: 'center',
          background: 'var(--ridrs-bg)',
          color: 'var(--ridrs-text-muted)',
        }}
      >
        {loaded.status === 'loading' ? text.loading : text.cannotRide(loaded.message)}
      </div>
    );
  }
  return <RouteWorld key={`${loaded.id}/${joinedAt ?? ''}`} ctx={ctx} route={loaded} />;
}

export const RouteLandscape: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<RouteLandscapeView ctx={ctx} />);
  return () => root.unmount();
};
