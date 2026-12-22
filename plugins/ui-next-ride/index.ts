// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  activityStateChangedEvent,
  dataSourceState,
  definePlugin,
  NEXT_RIDE_KEY,
  type NextRide,
  nextRideSchema,
  nextRideSetService,
  nextRideState,
  type SettingsDocument,
  trainingCalendarState,
  trainingHistoryState,
  trashItemState,
} from '@ridrs/contracts';
import { changeNextRide, nextRideAfterFinish, settleNextRide } from '@ridrs/workout';
import { nextLocalMidnight } from './day.ts';
import { planView } from './plan-view.ts';

/** The next ride, kept beside the app (ADR 0059): it is still there after a restart. */
const KEPT: SettingsDocument<NextRide> = { name: 'next-ride', version: 1, schema: nextRideSchema };

/**
 * The host side of the next ride (ADR 0096, ADR 0123) owns the app state `ride.next`. The tile
 * changes it through `ride.next-set`; the plan fills the workout by itself and lets it go once it
 * is ridden, from the chosen calendar, the rides done and the bin, again at each local midnight.
 * A ride that finishes with everything it holds clears it. An interrupted ride is paused, not
 * finished, so the next ride stays until it is.
 */
export default definePlugin({
  async start(ctx) {
    const kept = ctx.settings.user(KEPT);
    // The key exists from the start: a keyed service reaches only the keys that have an owner.
    ctx.state.set(nextRideState, NEXT_RIDE_KEY, {});
    let written = false;
    let loaded = false;
    const current = () => ctx.state.get(nextRideState, NEXT_RIDE_KEY) ?? {};

    /** The plan as it is now; none while the chosen calendar has no data yet. */
    const view = () =>
      planView({
        now: ctx.clock.now(),
        choices: ctx.state.entries(dataSourceState),
        calendars: ctx.state.entries(trainingCalendarState),
        histories: ctx.state.entries(trainingHistoryState),
        bin: ctx.state.entries(trashItemState),
      });

    const replace = async (ride: NextRide) => {
      if (JSON.stringify(ride) === JSON.stringify(current())) return;
      written = true;
      ctx.state.set(nextRideState, NEXT_RIDE_KEY, ride);
      await kept.write(ride);
    };
    const keep = (ride: NextRide, what: string) => {
      replace(ride).catch((error: unknown) =>
        ctx.logger.warn(`Could not ${what} the next ride: ${String(error)}`),
      );
    };
    // Before the kept document is read, the plan would fill a place the rider may have filled.
    const settle = () => {
      if (loaded) keep(settleNextRide(current(), view()), 'update');
    };

    ctx.services.provide(nextRideSetService, async ({ key, change }) => {
      if (key !== NEXT_RIDE_KEY)
        throw new Error(`There is one next ride, "${NEXT_RIDE_KEY}", not "${key}"`);
      await replace(changeNextRide(current(), change, view()));
      return {};
    });
    ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
      if (payload.state === 'finished')
        keep(nextRideAfterFinish(current(), payload, view()), 'clear');
    });
    ctx.state.watch(dataSourceState, settle);
    ctx.state.watch(trainingCalendarState, settle);
    ctx.state.watch(trainingHistoryState, settle);
    ctx.state.watch(trashItemState, settle);

    // At each local midnight the plan of the new day applies.
    const atMidnight = () => {
      settle();
      ctx.clock.scheduleAt(nextLocalMidnight(ctx.clock.now()), atMidnight);
    };
    ctx.clock.scheduleAt(nextLocalMidnight(ctx.clock.now()), atMidnight);

    const stored = await kept.read();
    // A next ride set while the document was read is newer.
    if (stored && !written) ctx.state.set(nextRideState, NEXT_RIDE_KEY, stored);
    loaded = true;
    settle();
  },
});
