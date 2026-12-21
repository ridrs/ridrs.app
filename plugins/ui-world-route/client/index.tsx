// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type ActivityState,
  activityStateChangedEvent,
  activityWorldRequestedEvent,
  GODOT_VIEW_KEY,
  godotViewStartService,
  godotViewState,
  godotViewStopService,
  godotViewTimetableService,
  physicsStateBatchEvent,
  roadWindowCloseService,
  roadWindowOpenService,
  roadWindowState,
  roadWindowTimetableService,
  routeOfferState,
  uiPositionObservedEvent,
  uiTerrainObservedEvent,
  videoViewCloseService,
  videoViewFlushService,
  videoViewOpenService,
  videoViewSamplesService,
  videoViewState,
  videoViewTimetableService,
} from '@ridrs/contracts';
import { createPhysicsPresentation, PRESENTATION_DEFAULTS } from '@ridrs/presentation';
import {
  buildTrack,
  parseRouteLine,
  type Track,
  videoShare,
  WorldPublisher,
  gradientAt,
  type Playback,
  readPlayback,
} from '@ridrs/ride';
import { Terrain } from '@ridrs/road-view';
import type { UiComponent, UiContext } from '@ridrs/ui-sdk';
import { streamNotice, useLanguage, useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import {
  canDecode,
  FramePlayer,
  openRouteVideo,
  type RemoteVideo,
  type VideoSource,
  webCodecsDecoder,
} from '@ridrs/video-playback';
import { VideoTurnControls, type JunctionCard, JunctionChoice, type RoundOption, useTurns } from '@ridrs/ui-selection/turns';
import { type RefObject, useEffect, useRef, useState, useCallback } from 'react';
import { createRoot } from 'react-dom/client';
import { GodotLink, type GodotShown } from './godot-view.ts';
import { GapHud, type VideoGap } from './gap-hud.tsx';
import { GapTrack } from './gap-track.tsx';
import { messages } from './i18n/index.ts';
import { RouteVideoLayer } from './route-layer.ts';
import { isRoadWindowKey, RoadWindowLink } from './road-window.ts';
import {
  alignStretches,
  describeMeasures,
  nextVideoIn,
  type PlacedVideo,
  parseStretches,
  placeVideo,
  ROUTE_VIDEOS,
  type RouteStretch,
  SEGMENTS_FILE,
  shownAt,
  VideoMeasure,
  type VideoWindow,
  videoEndsIn,
  videosToOpen,
  windowsOf,
} from './route-videos.ts';

/** The contribution id of the landscape in the manifest: a ride's world names it. */
const LANDSCAPE = 'landscape';

/** The file of a downloaded route that holds its line (ADR 0153, `download-route-gpx`). */
export const ROUTE_FILE = 'route.gpx';

/** The file of a downloaded route that holds the terrain around it, if it has one (ADR 0163). */
export const TERRAIN_FILE = 'terrain.pmtiles';

/** The page clock as the host has it: epoch ms (`@ridrs/core`'s clock), as for the video world. */
const hostNow = () => performance.timeOrigin + performance.now();

/** How the road and a video's canvas fade between each other (D5 of the plan). */
const FADE = `opacity ${ROUTE_VIDEOS.fade}s linear`;

/** What the native layer is opened with for a video (ADR 0144): its format, colour and light. */
function openRequest(video: VideoSource) {
  return {
    codec: video.codec,
    width: video.width,
    height: video.height,
    ...(video.description ? { description: video.description } : {}),
    ...(video.colour ? { colour: video.colour } : {}),
    ...(video.mastering ? { mastering: video.mastering } : {}),
    ...(video.contentLight ? { contentLight: video.contentLight } : {}),
  };
}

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
  return 'world' in state && state.world?.landscape === `${ctx.pluginId}/${LANDSCAPE}` ? state.world.route : undefined;
}

/** A route ridden here: its name, its track and the stretches its videos cover (ADR 0155). */
export interface RiddenRoute {
  readonly clock?: Playback;
  readonly id: string;
  readonly title: string;
  readonly track: Track;
  readonly stretches: readonly RouteStretch[];
  /** Where its GPX was read from: Godot and the road window read it themselves (ADR 0166). */
  readonly routeUrl: string;
  /** The terrain around the road, for its credits; Godot reads it itself. */
  readonly terrain?: Terrain;
  /** Where the terrain was read from, for the road window (ADR 0162), which reads it itself. */
  readonly terrainUrl?: string;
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
      stretches: [{ offer: id, from: 0, to: clock.length_m, videoFrom: 0, videoTo: Number.MAX_SAFE_INTEGER }],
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
  const beside = gpx?.endsWith(ROUTE_FILE) ? `${gpx.slice(0, -ROUTE_FILE.length)}${TERRAIN_FILE}` : undefined;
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
async function loadStretches(id: string, files: Readonly<Record<string, string>>): Promise<RouteStretch[]> {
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
    const byOffer = new Map<string, { readonly files: string; readonly videos: readonly PlacedVideo[] }>();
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
        Promise.all(stretches.map((stretch) => placeVideo(route.track, stretch, files, route.clock))).then(
          (videos) => {
            if (!current || loading.get(offer) !== signature) return;
            loading.delete(offer);
            byOffer.set(offer, { files: signature, videos });
            for (const video of videos) {
              const { stretch, onRoute } = video;
              const where = `${(stretch.from / 1000).toFixed(1)}–${(stretch.to / 1000).toFixed(1)} km`;
              if (onRoute.by === 'straight') {
                ctx.logger.warn(`The track of "${offer}" is not on "${route.id}": its video runs straight along ${where}`);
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

/** A piece of a video opened: read ahead in its worker and decoded for the render clock. */
interface OpenVideo {
  readonly window: VideoWindow;
  remote?: RemoteVideo;
  player?: FramePlayer<VideoFrame>;
  primed?: boolean;
  failed?: boolean;
  closed?: boolean;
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
        last && last.route === next.route && last.title === next.title && same(last.files, next.files)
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
  const [joinedAt,setJoinedAt]=useState<number>();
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
        if (current) setLoaded({ status: 'failed', message: error instanceof Error ? error.message : String(error) });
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
  const turns = useRef<((distance:number,speed:number,jump:number)=>void) | undefined>(undefined);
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

  useEffect(() => {
    const { track } = route;
    const presentation = createPhysicsPresentation(ctx.events);
    let jump = 0;
    let startDistance = 0;
    let running = false;
    let edition: Extract<ActivityState, { state: 'running' }>['world'];
    const publisher = new WorldPublisher(track, {
      terrain: ({ samples, ...window }) =>
        ctx.events.publish(uiTerrainObservedEvent, {
          ...window,
          samples: [...samples],
          ...(jump ? { jump } : {}),
        }),
      position: (position) =>
        ctx.events.publish(uiPositionObservedEvent, { ...position, ...(jump ? { jump } : {}) }),
    });
    // The road, the terrain and their structures, drawn by Godot under the page (ADR 0166).
    const godotView = new GodotLink(
      {
        start: (request) => ctx.call(godotViewStartService, request),
        timetable: (table) => ctx.call(godotViewTimetableService, table),
        stop: () => ctx.call(godotViewStopService, {}),
      },
      { route: route.routeUrl, ...(route.terrainUrl ? { terrain: route.terrainUrl } : {}) },
      (error) => ctx.logger.warn(`Godot's road of "${route.id}" failed`, error),
    );
    const stopGodot = ctx.state.watch(godotViewState, ({ entries }) => {
      const shown = godotView.view(entries.get(GODOT_VIEW_KEY));
      area.current?.setAttribute('data-godot', shown.kind);
      setGodot(shown);
    });
    // The road window beside the video, opened and closed by G (ADR 0162).
    const roadWindow = new RoadWindowLink(
      {
        open: (request) => ctx.call(roadWindowOpenService, request),
        timetable: (table) => ctx.call(roadWindowTimetableService, table),
        close: () => ctx.call(roadWindowCloseService, {}),
      },
      route,
      (error) => ctx.logger.warn(`The road window of "${route.id}" failed`, error),
    );
    const stopRoadWindow = ctx.state.watch(roadWindowState, ({ entries }) => roadWindow.view(entries.get('window')));
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isRoadWindowKey(event)) return;
      event.preventDefault();
      roadWindow.toggle();
    };
    document.addEventListener('keydown', onKeyDown);
    let session: string | undefined;
    const stopWatching = ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
      publisher.rideState(payload);
      running = payload.state === 'running';
      setRiding(running);
      edition = 'world' in payload ? payload.world : undefined;
      const landing = edition?.road?.jump;
      if (landing && jump !== landing.count) {
        jump = landing.count;
        startDistance = landing.odometer - landing.to;
        publisher.mount(startDistance, landing.odometer);
        setGap(undefined);
      }
      session = 'sessionId' in payload ? payload.sessionId : undefined;
      if (payload.state === 'finished') {
        roadWindow.dispose();
        godotView.dispose();
      }
    });
    // A ride that switched to this route mid-ride starts it at the distance it had (ADR 0108).
    const initial = presentation.at(Number.MAX_SAFE_INTEGER);
    const odometer = initial.status === 'available' && initial.sessionId === session ? initial.distance : 0;
    if (!jump) startDistance = route.clock ? (edition?.road?.joinedAt ?? 0) - (edition?.entry ?? 0) : odometer;
    publisher.mount(startDistance, odometer);

    // The videos along the route (ADR 0155): opened ahead of their stretch, closed behind it. Where
    // the system decodes no video (the headless scenarios), the world still says what it shows.
    const decodes = typeof VideoDecoder !== 'undefined';
    const opened = new Map<string, OpenVideo>();
    const open = (window: VideoWindow) => {
      const entry: OpenVideo = { window };
      opened.set(window.key, entry);
      const video = window.placed;
      openRouteVideo(video.video.videoUrl)
        .then(async (remote) => {
          entry.remote = remote;
          if (entry.closed) return remote.close();
          if (!(await canDecode(remote))) throw new Error(`This system cannot decode ${remote.codec} video`);
          if (!entry.closed) entry.player = new FramePlayer(remote, webCodecsDecoder(remote));
        })
        .catch((error: unknown) => {
          entry.failed = true;
          entry.remote?.close();
          ctx.logger.warn(`The video "${video.stretch.offer}" of "${route.id}" cannot be played: the road shows there`, error);
        });
    };
    const close = (key: string) => {
      const entry = opened.get(key);
      if (!entry) return;
      entry.closed = true;
      entry.player?.close();
      entry.remote?.close();
      opened.delete(key);
    };
    const measure = new VideoMeasure();

    // The native layer below the page, where the app has one (ADR 0158): the road above it fades
    // out where it shows the video. Without it, and once it failed, the canvas shows the videos.
    const routeLayer = new RouteVideoLayer(
      {
        open: (source) => ctx.call(videoViewOpenService, openRequest(source)),
        samples: (batch) => ctx.call(videoViewSamplesService, batch),
        flush: () => ctx.call(videoViewFlushService, {}),
        timetable: (table) => {
          const box = area.current?.getBoundingClientRect();
          return ctx.call(videoViewTimetableService, {
            sent: hostNow(),
            segments: [...table.segments],
            to: table.to,
            frame: { x: box?.left ?? 0, y: box?.top ?? 0, width: box?.width ?? 0, height: box?.height ?? 0 },
          });
        },
        close: () => ctx.call(videoViewCloseService, {}),
      },
      (reason) => ctx.logger.warn(`The native video layer of "${route.id}" failed: the canvas shows its videos`, reason),
    );
    const stopView = ctx.state.watch(videoViewState, ({ entries }) => routeLayer.view(entries.get('view')));
    // Before any subscription: the bridge hands a new subscriber the latest batch at once.
    let shownDistance = Number.NaN;
    /** The distance a presented state gives, as the frames follow it: else `held` holds. */
    const distanceOf = (shown: ReturnType<typeof presentation.at>, held: number) =>
      shown.status === 'available' && shown.sessionId === session
        ? Math.max(edition?.road?.jump?.to ?? 0, shown.distance - startDistance)
        : Number.isNaN(held)
          ? 0
          : held;
    // With every physics batch the layer gets the video time as far as the presented state is known.
    // So does the road window, the rider's distance.
    const stopBatches = ctx.events.subscribe(physicsStateBatchEvent, ({ payload }) => {
      const newest = payload.samples.at(-1)?.at;
      if (newest === undefined) return;
      const to = newest + PRESENTATION_DEFAULTS.renderDelayMs;
      const held = shownDistance;
      const distanceAt = (time: number) => distanceOf(presentation.at(time), held);
      if (routeLayer.open) routeLayer.timetable(distanceAt, Math.min(hostNow(), to), to);
      roadWindow.timetable(distanceAt, Math.min(hostNow(), to), to);
      const box = area.current?.getBoundingClientRect();
      godotView.timetable(distanceAt, Math.min(hostNow(), to), to, {
        x: box?.left ?? 0,
        y: box?.top ?? 0,
        width: box?.width ?? 0,
        height: box?.height ?? 0,
      });
    });
    let nativeSaid = false;
    let outputSaid = '';
    /** Whether the layer showed the video in the last frame: the canvas then takes over at once. */
    let layerShown = false;

    let shownVideo = '';
    let hint = '';
    let active: string | undefined;
    let done = false;
    /** The piece whose frame the videos' canvas holds, and since when (ms) it is seen. */
    let drawnFor: VideoWindow | undefined;
    let drawn: VideoFrame | undefined;
    let cutSince: number | undefined;
    const show = (distance: number, time: number, speed: number) => {
      const element = area.current;
      const videos = placed.current;
      const now = shownAt(videos, distance);
      const key = now.showing === 'video' ? now.window.placed.stretch.offer
        : route.stretches.find(({ from, to }) => distance >= from && distance < to)?.offer;
      if (key !== active) {
        active = key;
        setVideoKey(key);
      }
      const said = now.showing === 'video' ? `video ${now.window.placed.stretch.offer} ${now.time.toFixed(1)}` : 'road';
      if (element && said !== shownVideo) {
        shownVideo = said;
        element.setAttribute('data-showing', now.showing);
        if (now.showing === 'video') {
          element.setAttribute('data-video', now.window.placed.stretch.offer);
          element.setAttribute('data-video-time', now.time.toFixed(1));
        } else {
          element.removeAttribute('data-video');
          element.removeAttribute('data-video-time');
        }
      }
      const ahead = now.showing === 'road' ? nextVideoIn(videos, distance) : undefined;
      const missing = route.clock?.segments.find(
        (p) => p.kind === 'road' && distance >= p.from_m && distance < p.to_m,
      );
      if (route.clock) {
        const next = missing && videos.find((v) => v.piece.from === missing.to_m);
        const player = next && opened.get(next.key);
        const ready = player?.primed && !player.failed && !player.player?.error;
        const road = edition?.road;
        const canSkip =
          running && ready && missing && road?.gaps.some(([a, b]) => a === missing.from_m && b === missing.to_m);
        const metres = missing ? Math.ceil(missing.to_m - distance) : 0;
        const skip = canSkip
          ? () => {
              if (!running || !session || !road || !missing || player?.failed || player?.player?.error) return;
              ctx.events.publish(activityWorldRequestedEvent, {
                skip: {
                  route: route.id,
                  revision: road.revision,
                  sessionId: session,
                  to: missing.to_m,
                  gradients: Array.from({ length: 21 }, (_, i) => gradientAt(track, missing.to_m + i)),
                },
              });
            }
          : undefined;
        const following = !!next && !player?.failed && !player?.player?.error;
        setGap((prev) =>
          !missing
            ? undefined
            : prev?.metres === metres &&
                prev.end === missing.to_m &&
                prev.following === following &&
                !!prev.skip === !!skip
              ? prev
              : { metres, end: missing.to_m, following, skip },
        );
      }
      const tenths = ahead === undefined ? undefined : Math.max(0.1, Math.round(ahead / 100) / 10);
      const next: Hint | undefined =
        tenths !== undefined
          ? { kind: 'next', km: tenths }
          : now.showing === 'video' && videoEndsIn(videos, distance) !== undefined
            ? { kind: 'ends' }
            : undefined;
      const nextSaid = next ? `${next.kind} ${next.kind === 'next' ? next.km : ''}` : '';
      if (nextSaid !== hint) {
        hint = nextSaid;
        setHintShown(next);
      }

      let visible = false;
      let onLayer = false;
      if (decodes) {
        const wanted = videosToOpen(videos, distance, speed, missing?.to_m);
        const keys = new Set(wanted.map(({ key }) => key));
        // The reader of the piece the layer is fed stays open while it is.
        for (const key of [...opened.keys()]) if (!keys.has(key) && key !== routeLayer.piece) close(key);
        for (const window of wanted) if (!opened.has(window.key)) open(window);
        // Opening the reader alone does not decode a frame. Prime only the next piece.
        const upcoming = wanted.find((w) => w.piece.from > distance);
        const warming = upcoming && opened.get(upcoming.key);
        if (warming?.player && !warming.failed && !warming.primed) {
          warming.primed = !!warming.player.frameAt(warming.window.piece.timeFrom);
        }
        const output = routeLayer.frame(videos, distance, speed, time, (window) => {
          const entry = opened.get(window.key);
          return entry?.player && !entry.failed ? entry.remote : undefined;
        });
        onLayer = output.layer;
        if (routeLayer.open !== nativeSaid) {
          nativeSaid = routeLayer.open;
          setNative(nativeSaid);
        }
        const target = videoCanvas.current;
        if (now.showing === 'video' && target && output.canvas) {
          const entry = opened.get(now.window.key);
          const picture = entry?.player?.frameAt(now.time);
          if (picture && picture !== drawn) {
            if (target.width !== picture.displayWidth || target.height !== picture.displayHeight) {
              target.width = picture.displayWidth;
              target.height = picture.displayHeight;
            }
            target.getContext('2d')?.drawImage(picture, 0, 0, target.width, target.height);
            drawn = picture;
            drawnFor = now.window;
          }
          // From one video to the next is a hard cut (D5): the last picture holds a moment for the
          // next one's first frame, where the pieces meet and the next one has not failed.
          const meets = drawnFor !== undefined && Math.abs(drawnFor.piece.to - now.window.piece.from) < 1;
          if (drawnFor !== now.window && meets && !entry?.failed) cutSince ??= time;
          else cutSince = undefined;
          visible = drawnFor === now.window || (cutSince !== undefined && time - cutSince < 2000);
          if (entry?.player?.error !== undefined && !entry.failed) {
            entry.failed = true;
            ctx.logger.warn(`The video "${now.window.placed.stretch.offer}" of "${route.id}" stopped: the road shows there`, entry.player.error);
          }
        }
        // Where the layer shows the video the canvas shows nothing; where it hands over at a cut, the
        // canvas holds the picture at once, without a fade.
        const onCanvas = visible && !onLayer;
        if (target) {
          target.style.transition = route.clock || (onCanvas && layerShown) ? 'none' : FADE;
          target.style.opacity = onCanvas ? '1' : '0';
        }
        const said = onLayer ? 'layer' : onCanvas ? 'canvas' : 'road';
        if (element && said !== outputSaid) {
          outputSaid = said;
          element.setAttribute('data-output', said);
        }
        layerShown = onLayer;
        measure.frame(
          distance,
          time,
          now.showing === 'video' ? now.window.key : undefined,
          now.showing === 'video' && (onLayer || drawnFor === now.window),
        );
      }

      if (distance !== shownDistance) {
        shownDistance = distance;
        element?.setAttribute('data-distance', distance.toFixed(2));
      }
      if (!done && distance >= track.length) {
        done = true;
        setFinished(true);
      }
    };
    show(Math.max(0, odometer - startDistance), 0, 0);
    const stopFrames = ctx.frames.onFrame((frame) => {
      const shown = presentation.at(frame.time);
      const ours = shown.status === 'available' && shown.sessionId === session;
      const distance = distanceOf(shown, shownDistance);
      show(distance, frame.time, ours ? shown.speed : 0);
      if (running && ours) turns.current?.(distance,shown.speed,jump);
      if (!ours || shown.distance >= (edition?.road?.jump?.odometer ?? 0)) publisher.frame(shown);
    });
    return () => {
      stopFrames();
      stopWatching();
      stopView();
      stopBatches();
      document.removeEventListener('keydown', onKeyDown);
      stopRoadWindow();
      roadWindow.dispose();
      stopGodot();
      godotView.dispose();
      routeLayer.dispose();
      presentation.dispose();
      for (const key of [...opened.keys()]) close(key);
      const said = describeMeasures(route.id, measure.measures());
      if (said) ctx.logger.info(said);
    };
  }, [ctx, route, placed]);

  // Where the layer is open, the page is transparent down to it; the road above it stays opaque.
  // So is it where Godot shows the road under it (ADR 0166).
  const clear = native || godot.kind === 'shown';
  useEffect(() => (clear && area.current ? seeThrough(area.current) : undefined), [clear]);

  return { area, videoCanvas, finished, hint: hintShown, clear, godot, videoKey, gap, riding, turns };
}

/** What the hint says: how far the next video is, or that the video ends soon (ADRs 0155, 0157). */
type Hint = { readonly kind: 'next'; readonly km: number } | { readonly kind: 'ends' };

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
function RoadTurns({ ctx, route, turns }: {
  ctx: UiContext;
  route: RiddenRoute;
  turns: ReturnType<typeof useRouteWorld>['turns'];
}) {
  const text = useMessages(ctx, messages);
  const { junctions, reversals, usable } = useTurns(ctx, `${ctx.pluginId}/${LANDSCAPE}`, route.id);
  const choice = useRef(new JunctionChoice());
  const last = useRef(0);
  const [card, setCard] = useState<JunctionCard>({phase:'none'});
  const round = useRef<RoundOption | undefined>(undefined);
  const [roundTitle, setTitle] = useState<string>();
  const turnRound = useCallback(() => {
    const target = round.current;
    if (!target) return;
    round.current = undefined;
    setTitle(undefined);
    ctx.events.publish(activityWorldRequestedEvent, {world:{...target.world,entry:target.entry}});
  },[ctx]);
  useEffect(()=>{
    const refresh = () => choice.current.set(junctions, key => usable.get(key), reversals);
    refresh();
    turns.current = (distance, speed, jump) => {
      if (last.current !== jump) {
        last.current = jump;
        choice.current = new JunctionChoice();
        refresh();
      }
      const {card,turn} = choice.current.update(distance,speed);
      setCard(card);
      round.current=turn?undefined:choice.current.round(distance);
      setTitle(round.current?.title);
      if(turn)ctx.events.publish(activityWorldRequestedEvent,{world:{...turn.world,entry:turn.entry}});
    };
    return ()=>{turns.current=undefined};
  },[ctx,turns,junctions,reversals,usable]);
  return <VideoTurnControls card={card} choice={choice.current} title={route.title} text={text}
    onBack={ctx.onBack} roundTitle={roundTitle} onTurn={turnRound} />;
}

function RouteWorld({ ctx, route }: { readonly ctx: UiContext; readonly route: RiddenRoute }) {
  const text = useMessages(ctx, messages);
  const { area, videoCanvas, finished, hint, clear, godot, videoKey, gap, riding, turns } = useRouteWorld(ctx, route);
  const offer = useStateEntries(ctx, routeOfferState).get(videoKey ?? '');
  const language = useLanguage(ctx);
  const notice = streamNotice(offer?.stream && offer.availability.state === 'failed' ? 'interrupted' : offer?.stream?.status, language);
  return (
    <div
      ref={area}
      data-testid="route-world"
      data-route={route.id}
      data-route-title={route.title}
      data-route-length={route.track.length.toFixed(1)}
      role={route.clock ? 'group' : 'img'}
      aria-label={text.road(route.title)}
      style={{ position: 'absolute', inset: 0, background: clear ? 'transparent' : 'rgb(11 18 32)' }}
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
            ? text.videoIn(hint.km.toLocaleString(language, { minimumFractionDigits: 1, maximumFractionDigits: 1 }))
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
