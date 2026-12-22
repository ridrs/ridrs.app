// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type MusicCue,
  musicSongState,
  musicSongTimingService,
  uiMusicObservedEvent,
} from '@ridrs/contracts';
import type { UiContext } from '@ridrs/ui-sdk';
import { useStateEntries } from '@ridrs/ui-sdk/react';
import type { TimelineMusic, TimelineSegment } from '@ridrs/workout';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { cueAt, songAt, workoutSeconds } from './model.ts';

/** A song begins in the middle (a continued ride) when it should be further in than this, in s. */
const DRIFT_SEEK = 1.5;
/** The cues where an interval of the song starts. */
const INTERVALS = new Set<MusicCue['kind']>(['work', 'recovery', 'cooldown']);
/** s before an interval starts from which the song says when it will. */
const FORECAST_SECONDS = 3;

/**
 * The YouTube player's smallest viewport: YouTube asks for at least 200 × 200 px (IFrame Player
 * API, "Requirements"). A 16:9 player 200 px high is 356 px wide.
 */
export const YOUTUBE_MINI = { width: 356, height: 200 } as const;

export interface MusicClock {
  readonly stepStartedAt?: number;
  readonly pausedAt?: number;
  readonly pausedMs: number;
}

/**
 * Plays the songs of a workout's tabatas in sync with it (rendering reads, never drives): the
 * MP3 on the device where there is one, else YouTube's player as a small overlay. A song starts
 * its lead-in before its tabata; it pauses with the ride and with a halt of the workout, and is
 * put back in place when it drifts, e.g. after the rider skipped a step.
 */
export function SongPlayer({
  ctx,
  music,
  segments,
  stepIndex,
  clock,
  stopped,
}: {
  readonly ctx: UiContext;
  readonly music: readonly TimelineMusic[];
  readonly segments: readonly TimelineSegment[];
  readonly stepIndex: number | undefined;
  readonly clock: RefObject<MusicClock>;
  readonly stopped: boolean;
}) {
  const songs = useStateEntries(ctx, musicSongState);
  const [index, setIndex] = useState<number>();
  const [cue, setCue] = useState<MusicCue>();
  const [cues, setCues] = useState<ReadonlyMap<string, readonly MusicCue[]>>(new Map());
  const audio = useRef<HTMLAudioElement>(null);
  const placed = useRef(false);
  const told = useRef(Number.NEGATIVE_INFINITY);
  const youtube = useRef<YouTubeControl>(undefined);
  const latest = useRef({ music, segments, stepIndex, stopped, cues });
  latest.current = { music, segments, stepIndex, stopped, cues };

  // The texts each song says, from its timeline in the catalog of ridrs Workouts.
  useEffect(() => {
    let live = true;
    for (const { music: song } of music) {
      ctx
        .call(musicSongTimingService, { key: song.videoId })
        .then(({ cues: said }) => {
          if (live) setCues((was) => new Map(was).set(song.videoId, said));
        })
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
  }, [ctx, music]);

  const song = index === undefined ? undefined : music[index];
  const local = song ? songs.get(song.music.videoId)?.audio : undefined;
  const url = local?.state === 'ready' ? local.url : undefined;

  useEffect(
    () =>
      ctx.frames.onFrame(({ time }) => {
        const now = latest.current;
        const { stepStartedAt, pausedAt, pausedMs } = clock.current;
        const segment = now.stepIndex === undefined ? undefined : now.segments[now.stepIndex];
        const moment =
          segment && stepStartedAt !== undefined
            ? songAt(
                now.music,
                workoutSeconds({
                  stepStartSeconds: segment.startSeconds,
                  now: time,
                  stepStartedAt,
                  pausedAt,
                  pausedMs,
                }),
              )
            : undefined;
        setIndex(moment?.index);
        const play = moment?.playing === true && !now.stopped;
        const position = Math.max(0, moment?.position ?? 0);
        const element = audio.current;
        if (element) {
          if (!play) {
            if (!element.paused) element.pause();
          } else {
            // The music leads: the song is never pulled or pushed. Only a song that begins in
            // the middle (a continued ride) is placed once, once its MP3 can be sought.
            if (element.readyState < HTMLMediaElement.HAVE_METADATA) return;
            if (!placed.current && element.currentTime === 0 && position > DRIFT_SEEK)
              element.currentTime = position;
            placed.current = true;
            if (element.paused) element.play().catch(() => undefined);
          }
        }
        youtube.current?.follow(play, position);
        const song = moment ? now.music[moment.index] : undefined;
        const said = song ? now.cues.get(song.music.videoId) : undefined;
        // The song's own time: the MP3's, or what YouTube's player reports.
        const heard =
          element && play
            ? element.currentTime
            : play
              ? (youtube.current?.time() ?? position)
              : position;
        // The forecast: when the song will reach the start of its next interval, on the ride's
        // clock, said again every 500 ms during its last 3 s so the workout begins it then.
        const next =
          song && said && play
            ? said.find((cue) => INTERVALS.has(cue.kind) && cue.startSeconds > heard)
            : undefined;
        if (
          song &&
          next &&
          next.startSeconds - heard <= FORECAST_SECONDS &&
          time - told.current >= 500
        ) {
          told.current = time;
          ctx.events.publish(uiMusicObservedEvent, {
            videoId: song.music.videoId,
            seconds: next.startSeconds,
            at: Math.round(time + (next.startSeconds - heard) * 1000),
          });
        }
        setCue(said && moment?.playing ? cueAt(said, heard) : undefined);
      }),
    [ctx, clock],
  );

  if (!song) return null;
  return (
    <>
      <style>{CUE_CSS}</style>
      {url ? (
        <audio ref={audio} src={url} preload="auto" data-testid="workout-music-audio" />
      ) : (
        <YouTubeMini
          key={song.music.videoId}
          videoId={song.music.videoId}
          title={song.music.title ?? 'YouTube'}
          control={youtube}
        />
      )}
      <div className="ms-cue" data-testid="music-cue" role="status" aria-live="polite">
        {cue ? (
          <span
            key={`${cue.startSeconds}:${cue.text}`}
            className="ms-cue-text"
            data-kind={cue.kind}
          >
            {cue.text}
          </span>
        ) : null}
      </div>
    </>
  );
}

/**
 * The song's texts as ridrs Workouts shows them: big and centred, popping in (scale 1.3 → 1 in
 * 0.25 s); counts and GO / REST / DONE largest, the coach's shouts smaller in capitals.
 */
const CUE_CSS = `
.ms-cue { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
  pointer-events: none; text-align: center; padding: 0 16px; }
.ms-cue-text { display: block; max-width: min(90%, 1100px);
  font-family: var(--ridrs-font-display, var(--ridrs-font-text)); font-style: italic; font-weight: 700;
  font-size: clamp(96px, 16vw, 240px); line-height: 1; color: #fff;
  text-shadow: 0 4px 24px rgb(0 0 0 / .55), 0 0 2px rgb(0 0 0 / .6);
  animation: ms-pop .25s ease-out; }
.ms-cue-text[data-kind="work"] { color: var(--ridrs-accent, #ccff00); }
.ms-cue-text[data-kind="recovery"] { color: #59a6cf; }
.ms-cue-text[data-kind="cooldown"] { color: #0ffae3; }
.ms-cue-text[data-kind="intro"], .ms-cue-text[data-kind="round"], .ms-cue-text[data-kind="callout"] {
  font-size: clamp(44px, 6vw, 96px); line-height: 1.1; text-transform: uppercase; letter-spacing: .02em; text-wrap: balance; }
.ms-cue-text[data-kind="intro"], .ms-cue-text[data-kind="round"] { color: #0ffae3; }
.ms-cue-text[data-kind="callout"] { color: #f68c14; }
@keyframes ms-pop { from { transform: scale(1.3); opacity: .4; } }
@media (prefers-reduced-motion: reduce) { .ms-cue-text { animation: none; } }
`;

interface YouTubeControl {
  follow(play: boolean, position: number): void;
  /** s into the song as the player last reported it, run on since; none before a report. */
  time(): number | undefined;
}

/**
 * YouTube's embedded player, steered through its postMessage protocol (no script of YouTube's
 * runs in the app): `seekTo`, `playVideo`, `pauseVideo`, and its `infoDelivery` with the time.
 */
function YouTubeMini({
  videoId,
  title,
  control,
}: {
  readonly videoId: string;
  readonly title: string;
  readonly control: RefObject<YouTubeControl | undefined>;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const target = frame.current;
    if (!target) return;
    const origin = 'https://www.youtube-nocookie.com';
    let ready = false;
    let reported: { time: number; at: number } | undefined;
    let playing = false;
    let placed = false;
    const send = (func: string, args: unknown[] = []) =>
      target.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), origin);
    const listen = () =>
      target.contentWindow?.postMessage(
        JSON.stringify({ event: 'listening', id: videoId }),
        origin,
      );
    const heard = (event: MessageEvent) => {
      if (event.source !== target.contentWindow || typeof event.data !== 'string') return;
      try {
        const data = JSON.parse(event.data) as { event?: string; info?: { currentTime?: number } };
        if (data.event === 'onReady' || data.event === 'initialDelivery') ready = true;
        if (typeof data.info?.currentTime === 'number')
          reported = { time: data.info.currentTime, at: performance.now() };
      } catch {
        // Not a message of the player.
      }
    };
    window.addEventListener('message', heard);
    target.addEventListener('load', listen);
    control.current = {
      follow(play, position) {
        if (!ready) {
          listen();
          return;
        }
        if (!play) {
          if (playing) send('pauseVideo');
          playing = false;
          return;
        }
        // The music leads: placed once where it begins in the middle, then never pulled or pushed.
        if (!placed) {
          if (position > DRIFT_SEEK) send('seekTo', [position, true]);
          placed = true;
        }
        if (!playing) send('playVideo');
        playing = true;
      },
      time() {
        return reported
          ? reported.time + (playing ? (performance.now() - reported.at) / 1000 : 0)
          : undefined;
      },
    };
    return () => {
      window.removeEventListener('message', heard);
      target.removeEventListener('load', listen);
      control.current = undefined;
    };
  }, [videoId, control]);

  const params = new URLSearchParams({
    enablejsapi: '1',
    controls: '0',
    disablekb: '1',
    playsinline: '1',
    rel: '0',
    origin: window.location.origin,
  });
  return (
    <iframe
      ref={frame}
      data-testid="workout-music-youtube"
      title={title}
      src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?${params}`}
      allow="autoplay; encrypted-media"
      referrerPolicy="strict-origin-when-cross-origin"
      width={YOUTUBE_MINI.width}
      height={YOUTUBE_MINI.height}
      style={{
        position: 'absolute',
        left: 16,
        bottom: 16,
        width: YOUTUBE_MINI.width,
        height: YOUTUBE_MINI.height,
        border: 0,
        borderRadius: 'var(--ridrs-radius, 12px)',
        boxShadow: '0 12px 28px -8px rgb(0 0 0 / .55)',
        pointerEvents: 'auto',
      }}
    />
  );
}
