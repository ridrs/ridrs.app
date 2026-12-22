// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  activityStateChangedEvent,
  definePlugin,
  netHttpCapability,
  type RouteDownloads,
  type RouteOffer,
  routeCancelService,
  routeDownloaderCapability,
  routeDownloadOptionsService,
  routeFetchService,
  routeOfferState,
  routeRefreshService,
  routeRemoveService,
  storageAppFilesCapability,
  storageMediaCapability,
} from '@ridrs/contracts';
import { fetchCatalog, keepOnDevice, type RideCatalog, readCache, writeCache } from './catalog.ts';
import { downloadRoad, type Edition } from './continuous.ts';
import {
  catalogOffers,
  offerId,
  routeDownloads,
  trackOffers,
  trackVideos,
  withPictures,
} from './offers.ts';

/** Where the app finds ridrs Scenic, and its ride catalog (docs/formats/scenic-ride-catalog-v1.md). */
const SCENIC = 'https://ridrs.app/scenic/';
const CATALOG_URL = new URL('api/ride/v1/catalog.json', SCENIC).href;

// The video routes of ridrs Scenic: the app ships no catalog, this plugin reads Scenic's ride
// catalog through `net.http` and offers each route as a key of the app state `route.offer` (ADR
// 0068). The last catalog is kept in the app files with its ETag: its routes are there at once and
// without a network, and Scenic is asked whether it changed. A route that leaves the catalog goes,
// unless it is on the device. Each route needs its download first, and how it comes onto the
// device is the business of the downloader of its kind (`route.downloader`, ADR 0105): the plugin
// hands each route to it and offers only routes of a kind some downloader fetches. `route.fetch`
// answers once a download started, or says why it cannot; its progress is the offer's key;
// `route.download-options` names the qualities, `route.cancel` stops a download. Besides the
// videos, the catalog's tracks are offered as routes ridden by their GPX (kind `route`, ADR 0153),
// whose download is their GPX (`ridrs-route`).
export default definePlugin({
  start(ctx) {
    const http = ctx.capabilities.find(netHttpCapability);
    const media = ctx.capabilities.find(storageMediaCapability);
    const roads = new Map<string, Edition>();
    const checked = new Map<string, Awaited<ReturnType<typeof downloadRoad>>>();
    const pending = new Map<string, Edition>();
    let active: string | undefined;
    ctx.events.subscribe(activityStateChangedEvent, ({ payload }) => {
      const last = active;
      active =
        payload.state === 'running' || payload.state === 'paused'
          ? payload.world?.route
          : undefined;
      if (last && last !== active) show(last);
    });
    const files = ctx.capabilities.find(storageAppFilesCapability);
    let offers = new Map<string, RouteOffer>();
    /** The downloads of each route's kind, by the route's offer id. */
    const routes = new Map<string, RouteDownloads>();
    /** The download started last of each route, and the routes whose download has not ended. */
    const started = new Map<string, NonNullable<RouteOffer['download']>>();
    const underWay = new Set<string>();
    // Older downloaders also reopen stream markers at startup, before any route.fetch.
    const streaming = new Set<string>();
    /** Whether a route's video can be streamed (ADR 0178): its own, or one along a track. */
    const streams = (id: string): boolean =>
      routes.get(id)?.streams?.(id) === true ||
      (videosOf.get(id) ?? []).some((video) => routes.get(video)?.streams?.(video) === true);
    const show = (id: string, initial?: RouteOffer['availability']) => {
      if (ctx.signal.aborted) return;
      const offer = offers.get(id);
      const downloads = routes.get(id);
      if (offer && downloads) {
        let availability = initial ?? downloads.availability(id);
        const road = roads.get(id);
        const previous = checked.get(id);
        let shown = offer;
        if ((road || (active === id && previous)) && availability.state === 'ready') {
          if (
            road &&
            media &&
            previous?.world.road?.revision !== road.revision &&
            !pending.has(id) &&
            (!previous || active !== id)
          ) {
            pending.set(id, road);
            const stale = () =>
              pending.get(id) !== road || roads.get(id) !== road || (!!previous && active === id);
            downloadRoad(id, road, media, http, stale)
              .then((result) => {
                if (stale()) return;
                checked.set(id, result);
                show(id);
              })
              .catch((error: unknown) => {
                if (stale()) return;
                if (!previous) show(id, { state: 'failed', reason: String(error), size: 1 });
                failed(error);
              })
              .finally(() => {
                if (pending.get(id) === road) pending.delete(id);
              });
          }
          if (previous) {
            const { files: extra, ...information } = previous;
            shown = { ...offer, ...information };
            availability = { ...availability, files: { ...availability.files, ...extra } };
          } else
            availability = media
              ? { state: 'importing' }
              : { state: 'failed', reason: 'No media storage', size: 1 };
        }
        if (availability.state === 'fetchable') streaming.delete(id);
        if (availability.state === 'ready') {
          if (availability.streamed) streaming.add(id);
          else streaming.delete(id);
        } else if (
          !road &&
          availability.state === 'importing' &&
          !started.has(id) &&
          downloads.streams?.(id)
        ) {
          streaming.add(id);
        }
        const stream = downloads.streamStatus?.(id) ?? (streaming.has(id) ? {} : undefined);
        const download = availability.state === 'ready' || stream ? undefined : started.get(id);
        // A route on the device shows the pictures of its folder: its overlay and its small one.
        ctx.state.set(routeOfferState, id, {
          ...withPictures(shown, downloads.pictures(id)),
          ...(download ? { download } : {}),
          ...(stream ? { stream } : {}),
          ...(streams(id) ? { streamable: true as const } : {}),
          availability,
        });
      }
    };
    /** The offers of the videos along each track, by the track's offer id (ADR 0155). */
    const videosOf = new Map<string, readonly string[]>();
    /** The downloads of each kind, by the first downloader of it. */
    const kinds = new Map<string, RouteDownloads>();
    for (const downloader of ctx.capabilities.getAll(routeDownloaderCapability)) {
      const downloads = downloader.open(show);
      for (const kind of downloader.kinds) if (!kinds.has(kind)) kinds.set(kind, downloads);
    }
    const failed = (error: unknown) =>
      ctx.logger.error({ error }, 'video-source-scenic: unexpected failure');
    const downloadsOf = (key: string) => {
      const downloads = routes.get(key);
      if (!downloads) throw new Error(`There is no route "${key}"`);
      return downloads;
    };

    /** Offers the routes of `catalog`: withdraws those that left it, then finds the new ones on the device. */
    const apply = async (catalog: RideCatalog) => {
      roads.clear();
      pending.clear();
      for (const row of catalog.routes)
        if (row.download.continuous) roads.set(offerId(row), row.download.continuous);
      const described = routeDownloads(catalog).filter((route) => kinds.has(route.kind));
      const next = new Map(
        [...trackOffers(catalog), ...catalogOffers(catalog)]
          .filter((offer) => described.some((route) => route.id === offer.id))
          .map((offer) => [offer.id, offer]),
      );
      for (const id of offers.keys()) if (!next.has(id)) ctx.state.remove(routeOfferState, id);
      offers = next;
      routes.clear();
      for (const route of described) routes.set(route.id, kinds.get(route.kind) as RouteDownloads);
      videosOf.clear();
      for (const track of catalog.tracks ?? []) videosOf.set(offerId(track), trackVideos(track));
      // The downloads know the routes before their offers show: each offer's size comes from them.
      const finding = [...new Set(kinds.values())].map((downloads) =>
        downloads.setRoutes(described.filter((route) => kinds.get(route.kind) === downloads)),
      );
      for (const id of offers.keys()) show(id);
      await Promise.all(finding);
    };

    ctx.services.provide(routeDownloadOptionsService, async ({ key }) => ({
      options: [...(await downloadsOf(key).options(key))],
    }));
    /** Starts the download of a route; says why it cannot. */
    const start = (key: string, option: string | undefined, stream = false) => {
      const downloads = downloadsOf(key);
      const refusal = downloads.refusal(key, option, stream);
      if (refusal) {
        throw new Error(refusal);
      }
      // A download on its way goes on as it was started, whatever is asked for now.
      const availability = downloads.availability(key);
      const save = !stream && availability.state === 'ready' && availability.streamed;
      if (!save && availability.state === 'ready' && roads.has(key)) return show(key);
      if (
        underWay.has(key) ||
        (!save && availability.state !== 'fetchable' && availability.state !== 'failed')
      )
        return;
      if (stream) {
        streaming.add(key);
        started.delete(key);
      } else {
        streaming.delete(key);
        started.set(key, option === undefined ? {} : { option });
      }
      underWay.add(key);
      // The downloader may spend seconds listing formats before its first progress event.
      if (stream && (availability.state === 'fetchable' || availability.state === 'failed')) {
        show(key, { state: 'fetching', received: 0, size: availability.size });
      }
      downloads
        .fetch(key, option, stream)
        .catch((error: unknown) => {
          if (stream && 'size' in availability) {
            show(key, {
              state: 'failed',
              reason: error instanceof Error ? error.message : String(error),
              size: availability.size,
            });
          }
          failed(error);
        })
        .finally(() => underWay.delete(key));
    };
    ctx.services.provide(routeFetchService, ({ key, option, stream }) => {
      const videos = videosOf.get(key);
      // A video streams itself; a track streams its videos, and its own files are downloaded.
      if (stream && !videos && downloadsOf(key).streams?.(key) !== true) {
        throw new Error("This route's video cannot be streamed");
      }
      start(key, option, stream === true && !videos);
      // A track's videos come with it (ADR 0155), each a download and a job of its own in its
      // usual quality, or streamed where asked and their downloader can (ADR 0178); one already on
      // the device stays there. A download also makes streamed videos permanent.
      for (const video of videos ?? []) {
        if (!routes.has(video)) continue;
        try {
          start(video, undefined, stream === true && routes.get(video)?.streams?.(video) === true);
        } catch (error) {
          ctx.logger.warn(
            { video, reason: error instanceof Error ? error.message : String(error) },
            'video-source-scenic: a video of a track cannot be downloaded',
          );
        }
      }
      return {};
    });
    ctx.services.provide(routeCancelService, ({ key }) => {
      pending.delete(key);
      routes.get(key)?.cancel(key);
      return {};
    });
    ctx.services.provide(routeRefreshService, async ({ key }) => {
      await routes.get(key)?.refresh?.(key);
      return {};
    });
    ctx.services.provide(routeRemoveService, async ({ key }) => {
      checked.delete(key);
      pending.delete(key);
      await routes.get(key)?.remove(key);
      return {};
    });

    const load = async () => {
      const cached = files ? await readCache(files) : undefined;
      if (cached) await apply(cached.catalog);
      if (!http) return;
      const answer = await fetchCatalog(http, CATALOG_URL, cached?.etag);
      if (answer.status === 'failed') {
        ctx.logger.warn(
          { reason: answer.reason },
          'video-source-scenic: no new catalog from ridrs Scenic',
        );
        return;
      }
      if (answer.status === 'unchanged') return;
      const onDevice = (id: string) =>
        routes.get(offerId({ id }))?.availability(offerId({ id })).state === 'ready';
      const catalog = keepOnDevice(cached?.catalog, answer.catalog, onDevice);
      await apply(catalog);
      if (files)
        await writeCache(files, { ...(answer.etag ? { etag: answer.etag } : {}), catalog });
    };
    load().catch(failed);
  },
});
