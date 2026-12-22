// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  activityStateChangedEvent,
  definePlugin,
  drivetrainGearChangedEvent,
  equipmentBicycleChangedEvent,
  type PluginContext,
} from '@ridrs/contracts';
import {
  BICYCLE_DOCUMENT,
  type BicycleDocument,
  DEFAULT_BICYCLE,
  resolveBicycle,
} from './bicycle.ts';

type Gear = BicycleDocument['startGear'];

/** The kept bicycle, resolved for a ride; the default one without a document. */
async function keptBicycle(ctx: PluginContext) {
  return resolveBicycle((await ctx.settings.user(BICYCLE_DOCUMENT).read()) ?? DEFAULT_BICYCLE);
}

/** Keeps the gear a ride ended in as the start gear of the next one (ADR 0126). */
async function keepStartGear(ctx: PluginContext, gear: Gear) {
  const store = ctx.settings.user(BICYCLE_DOCUMENT);
  const kept = (await store.read()) ?? DEFAULT_BICYCLE;
  if (kept.startGear.front !== gear.front || kept.startGear.rear !== gear.rear) {
    await store.write({ ...kept, startGear: { front: gear.front, rear: gear.rear } });
  }
}

/**
 * The garage's host side (ADR 0060): hands the kept bicycle to the next ride as the input
 * `equipment.bicycle-changed`, at host start and again when a ride finishes (so a ride continued
 * from its journal, which re-enters the recorded bicycle, is followed by the garage's one). When a
 * ride finishes, the gear it ended in becomes the start gear of the next one (ADR 0126). The
 * client hands over every change itself. The activity session freezes the bicycle at a ride's
 * start; nothing here changes a ride under way.
 */
export default definePlugin({
  async start(ctx) {
    let handedOver = false;
    ctx.events.subscribe(equipmentBicycleChangedEvent, () => {
      handedOver = true;
    });
    // The latest gear of the ride under way, as positions of the bicycle's drivetrain.
    let gear: Gear | undefined;
    ctx.events.subscribe(drivetrainGearChangedEvent, ({ payload }) => {
      if (payload.front !== undefined && payload.rear !== undefined) {
        gear = { front: payload.front, rear: payload.rear };
      }
    });
    ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
      if (payload.state === 'finished') {
        const ended = gear;
        gear = undefined;
        void (ended ? keepStartGear(ctx, ended) : Promise.resolve())
          .then(() => keptBicycle(ctx))
          .then((bicycle) => ctx.inputs.accept(equipmentBicycleChangedEvent, bicycle));
      }
    });
    const bicycle = await keptBicycle(ctx);
    // A change from the garage screen while the document was read is newer.
    if (!handedOver) {
      ctx.inputs.accept(equipmentBicycleChangedEvent, bicycle);
    }
  },
});
