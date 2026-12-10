// SPDX-License-Identifier: AGPL-3.0-or-later

import { definePlugin, routeJunctionsState, routeOfferState, storageMediaCapability } from '@ridrs/contracts';
import { JunctionIndex } from './junction-index.ts';

// Where a rider on a video route can turn onto another (ADR 0169): every video route on the
// device takes part by itself. Its junctions are app state `route.junctions` by the offer's key,
// found from the tracks when the routes on the device change and kept in the media place.
export default definePlugin({
  start(ctx) {
    const index = new JunctionIndex({
      publish: (offer, junctions) =>
        junctions ? ctx.state.set(routeJunctionsState, offer, { junctions: [...junctions] }) : ctx.state.remove(routeJunctionsState, offer),
      log: (message, details) => ctx.logger.warn({ details }, message),
    });
    ctx.state.watch(routeOfferState, ({ entries }) => void index.offers(entries.values()));
    void index.connect(ctx.capabilities.find(storageMediaCapability));
  },
});
