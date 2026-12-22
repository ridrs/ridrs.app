// SPDX-License-Identifier: AGPL-3.0-or-later

import { definePlugin, netHttpCapability, routeOfferState } from '@ridrs/contracts';

export default definePlugin({
  start(ctx) {
    if (ctx.capabilities.find(netHttpCapability)) throw new Error('Expected no HTTP provider');
    ctx.state.watch(routeOfferState, ({ entries }) => {
      const offer = entries.get('video-source-scenic/vg-col-de-pennes');
      if (offer?.title === 'Col de Pennes - Climb it twice!') {
        ctx.logger.info('Cached Scenic route available without HTTP');
      }
    });
  },
});
