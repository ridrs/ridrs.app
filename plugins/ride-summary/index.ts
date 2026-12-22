// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  activityAthleteEvent,
  activityStateChangedEvent,
  definePlugin,
  type MetricReading,
  metricCadenceEvent,
  metricHeartRateEvent,
  metricPowerEvent,
  physicsStateEvent,
  rideSummaryState,
  trainerTargetPowerEvent,
} from '@ridrs/contracts';
import { RideTally } from '@ridrs/workout';

/** How often a running ride's summary is written: the ride menu's numbers move once a second. */
const EVERY_MS = 1000;

const measuredValue = (reading: MetricReading): number | undefined =>
  reading.status === 'available' ? reading.value : undefined;

/**
 * The ride so far as app state (ADR 0147): time, distance, climb, the time at each power and heart
 * rate, the ride's stats and its chart, derived from the ride's events for the ride menu. Not on
 * the bus and not recorded: a replay computes nothing of it (AGENTS.md rule 13). Only the latest
 * session is kept.
 */
export default definePlugin({
  start(ctx) {
    let tally: RideTally | undefined;
    let ftp: { readonly sessionId: string; readonly ftp: number | undefined } | undefined;
    let timer: number | undefined;

    const write = (): void => {
      if (!tally) return;
      tally.advance(ctx.clock.now());
      ctx.state.set(rideSummaryState, tally.sessionId, tally.summary());
    };
    const stopTimer = (): void => {
      if (timer !== undefined) ctx.clock.cancel(timer);
      timer = undefined;
    };

    ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
      const now = ctx.clock.now();
      if (payload.state === 'idle') {
        stopTimer();
        return;
      }
      if (tally?.sessionId !== payload.sessionId) {
        if (tally) ctx.state.remove(rideSummaryState, tally.sessionId);
        tally = new RideTally(payload.sessionId, now);
        if (ftp?.sessionId === payload.sessionId) tally.setFtp(ftp.ftp);
      }
      const running = payload.state === 'running';
      const jump = payload.world?.road?.jump;
      if (jump) tally.jump(jump.from, jump.to, jump.odometer);
      tally.setRunning(running, now);
      if (running && timer === undefined) timer = ctx.clock.scheduleEvery(EVERY_MS, write);
      if (!running) stopTimer();
      write();
    });

    ctx.events.subscribe(activityAthleteEvent, ({ payload }) => {
      ftp = { sessionId: payload.sessionId, ftp: payload.athlete.ftp };
      if (tally?.sessionId === payload.sessionId) tally.setFtp(payload.athlete.ftp);
    });

    ctx.events.subscribe(metricPowerEvent, ({ payload }) =>
      tally?.setPower(measuredValue(payload), ctx.clock.now()),
    );
    ctx.events.subscribe(metricHeartRateEvent, ({ payload }) =>
      tally?.setHeartRate(measuredValue(payload), ctx.clock.now()),
    );
    ctx.events.subscribe(metricCadenceEvent, ({ payload }) =>
      tally?.setCadence(measuredValue(payload), ctx.clock.now()),
    );
    ctx.events.subscribe(trainerTargetPowerEvent, ({ payload }) =>
      tally?.setTargetPower(payload.watts ?? undefined, ctx.clock.now()),
    );
    ctx.events.subscribe(physicsStateEvent, ({ payload }) => {
      if (tally?.sessionId === payload.sessionId)
        tally.setRoad(payload.distance, payload.road.gradient);
    });
  },
});
