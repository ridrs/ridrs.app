// SPDX-License-Identifier: AGPL-3.0-or-later

import { musicSongState } from '@ridrs/contracts';
import type { UiContext } from '@ridrs/ui-sdk';
import { useStateEntries } from '@ridrs/ui-sdk/react';
import type { TimelineMusic, TimelineSegment } from '@ridrs/workout';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { songAt, workoutSeconds } from './model.ts';

/** How far the song may drift from the workout before it is put back in place, in s. */
const DRIFT_AUDIO = 0.3;
/** A YouTube player reports its time only every 250 ms or so, and a seek costs it a moment. */
const DRIFT_YOUTUBE = 0.75;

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
export function WorkoutMusic({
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
  const audio = useRef<HTMLAudioElement>(null);
  const youtube = useRef<YouTubeControl>(undefined);
  const latest = useRef({ music, segments, stepIndex, stopped });
  latest.current = { music, segments, stepIndex, stopped };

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
            ? songAt(now.music, workoutSeconds({ stepStartSeconds: segment.startSeconds, now: time, stepStartedAt, pausedAt, pausedMs }))
            : undefined;
        setIndex(moment?.index);
        const play = moment !== undefined && moment.playing && !now.stopped;
        const position = Math.max(0, moment?.position ?? 0);
        const element = audio.current;
        if (element) {
          if (!play) {
            if (!element.paused) element.pause();
          } else {
            if (Math.abs(element.currentTime - position) > DRIFT_AUDIO) element.currentTime = position;
            if (element.paused) element.play().catch(() => undefined);
          }
        }
        youtube.current?.follow(play, position, time);
      }),
    [ctx, clock],
  );

  if (!song) return null;
  if (url) return <audio ref={audio} src={url} preload="auto" data-testid="workout-music-audio" />;
  return (
    <YouTubeMini
      key={song.music.videoId}
      videoId={song.music.videoId}
      title={song.music.title ?? 'YouTube'}
      control={youtube}
    />
  );
}

interface YouTubeControl {
  follow(play: boolean, position: number, now: number): void;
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
    let seekedAt = 0;
    const send = (func: string, args: unknown[] = []) =>
      target.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), origin);
    const listen = () => target.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: videoId }), origin);
    const heard = (event: MessageEvent) => {
      if (event.source !== target.contentWindow || typeof event.data !== 'string') return;
      try {
        const data = JSON.parse(event.data) as { event?: string; info?: { currentTime?: number } };
        if (data.event === 'onReady' || data.event === 'initialDelivery') ready = true;
        if (typeof data.info?.currentTime === 'number') reported = { time: data.info.currentTime, at: performance.now() };
      } catch {
        // Not a message of the player.
      }
    };
    window.addEventListener('message', heard);
    target.addEventListener('load', listen);
    control.current = {
      follow(play, position, now) {
        if (!ready) {
          listen();
          return;
        }
        if (!play) {
          if (playing) send('pauseVideo');
          playing = false;
          return;
        }
        // Where the player is now: its last report, run on since.
        const at = reported && playing ? reported.time + (performance.now() - reported.at) / 1000 : undefined;
        if ((at === undefined || Math.abs(at - position) > DRIFT_YOUTUBE) && now - seekedAt > 1500) {
          send('seekTo', [position, true]);
          seekedAt = now;
        }
        if (!playing) send('playVideo');
        playing = true;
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
        right: 16,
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
