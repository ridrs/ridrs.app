// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  activityStateChangedEvent,
  type Workout,
  workoutFinishedEvent,
  workoutHaltChangedEvent,
  workoutStepChangedEvent,
} from '@ridrs/contracts';
import type { UiComponent, UiContext } from '@ridrs/ui-sdk';
import { workoutTimeline } from '@ridrs/workout';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { type MusicClock, SongPlayer } from './player.tsx';

interface Clock extends MusicClock {
  sessionId?: string;
  stepStartedAt?: number;
  pausedAt?: number;
  pausedMs: number;
  halting?: boolean;
}

/**
 * Follows the ride's workout and where its step stands on the ride's clock, as the workout widget
 * does: the step's start, without the time of pauses and halts. It never drives.
 */
function useSongRide(ctx: UiContext) {
  const [workout, setWorkout] = useState<Workout>();
  const [step, setStep] = useState<number>();
  const [finished, setFinished] = useState(false);
  const [paused, setPaused] = useState(false);
  const [halted, setHalted] = useState(false);
  const clock = useRef<Clock>({ pausedMs: 0 });

  useEffect(() => {
    const stops = [
      ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
        if (payload.state === 'idle' || payload.state === 'finished') {
          clock.current = { pausedMs: 0 };
          setWorkout(undefined);
          setStep(undefined);
          return;
        }
        const now = clock.current;
        if (now.sessionId !== payload.sessionId) {
          clock.current = { sessionId: payload.sessionId, pausedMs: 0 };
          setStep(undefined);
          setFinished(false);
        }
        setWorkout(payload.workout?.workout);
        setPaused(payload.state === 'paused');
        const at = clock.current;
        if (payload.state === 'paused') at.pausedAt ??= payload.pausedAt;
        else if (at.pausedAt !== undefined && payload.resumedAt !== undefined && !at.halting) {
          at.pausedMs += Math.max(0, payload.resumedAt - at.pausedAt);
          at.pausedAt = undefined;
        }
      }),
      ctx.events.subscribe(workoutStepChangedEvent, ({ payload }) => {
        const at = clock.current;
        at.stepStartedAt = payload.startedAt;
        at.pausedMs = 0;
        if (at.pausedAt !== undefined) at.pausedAt = Math.max(at.pausedAt, payload.startedAt);
        setStep(payload.index);
        setFinished(false);
      }),
      ctx.events.subscribe(workoutFinishedEvent, () => setFinished(true)),
      ctx.events.subscribe(workoutHaltChangedEvent, ({ payload, timestamp }) => {
        const at = clock.current;
        if (payload.state !== 'running') {
          at.pausedAt ??= timestamp;
          at.halting = true;
        } else if (at.halting) {
          if (at.pausedAt !== undefined) {
            at.pausedMs += Math.max(0, timestamp - at.pausedAt);
            at.pausedAt = undefined;
          }
          at.halting = false;
        }
        setHalted(payload.state !== 'running');
      }),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  }, [ctx]);

  return { workout, step: finished ? undefined : step, stopped: paused || halted, clock };
}

function MusicView({ ctx }: { readonly ctx: UiContext }) {
  const { workout, step, stopped, clock } = useSongRide(ctx);
  const timeline = useMemo(() => (workout ? workoutTimeline(workout) : undefined), [workout]);
  if (!timeline || timeline.music.length === 0) return null;
  return (
    <SongPlayer
      ctx={ctx}
      music={timeline.music}
      segments={timeline.segments}
      stepIndex={step}
      clock={clock}
      stopped={stopped}
    />
  );
}

/**
 * The song of a tabata (ADR 0115): it plays, from the device or in YouTube's small player, and
 * what it says shows big in the middle of the screen.
 */
export const MusicWidget: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<MusicView ctx={ctx} />);
  return () => root.unmount();
};
