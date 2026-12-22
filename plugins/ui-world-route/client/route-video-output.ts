// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  videoViewCloseService,
  videoViewFlushService,
  videoViewOpenService,
  videoViewSamplesService,
  videoViewState,
  videoViewTimetableService,
} from '@ridrs/contracts';
import type { UiContext } from '@ridrs/ui-sdk';
import {
  canDecode,
  FramePlayer,
  openRouteVideo,
  type RemoteVideo,
  type VideoSource,
  webCodecsDecoder,
} from '@ridrs/video-playback';
import type { RefObject } from 'react';
import { canvasCut, FADE, type RiddenRoute, type RouteFrame } from './route-frame.ts';
import { RouteVideoLayer } from './route-layer.ts';
import { describeMeasures, VideoMeasure, type VideoWindow } from './route-videos.ts';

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
/** A piece of a video opened: read ahead in its worker and decoded for the render clock. */
interface OpenVideo {
  readonly window: VideoWindow;
  remote?: RemoteVideo;
  player?: FramePlayer<VideoFrame>;
  primed?: boolean;
  failed?: boolean;
  closed?: boolean;
}

export function createVideoOutput(
  ctx: UiContext,
  route: RiddenRoute,
  area: RefObject<HTMLDivElement | null>,
  videoCanvas: RefObject<HTMLCanvasElement | null>,
  setNative: (open: boolean) => void,
) {
  let visiblePiece: string | undefined;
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
        if (!(await canDecode(remote)))
          throw new Error(`This system cannot decode ${remote.codec} video`);
        if (!entry.closed) entry.player = new FramePlayer(remote, webCodecsDecoder(remote));
      })
      .catch((error: unknown) => {
        if (entry.closed) return;
        entry.failed = true;
        entry.remote?.close();
        ctx.logger.warn(
          `The video "${video.stretch.offer}" of "${route.id}" cannot be played: the road shows there`,
          error,
        );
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
  const routeLayer: RouteVideoLayer = new RouteVideoLayer(
    {
      open: (source) => ctx.call(videoViewOpenService, openRequest(source)),
      samples: (batch) => ctx.call(videoViewSamplesService, batch),
      flush: () => ctx.call(videoViewFlushService, {}),
      timetable: (table) => {
        // A preloaded video must not cover the road while its decoder warms up.
        const box =
          visiblePiece !== undefined && visiblePiece === routeLayer.piece
            ? area.current?.getBoundingClientRect()
            : undefined;
        return ctx.call(videoViewTimetableService, {
          sent: performance.timeOrigin + performance.now(),
          segments: [...table.segments],
          to: table.to,
          frame: {
            x: box?.left ?? 0,
            y: box?.top ?? 0,
            width: box?.width ?? 0,
            height: box?.height ?? 0,
          },
        });
      },
      close: () => ctx.call(videoViewCloseService, {}),
    },
    (reason) =>
      ctx.logger.warn(
        `The native video layer of "${route.id}" failed: the canvas shows its videos`,
        reason,
      ),
  );
  const stopView = ctx.state.watch(videoViewState, ({ entries }) =>
    routeLayer.view(entries.get('view')),
  );
  let nativeSaid = false;
  let outputSaid = '';
  /** Whether the layer showed the video in the last frame: the canvas then takes over at once. */
  let layerShown = false;

  /** The piece whose frame the videos' canvas holds, and since when (ms) it is seen. */
  let drawnFor: VideoWindow | undefined;
  let drawn: VideoFrame | undefined;
  let cutSince: number | undefined;

  function draw({ now, videos, wanted, distance, speed }: RouteFrame, time: number) {
    const element = area.current;
    let visible = false;
    let onLayer = false;
    if (decodes) {
      const keys = new Set(wanted.map(({ key }) => key));
      // The reader of the piece the layer is fed stays open while it is.
      for (const key of [...opened.keys()])
        if (!keys.has(key) && key !== routeLayer.piece) close(key);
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

      const piece = now.showing === 'video' ? now.window.key : undefined;
      if (piece !== visiblePiece) {
        visiblePiece = piece;
        // Place or hide the layer even if playback pauses before the next physics batch.
        const at = performance.timeOrigin + performance.now();
        routeLayer.timetable(() => distance, at, at);
      }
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

        const cut = canvasCut(drawnFor, now.window, !!entry?.failed, cutSince, time);
        cutSince = cut.since;
        visible = cut.visible;
        if (entry?.player?.error !== undefined && !entry.failed) {
          entry.failed = true;
          ctx.logger.warn(
            `The video "${now.window.placed.stretch.offer}" of "${route.id}" stopped: the road shows there`,
            entry.player.error,
          );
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
  }
  return {
    draw,
    timetable: (distanceAt: (time: number) => number, from: number, to: number) =>
      routeLayer.timetable(distanceAt, from, to),
    availability(key: string) {
      const entry = opened.get(key);
      if (entry?.failed || entry?.player?.error) return 'failed';
      return entry?.primed ? 'ready' : 'loading';
    },
    dispose() {
      stopView();
      routeLayer.dispose();
      for (const key of [...opened.keys()]) close(key);
      const said = describeMeasures(route.id, measure.measures());
      if (said) ctx.logger.info(said);
    },
  };
}
