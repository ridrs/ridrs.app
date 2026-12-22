// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  dataDropCapability,
  dataPickCapability,
  definePlugin,
  routeImportPreviewService,
  routeImportService,
  routeImportState,
  routeOfferState,
  routeRemoveService,
  storageMediaCapability,
} from '@ridrs/contracts';
import { LocalRoutes, PLUGIN } from './routes.ts';

// The routes a rider brings as a GPX file of their own (plans/routen-mit-videos.md, D6): one key
// of the app state `route.offer` per route, of the kind `route`, ridden in the route world, and
// the plugin's key of `route.import` while it can import. `route.import` opens the system's open
// dialog through `data.pick`, or takes a GPX dragged onto the window (`data.drop`, ADR 0093),
// which `route.import-preview` previews first.
export default definePlugin({
  start(ctx) {
    const failed = (error: unknown) =>
      ctx.logger.error({ error }, 'route-source-local: unexpected failure');
    const routes = new LocalRoutes({
      offer: (id, offer) =>
        offer ? ctx.state.set(routeOfferState, id, offer) : ctx.state.remove(routeOfferState, id),
      importer: (state) =>
        state
          ? ctx.state.set(routeImportState, PLUGIN, state)
          : ctx.state.remove(routeImportState, PLUGIN),
    });
    ctx.services.provide(routeImportService, async ({ file, move }) => ({
      started: await routes.import(file, move === true),
    }));
    ctx.services.provide(routeImportPreviewService, ({ file }) => routes.preview(file));
    ctx.services.provide(routeRemoveService, async ({ key }) => {
      await routes.remove(key);
      return {};
    });
    routes
      .connect({
        media: ctx.capabilities.find(storageMediaCapability),
        pick: ctx.capabilities.find(dataPickCapability),
        drop: ctx.capabilities.find(dataDropCapability),
      })
      .catch(failed);
  },
});
