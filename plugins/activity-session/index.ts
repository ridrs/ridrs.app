// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type ActivityState,
  activityAthleteEvent,
  activityEquipmentEvent,
  activityFinishRequestedEvent,
  activityInterruptedEvent,
  activityPauseRequestedEvent,
  activityResumeRequestedEvent,
  activityStartRequestedEvent,
  activityStateChangedEvent,
  activityWorkoutRequestedEvent,
  activityWorldRequestedEvent,
  athleteProfileChangedEvent,
  type Bicycle,
  definePlugin,
  equipmentBicycleChangedEvent,
  type PluginContext,
  physicsStateEvent,
  type RideAthlete,
  type RideWorld,
} from '@ridrs/contracts';

const states = new WeakMap<PluginContext, ActivityState>();

/** Entry in road metres, measured against the odometer at the last accepted jump. */
export function skipRoad(
  world: RideWorld,
  odometer: number,
  target: number,
  gradients: number[] = Array(21).fill(0),
): RideWorld | undefined {
  const road = world.road;
  if (!road) return;
  const last = road.jump;
  const from = (last?.to ?? world.entry ?? 0) + odometer - (last?.odometer ?? road.joinedAt ?? 0);
  if (!road.gaps.some(([a, b]) => from >= a && from < b && target === b)) return;
  return {
    ...world,
    road: {
      ...road,
      jump: {
        from,
        to: target,
        odometer,
        count: (last?.count ?? 0) + 1,
        skipped: (last?.skipped ?? 0) + target - from,
        gradients,
      },
    },
  };
}

function transition(ctx: PluginContext, next: ActivityState): void {
  states.set(ctx, next);
  ctx.logger.info({ state: next.state }, `activity ${next.state}`);
  ctx.events.publish(activityStateChangedEvent, next);
}

function reject(ctx: PluginContext, request: string, current: ActivityState): void {
  ctx.reportDiagnostic(
    'invalid-transition',
    `Cannot ${request} a ride while the activity is "${current.state}"`,
    { request, state: current.state },
  );
}

/**
 * What a ride's start fixed, kept from its start to its end: its world (none for a free ride) and
 * its workout (none without one). Both are ride input (AGENTS.md rule 13): a replay and a
 * continued ride read them from the recorded states.
 */
const fixedOf = (state: ActivityState) => ({
  ...('world' in state && state.world ? { world: state.world } : {}),
  ...('workout' in state && state.workout ? { workout: state.workout } : {}),
});

/**
 * Ride lifecycle `idle -> running <-> paused -> finished`, driven by request events (ADR 0056).
 * Knows nothing about any UI. Freezes the latest bicycle (`equipment.bicycle-changed`) for every
 * new session and announces it as `activity.equipment` right before the session runs; pause,
 * resume and a continued ride keep it (ADR 0060). The athlete is frozen the same way, from
 * `athlete.profile-changed` into `activity.athlete` (ADR 0075). Without a bicycle or an athlete
 * it announces none. The world a start asks for (a landscape and its route) and its workout,
 * resolved at the start (structured-workouts.md, section 11), stay with the ride in every state
 * until it ends.
 */
export default definePlugin({
  start(ctx) {
    transition(ctx, { state: 'idle' });
    const current = (): ActivityState => states.get(ctx) ?? { state: 'idle' };
    let odometer = 0;
    ctx.events.subscribe(physicsStateEvent, ({ payload }) => {
      const state = current();
      if (state.state === 'running' && state.sessionId === payload.sessionId)
        odometer = payload.distance;
    });
    let bicycle: Bicycle | undefined;
    ctx.events.subscribe(equipmentBicycleChangedEvent, ({ payload }) => {
      bicycle = payload;
    });
    let athlete: RideAthlete | undefined;
    ctx.events.subscribe(athleteProfileChangedEvent, ({ payload }) => {
      athlete = payload;
    });

    ctx.events.subscribe(activityStartRequestedEvent, ({ payload }) => {
      const state = current();
      if (state.state === 'idle' || state.state === 'finished') odometer = 0;
      if (payload.world?.road?.jump || payload.world?.road?.joinedAt !== undefined) return;
      if (state.state === 'running' || state.state === 'paused') {
        reject(ctx, 'start', state);
        return;
      }
      const sessionId = ctx.ids.next();
      if (bicycle) {
        ctx.events.publish(activityEquipmentEvent, { sessionId, bicycle });
      }
      if (athlete) {
        ctx.events.publish(activityAthleteEvent, { sessionId, athlete });
      }
      transition(ctx, {
        state: 'running',
        sessionId,
        startedAt: ctx.clock.now(),
        ...(payload.world ? { world: payload.world } : {}),
        ...(payload.workout ? { workout: payload.workout } : {}),
      });
    });

    const pause = (request: string, reason: 'rider' | 'interrupted') => {
      const state = current();
      if (state.state !== 'running') {
        reject(ctx, request, state);
        return;
      }
      transition(ctx, {
        state: 'paused',
        sessionId: state.sessionId,
        startedAt: state.startedAt,
        pausedAt: ctx.clock.now(),
        reason,
        ...fixedOf(state),
      });
    };
    ctx.events.subscribe(activityPauseRequestedEvent, () => pause('pause', 'rider'));
    ctx.events.subscribe(activityInterruptedEvent, () => pause('interrupt', 'interrupted'));

    ctx.events.subscribe(activityResumeRequestedEvent, () => {
      const state = current();
      if (state.state !== 'paused') {
        reject(ctx, 'resume', state);
        return;
      }
      transition(ctx, {
        state: 'running',
        sessionId: state.sessionId,
        startedAt: state.startedAt,
        resumedAt: ctx.clock.now(),
        ...fixedOf(state),
      });
    });

    ctx.events.subscribe(activityWorldRequestedEvent, ({ payload }) => {
      const state = current();
      const skip = payload.skip;
      if (skip) {
        if (
          payload.world ||
          state.state !== 'running' ||
          state.sessionId !== skip.sessionId ||
          state.world?.route !== skip.route ||
          state.world.road?.revision !== skip.revision
        )
          return;
        const world = skipRoad(state.world, odometer, skip.to, skip.gradients);
        if (!world?.road?.jump) return;
        transition(ctx, { ...state, world });
        return;
      }
      if (payload.world?.road?.jump) return;
      if (state.state !== 'running' && state.state !== 'paused') {
        reject(ctx, 'change the world of', state);
        return;
      }
      const { world: _previous, ...rest } = state;
      const world = payload.world?.road
        ? { ...payload.world, road: { ...payload.world.road, joinedAt: odometer } }
        : payload.world;
      transition(ctx, {
        ...rest,
        ...(world ? { world } : {}),
      });
    });

    ctx.events.subscribe(activityWorkoutRequestedEvent, ({ payload }) => {
      const state = current();
      if (state.state !== 'running' && state.state !== 'paused') {
        reject(ctx, 'change the workout of', state);
        return;
      }
      const { workout: _previous, ...rest } = state;
      transition(ctx, {
        ...rest,
        ...(payload.workout ? { workout: payload.workout } : {}),
      });
    });

    ctx.events.subscribe(activityFinishRequestedEvent, () => {
      const state = current();
      if (state.state !== 'running' && state.state !== 'paused') {
        reject(ctx, 'finish', state);
        return;
      }
      transition(ctx, {
        state: 'finished',
        sessionId: state.sessionId,
        startedAt: state.startedAt,
        endedAt: ctx.clock.now(),
        ...fixedOf(state),
      });
    });
  },
});
