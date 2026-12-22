// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type ActivityState,
  activityStateChangedEvent,
  activityWorldRequestedEvent,
  physicsStateBatchEvent,
  type RouteOffer,
  routeOfferForWorld,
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
import type { UiComponent, UiContext } from '@ridrs/ui-sdk';
import { streamNotice, useLanguage, useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import {
  type JunctionCard,
  JunctionChoice,
  Preloads,
  RIDE_SKIP_STYLE,
  type RoundOption,
  STAY,
  type TurnTarget,
  useTurns,
  VideoTurnControls,
} from '@ridrs/ui-selection/turns';
import {
  canDecode,
  FramePlayer,
  loadDownloadedRoute,
  openRouteVideo,
  parseGpx,
  type RemoteVideo,
  type VideoRoute,
  webCodecsDecoder,
} from '@ridrs/video-playback';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { isPqBt2020 } from './hdr.ts';
import { createHdrRenderer, type HdrRenderer } from './hdr-renderer.ts';
import type { Messages } from './i18n/en.ts';
import { messages } from './i18n/index.ts';
import { NativeVideoFeed } from './native-feed.ts';
import { describePacing, FramePacing } from './pacing.ts';
import { plausibleTrack, type Repair } from './plausible-track.ts';
import { buildVideoTime, VideoClock, type VideoTime } from './playback.ts';
import { RefinedFramePlayer, stretchSource } from './refined-player.ts';
import { routeFilesOf } from './route-files.ts';
import { buildTimetable } from './timetable.ts';
import type { Track } from './track.ts';
import { VideoOutput } from './video-output.ts';
import { WorldPublisher } from './world-publisher.ts';

/** ms between the physics' samples: the timetable asks the video time at each (ADR 0144). */
const PHYSICS_STEP_MS = 10;

/** The page clock as the host has it: epoch ms (`@ridrs/core`'s clock). */
const hostNow = () => performance.timeOrigin + performance.now();

/**
 * Makes `element` and everything round it transparent, so the native layer under the web view
 * shows there (ADR 0144, as for Godot in ADR 0100); gives back what it changed.
 */
function seeThrough(element: HTMLElement): () => void {
  const changed: [HTMLElement, string][] = [];
  for (let at: HTMLElement | null = element; at; at = at.parentElement) {
    changed.push([at, at.style.background]);
    at.style.background = 'transparent';
  }
  return () => {
    for (const [at, background] of changed) {
      at.style.background = background;
    }
  };
}

/** The contribution id of the landscape in the manifest: a ride's world names it. */
const LANDSCAPE = 'landscape';

/** The route of a running, paused or finished ride in this world; none for any other ride. */
function routeOf(ctx: UiContext, state: ActivityState): string | undefined {
  return 'world' in state && state.world?.landscape === `${ctx.pluginId}/${LANDSCAPE}`
    ? state.world.route
    : undefined;
}

/** m along the ride's route where the ride joined it: at a junction (ADR 0169), else its start. */
function entryOf(state: ActivityState): number {
  return 'world' in state ? (state.world?.entry ?? 0) : 0;
}

type Loaded =
  | { readonly status: 'loading' }
  | { readonly status: 'failed'; readonly message: string }
  | {
      readonly status: 'ready';
      readonly route: VideoRoute;
      readonly track: Track;
      readonly videoTime: VideoTime;
      readonly video: RemoteVideo;
    };

type LoadedRoute = {
  route: VideoRoute;
  track: Track;
  repairs: readonly Repair[];
  videoTime: VideoTime;
  video: RemoteVideo;
};

/** The route a rider is about to turn onto, opened ahead (ADR 0169). */
const preloads = new Preloads<LoadedRoute>();

async function loadRoute(
  id: string,
  files: Readonly<Record<string, string>>,
): Promise<LoadedRoute> {
  const route = await loadDownloadedRoute(id, files);
  // Read far ahead and demuxed in a worker: the render thread never waits for the file.
  const [{ track, repairs }, video] = await Promise.all([
    fetch(route.gpxUrl).then(async (response) => plausibleTrack(parseGpx(await response.text()))),
    openRouteVideo(route.videoUrl),
  ]);
  if (!(await canDecode(video))) {
    video.close();
    throw new Error(`This system cannot decode ${video.codec} video`);
  }
  return { route, track, repairs, videoTime: buildVideoTime(track), video };
}

/** What the app state said last about a route's offer; none before its first delivery. */
interface RouteFiles {
  readonly route: string;
  readonly availability: RouteOffer['availability'] | undefined;
}

/**
 * The file URLs of the downloaded offer whose world names the route (ADR 0068): from the app state
 * `route.offer`, read anew only when that offer's key changed, not for another download's
 * progress.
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
      const world = { landscape: `${ctx.pluginId}/${LANDSCAPE}`, route: id };
      const offer = routeOfferForWorld(world, entries.values());
      if (!first && key === offer?.id && (key === undefined || !changed.includes(key))) return;
      first = false;
      key = offer?.id;
      const availability = offer?.availability;
      // A stream health update must not tear down the decoder.
      setFiles((before) => {
        if (
          before?.route === id &&
          before.availability?.state === 'ready' &&
          availability?.state === 'ready' &&
          JSON.stringify(before.availability.files) === JSON.stringify(availability.files)
        )
          return before;
        return { route: id, availability };
      });
    });
  }, [ctx, id]);
  return files;
}

/** The ride's route, once the activity state names one, its track and its video time. */
function useRoute(
  ctx: UiContext,
  text: Messages,
): { readonly id: string | undefined; readonly entry: number; readonly loaded: Loaded } {
  const [id, setId] = useState<string>();
  const [entry, setEntry] = useState(0);
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const routeFiles = useRouteFiles(ctx, id);
  useEffect(
    () =>
      ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
        setId(routeOf(ctx, payload));
        setEntry(entryOf(payload));
      }),
    [ctx],
  );
  useEffect(() => {
    // Not before the app state told about this route's files.
    if (id === undefined || routeFiles?.route !== id) {
      // No ride in this world: nothing opened ahead is needed.
      if (id === undefined) preloads.drop();
      return undefined;
    }
    let current = true;
    let opened: RemoteVideo | undefined;
    // A route that is not ready says why, such as a stream that broke off during the ride (ADR 0178).
    const found = routeFilesOf(routeFiles.availability, text);
    if ('problem' in found) {
      ctx.logger.warn(`Video route "${id}" has no video to show: ${found.problem}`);
      setLoaded({ status: 'failed', message: found.problem });
      return undefined;
    }
    // Keep the landscape mounted across a representation change on the same route.
    setLoaded((last) =>
      last.status === 'ready' && last.route.id === id ? last : { status: 'loading' },
    );
    // A route the rider turns onto was opened ahead; any other opened ahead is not needed.
    (preloads.take(id) ?? loadRoute(id, found.files)).then(
      ({ repairs, ...route }) => {
        opened = route.video;
        if (!current) {
          route.video.close();
          return;
        }
        if (repairs.length > 0) {
          ctx.logger.info(
            `Video route "${id}": ${repairs.length} implausible GPS points repaired`,
            repairs,
          );
        }
        if (route.route.refinementProblem) {
          ctx.logger.warn(
            `Video route "${id}" plays without its refined stretches: ${route.route.refinementProblem}`,
          );
        }
        if (current) {
          setLoaded({ status: 'ready', ...route });
        }
      },
      (error: unknown) => {
        ctx.logger.error(`Video route "${id}" could not be loaded`, error);
        if (current) {
          setLoaded({
            status: 'failed',
            message: error instanceof Error ? error.message : String(error),
          });
        }
      },
    );
    return () => {
      current = false;
      opened?.close();
    };
  }, [ctx, id, routeFiles, text]);
  return { id, entry, loaded };
}

/**
 * The video world is a sensor like the demo landscape (ADR 0044): every frame of the shell's
 * render clock it shows the video frame at the presented distance (ADR 0061) and tells the host
 * the terrain ahead and where the rider is, all from the route's GPX track.
 */
function useVideoWorld(
  ctx: UiContext,
  route: VideoRoute,
  track: Track,
  videoTime: VideoTime,
  video: RemoteVideo,
  entry: number,
  choice: JunctionChoice,
) {
  const canvas = useRef<HTMLCanvasElement>(null);
  /** A canvas of its own: once it has a WebGPU context it can have no 2D one (ADR 0091). */
  const hdrCanvas = useRef<HTMLCanvasElement>(null);
  // A new decoder on the same stretch must keep the original odometer reference.
  const origin = useRef<{ choice: JunctionChoice; distance: number } | undefined>(undefined);
  const [finished, setFinished] = useState(false);
  const [hdr, setHdr] = useState(false);
  const [intro, setIntro] = useState(false);
  /** Whether the native layer under the page shows the video (ADR 0144). */
  const [native, setNative] = useState(false);
  /** The video world's area: where the native layer is placed. */
  const area = useRef<HTMLDivElement>(null);
  /** "Skip intro" of the clock of the current video; a no-op before it exists. */
  const skip = useRef<() => void>(() => {});
  /** The card of the next junction (ADR 0169). */
  const [card, setCard] = useState<JunctionCard>({ phase: 'none' });
  /** The route the rider can turn round onto where they are (ADR 0170), as of the last frame. */
  const round = useRef<RoundOption | undefined>(undefined);
  const [roundTitle, setRoundTitle] = useState<string | undefined>(undefined);

  useEffect(() => {
    const presentation = createPhysicsPresentation(ctx.events);
    const publisher = new WorldPublisher(track, {
      terrain: ({ samples, ...window }) =>
        ctx.events.publish(uiTerrainObservedEvent, { ...window, samples: [...samples] }),
      position: (position) => ctx.events.publish(uiPositionObservedEvent, position),
    });
    // The refined stretches (ADR 0109): in PQ for an HDR video, in SDR for an SDR one.
    const refined = route.refined;
    const player = new RefinedFramePlayer(
      new FramePlayer(video, webCodecsDecoder(video)),
      refined.map((part) => ({
        from: part.from,
        to: part.to,
        open: async () => {
          const stretch = await openRouteVideo(part.url);
          if (!(await canDecode(stretch))) {
            stretch.close();
            throw new Error(`This system cannot decode ${stretch.codec} video`);
          }
          const stretchPlayer = new FramePlayer(
            stretchSource(stretch, part.from, video.colour),
            webCodecsDecoder(stretch),
          );
          // The stretch's worker ends with its player.
          const closePlayer = stretchPlayer.close.bind(stretchPlayer);
          stretchPlayer.close = () => {
            closePlayer();
            stretch.close();
          };
          return stretchPlayer;
        },
      })),
    );
    /** How many different frames were drawn: the rider's frames per second over time (plan phase 2). */
    let framesShown = 0;
    /** How evenly the frames came and where the picture lagged the rider, logged every minute (plan video-streaming, phase 2). */
    const pacing = new FramePacing();
    let pacingFrom: number | undefined;
    let restartsLogged = 0;
    const logPacing = () => {
      if (output.output === 'layer') {
        ctx.logger.info(
          `Video "${route.id}": the native layer showed ${layerFrames - layerFramesLogged} frames`,
        );
        layerFramesLogged = layerFrames;
        return;
      }
      const summary = pacing.take();
      if (summary) {
        const restarts = player.restarts - restartsLogged;
        restartsLogged = player.restarts;
        const ahead = (video.readAhead.bytesAhead / 2 ** 20).toFixed(0);
        ctx.logger.info(
          `Video "${route.id}" over ${summary.seconds.toFixed(0)} s: ${describePacing(summary)}, ${restarts} restarts, ${ahead} MB read ahead`,
        );
      }
    };
    const clock = new VideoClock(videoTime, (route.startFrame - 1) / route.framerate);
    skip.current = () => {
      clock.skip();
      setIntro(false);
    };
    /** The presented distance of this ride; undefined before its first presented state. */
    let distance: number | undefined;
    let drawn: VideoFrame | undefined;
    let drawnTime: number | undefined;
    let disposed = false;
    // An HDR video is shown on the HDR canvas when the platform has one, else on the 2D canvas.
    let renderer: HdrRenderer | undefined;
    const leaveHdr = (why: string) => {
      renderer?.destroy();
      renderer = undefined;
      drawn = undefined;
      setHdr(false);
      ctx.logger.info(`The video of "${route.id}" is shown in SDR: ${why}`);
    };
    if (isPqBt2020(video.colour) && hdrCanvas.current) {
      createHdrRenderer(hdrCanvas.current, video.colour).then(
        (created) => {
          if (disposed) {
            created?.destroy();
          } else if (created) {
            renderer = created;
            drawn = undefined;
            setHdr(true);
          } else {
            leaveHdr('this system has no HDR canvas');
          }
        },
        (error: unknown) => {
          if (!disposed) {
            leaveHdr(String(error));
          }
        },
      );
    }
    let session: string | undefined;
    const stopWatching = ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
      publisher.rideState(payload);
      session = 'sessionId' in payload ? payload.sessionId : undefined;
    });
    const initial = presentation.at(Number.MAX_SAFE_INTEGER);
    const odometer =
      initial.status === 'available' && initial.sessionId === session ? initial.distance : 0;
    // The odometer at the route's 0 m: a route joined at a junction lies `entry` m behind it.
    if (origin.current?.choice !== choice) origin.current = { choice, distance: odometer - entry };
    const startDistance = origin.current.distance;
    publisher.mount(startDistance, odometer);

    /** The distance from the route's start a presented state gives, as the canvas follows it: else `held` holds. */
    const routeDistanceOf = (
      shown: ReturnType<typeof presentation.at>,
      held: number | undefined,
    ) => {
      const at =
        shown.status === 'available' && shown.sessionId === session ? shown.distance : held;
      return at === undefined ? undefined : Math.max(0, at - startDistance);
    };

    // The native layer below the page, where the app has one (ADR 0144). A route with refined
    // stretches stays in the canvas: switching sources in the layer is not built yet.
    let feed: NativeVideoFeed | undefined;
    let opened = false;
    let layerFrames = 0;
    let layerFramesLogged = 0;
    const output = new VideoOutput((reason) => {
      ctx.logger.warn(
        `The native video layer of "${route.id}" failed; the canvas shows the video`,
        reason,
      );
      feed?.close();
      feed = undefined;
      void ctx.call(videoViewCloseService, {}).catch(() => undefined);
      drawn = undefined;
      setNative(false);
    });
    const layerFailed = (error: unknown) =>
      output.view({ status: 'failed', reason: String(error) });
    const stopView = ctx.state.watch(videoViewState, ({ entries }) => {
      const view = entries.get('view');
      if (view?.status === 'idle' && !opened && refined.length === 0) {
        opened = true;
        ctx
          .call(videoViewOpenService, {
            codec: video.codec,
            width: video.width,
            height: video.height,
            ...(video.description ? { description: video.description } : {}),
            ...(video.colour ? { colour: video.colour } : {}),
            ...(video.mastering ? { mastering: video.mastering } : {}),
            ...(video.contentLight ? { contentLight: video.contentLight } : {}),
          })
          .then(() => {
            if (!disposed) {
              feed = new NativeVideoFeed(video, {
                samples: (batch) =>
                  void ctx.call(videoViewSamplesService, batch).catch(layerFailed),
                flush: () => void ctx.call(videoViewFlushService, {}).catch(layerFailed),
              });
            }
          }, layerFailed);
      }
      if (view?.status === 'shown') {
        layerFrames = view.frames;
      }
      output.view(view);
      setNative(output.output === 'layer');
    });
    // With every physics batch the layer gets the video time as far as the presented state is known.
    const stopBatches = ctx.events.subscribe(physicsStateBatchEvent, ({ payload }) => {
      const newest = payload.samples.at(-1)?.at;
      const element = area.current;
      if (!feed || newest === undefined || !element) {
        return;
      }
      const sent = hostNow();
      const to = newest + PRESENTATION_DEFAULTS.renderDelayMs;
      const held = distance;
      const table = buildTimetable(
        (time) => clock.peek(time, routeDistanceOf(presentation.at(time), held)),
        Math.min(sent, to),
        to,
        PHYSICS_STEP_MS,
      );
      const box = element.getBoundingClientRect();
      void ctx
        .call(videoViewTimetableService, {
          sent,
          segments: [...table.segments],
          to: table.to,
          frame: { x: box.left, y: box.top, width: box.width, height: box.height },
        })
        .catch(layerFailed);
    });

    const stopFrames = ctx.frames.onFrame((frame) => {
      const shown = presentation.at(frame.time);
      publisher.frame(shown);
      // Before the ride's first state, and while none is presented, the last distance holds.
      if (shown.status === 'available' && shown.sessionId === session) {
        distance = shown.distance;
      }
      const routeDistance =
        distance === undefined ? undefined : Math.max(0, distance - startDistance);
      // A route later in its video plays up to its start until the rider rolls (VideoClock).
      const time = clock.at(frame.time, routeDistance);
      setIntro(clock.intro);
      // The layer is fed while it starts and while it shows the video; the canvas draws meanwhile.
      feed?.show(time);
      const onLayer = output.output === 'layer';
      const picture = onLayer ? undefined : player.frameAt(time);
      // A drawn frame may be closed by now: its time is kept apart.
      const shownTime = picture?.timestamp ?? drawnTime;
      if (!onLayer) {
        pacing.frame(
          frame.time,
          time,
          shownTime === undefined ? undefined : shownTime / 1e6,
          !clock.intro &&
            (routeDistance ?? 0) > 0 &&
            shown.status === 'available' &&
            shown.speed > 0,
        );
      }
      pacingFrom ??= frame.time;
      if (frame.time - pacingFrom >= 60_000) {
        pacingFrom = frame.time;
        logPacing();
      }
      const element = renderer ? hdrCanvas.current : canvas.current;
      if (picture && picture !== drawn && element) {
        const result = renderer ? renderer.draw(picture) : undefined;
        if (result === 'unsupported') {
          leaveHdr(`decoded frames are ${picture.format}`);
        } else if (result !== 'busy') {
          // A frame the HDR canvas could not take yet is offered again next render frame.
          if (!result) {
            element.getContext('2d')?.drawImage(picture, 0, 0, element.width, element.height);
          }
          drawn = picture;
          drawnTime = picture.timestamp;
          framesShown += 1;
          element.dataset.frameTime = (picture.timestamp / 1e6).toFixed(3);
          element.dataset.framesShown = String(framesShown);
        }
      }
      if (element) {
        element.dataset.distance = (routeDistance ?? 0).toFixed(2);
        element.dataset.time = time.toFixed(3);
        element.dataset.restarts = String(player.restarts);
        element.dataset.readAhead = String(video.readAhead.bytesAhead);
        element.dataset.output = output.output;
      }
      for (const keyframe of player.takeSkipped()) {
        ctx.logger.warn(
          `The video of "${route.id}" cannot be decoded from ${keyframe.toFixed(3)} s to its next keyframe; it plays on from there`,
        );
      }
      for (const { index, reason } of player.takeFailures()) {
        const part = refined[index];
        ctx.logger.warn(
          `The refined stretch ${part?.from}–${part?.to} s of "${route.id}" is left out; the video plays there`,
          reason,
        );
      }
      if (player.error !== undefined && element?.dataset.failed === undefined && element) {
        element.dataset.failed = String(player.error);
        ctx.logger.error(`The video of "${route.id}" stopped`, player.error);
      }
      setFinished((routeDistance ?? 0) >= track.length);
      // The junction ahead, and the turn when the rider passed one with another way chosen.
      if (
        routeDistance !== undefined &&
        shown.status === 'available' &&
        shown.sessionId === session
      ) {
        const hadCard = choice.card.phase !== 'none';
        const { card: next, turn } = choice.update(routeDistance, shown.speed);
        setCard(next);
        round.current = turn ? undefined : choice.round(routeDistance);
        setRoundTitle(round.current?.title);
        if (hadCard && !turn && next.phase === 'none') preloads.drop();
        if (turn) {
          ctx.logger.info(
            `The ride turns onto "${turn.title}" at ${routeDistance.toFixed(0)} m, joining it at ${turn.entry.toFixed(0)} m`,
          );
          ctx.events.publish(activityWorldRequestedEvent, {
            world: { ...turn.world, entry: turn.entry },
          });
        }
      }
    });
    return () => {
      disposed = true;
      logPacing();
      skip.current = () => {};
      stopFrames();
      stopWatching();
      stopView();
      stopBatches();
      feed?.close();
      if (opened) {
        void ctx.call(videoViewCloseService, {}).catch(() => undefined);
      }
      presentation.dispose();
      player.close();
      renderer?.destroy();
    };
  }, [ctx, route, track, videoTime, video, entry, choice]);

  // Where the layer shows the video, the page is transparent down to it.
  useEffect(() => (native && area.current ? seeThrough(area.current) : undefined), [native]);

  /** Turns the ride round onto the route running this road the other way, where the rider is. */
  const turnRound = useCallback(() => {
    const onto = round.current;
    if (!onto) return;
    round.current = undefined;
    setRoundTitle(undefined);
    ctx.logger.info(
      `The ride turns round onto "${onto.title}", joining it at ${onto.entry.toFixed(0)} m`,
    );
    ctx.events.publish(activityWorldRequestedEvent, {
      world: { ...onto.world, entry: onto.entry },
    });
  }, [ctx]);

  return {
    area,
    canvas,
    hdrCanvas,
    hdr,
    native,
    finished,
    intro,
    card,
    roundTitle,
    turnRound,
    skipIntro: () => skip.current(),
  };
}

const OVERLAY = {
  position: 'absolute',
  left: '50%',
  transform: 'translateX(-50%)',
  padding: '8px 16px',
  borderRadius: 'var(--ridrs-radius)',
  background: 'rgb(11 18 32 / .7)',
  color: 'var(--ridrs-text)',
  font: '500 16px var(--ridrs-font-text)',
  pointerEvents: 'none',
} as const;

function VideoWorld({
  ctx,
  route,
  track,
  videoTime,
  video,
  entry,
  choice,
  targets,
}: {
  readonly ctx: UiContext;
  readonly route: VideoRoute;
  readonly track: Track;
  readonly videoTime: VideoTime;
  readonly video: RemoteVideo;
  readonly entry: number;
  readonly choice: JunctionChoice;
  readonly targets: ReadonlyMap<string, TurnTarget>;
}) {
  const text = useMessages(ctx, messages);
  const notice = streamNotice(
    useStateEntries(ctx, routeOfferState).get(route.id)?.stream?.status,
    useLanguage(ctx),
  );
  const {
    area,
    canvas,
    hdrCanvas,
    hdr,
    native,
    finished,
    intro,
    card,
    roundTitle,
    turnRound,
    skipIntro,
  } = useVideoWorld(ctx, route, track, videoTime, video, entry, choice);
  // Keep the selected video open until the route change takes it. A pass, dismissal
  // or backward jump without a turn closes it in the frame that clears the choice.
  const chosen = card.phase === 'none' ? undefined : card.chosen;
  useEffect(() => {
    if (chosen === undefined) return;
    const target = chosen === STAY ? undefined : targets.get(chosen);
    const id = target?.world.route;
    if (!target || id === undefined || target.world.road) preloads.drop();
    else preloads.open(id, () => loadRoute(id, target.files));
  }, [chosen, targets]);

  const shown = {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    objectFit: 'cover',
  } as const;
  return (
    <div
      ref={area}
      data-testid="video-world"
      data-route={route.id}
      data-output={native ? 'layer' : 'canvas'}
      style={{ position: 'absolute', inset: 0, background: native ? 'transparent' : '#000' }}
    >
      <canvas
        ref={canvas}
        data-testid={hdr ? undefined : 'route-video'}
        width={video.width}
        height={video.height}
        style={{ ...shown, display: hdr || native ? 'none' : 'block' }}
      />
      <canvas
        ref={hdrCanvas}
        data-testid={hdr ? 'route-video' : undefined}
        data-dynamic-range={hdr ? 'high' : undefined}
        width={video.width}
        height={video.height}
        style={{ ...shown, display: hdr && !native ? 'block' : 'none' }}
      />
      {notice && !finished ? (
        <div role="status" style={{ ...OVERLAY, top: 16 }}>
          {notice}
        </div>
      ) : null}
      {intro ? (
        <button
          type="button"
          data-ride-controls="bottom-left"
          className="vw-skip-intro"
          data-testid="skip-intro"
          style={{ ...RIDE_SKIP_STYLE, position: 'absolute', left: 16, bottom: 16 }}
          onClick={skipIntro}
        >
          {text.skipIntro}
        </button>
      ) : null}
      {finished ? (
        <div data-testid="route-finished" style={{ ...OVERLAY, top: '40%', fontSize: 32 }}>
          {text.complete}
        </div>
      ) : null}
      {!intro && (
        <VideoTurnControls
          card={card}
          choice={choice}
          title={route.title}
          text={text}
          onBack={ctx.onBack}
          roundTitle={roundTitle}
          onTurn={turnRound}
        />
      )}
    </div>
  );
}

function VideoLandscapeView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const { id, entry, loaded } = useRoute(ctx, text);
  const { junctions, reversals, usable } = useTurns(ctx, `${ctx.pluginId}/${LANDSCAPE}`, id);
  // A choice per route and entry: a route turned onto, or turned round onto itself further along
  // (ADR 0171), starts with the junctions ahead of the entry, none of them passed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: one per route and entry
  const choice = useMemo(() => new JunctionChoice(), [id, entry]);
  useEffect(
    () => choice.set(junctions, (offer) => usable.get(offer), reversals),
    [choice, junctions, usable, reversals],
  );
  // Another world's ride, or a free ride: this landscape shows and tells nothing.
  if (id === undefined) {
    return null;
  }
  if (loaded.status !== 'ready' || loaded.route.id !== id) {
    return (
      <div
        data-testid="video-world"
        data-status={loaded.status === 'failed' ? 'failed' : 'loading'}
        style={{
          position: 'absolute',
          inset: 0,
          display: 'grid',
          placeItems: 'center',
          background: 'var(--ridrs-bg)',
          color: 'var(--ridrs-text-muted)',
        }}
      >
        {loaded.status === 'failed' ? text.cannotShow(loaded.message) : text.loading}
      </div>
    );
  }
  return (
    <VideoWorld
      ctx={ctx}
      route={loaded.route}
      track={loaded.track}
      videoTime={loaded.videoTime}
      video={loaded.video}
      entry={entry}
      choice={choice}
      targets={usable}
    />
  );
}

export const VideoLandscape: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<VideoLandscapeView ctx={ctx} />);
  return () => root.unmount();
};
