// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  dataFetchCapability,
  definePlugin,
  routeDownloaderCapability,
  storageMediaCapability,
} from '@ridrs/contracts';
import { gpxDownloader } from './downloads.ts';

// The downloader of routes ridden by their GPX (ADR 0153): a source hands it each route whose
// download is `ridrs-route`. `data.fetch` brings the GPX into the route's media folder, where it is
// checked against the source's SHA-256 and kept as `route.gpx`, with the source's stretches (which
// video along which part) beside it in `segments.json`. Without `storage.media` or `data.fetch`
// every download is refused with a reason.
export default definePlugin({
  initialize(ctx) {
    ctx.capabilities.provide(
      routeDownloaderCapability,
      gpxDownloader({
        media: ctx.capabilities.find(storageMediaCapability),
        fetch: ctx.capabilities.find(dataFetchCapability),
      }),
    );
  },
});
