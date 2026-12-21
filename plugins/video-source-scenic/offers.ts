// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RouteDownload, RouteOffer, RoutePictures } from '@ridrs/contracts';
import type { CatalogRoute, CatalogTrack, RideCatalog } from './catalog.ts';

type Availability = RouteOffer['availability'];

/** The kind of download of a catalog's route that names none: a package with its video. */
export const PACKAGE_KIND = 'ride-package';

/** The kind of a route's download (ADR 0105): the downloader of that kind fetches it. */
export const kindOf = (route: CatalogRoute) => route.download.kind ?? PACKAGE_KIND;

export const PLUGIN = 'video-source-scenic';

type Category = NonNullable<RouteOffer['climbs']>[number]['category'];

/** The offer's id of a route of the catalog: `video-source-scenic/<Scenic's id>`. */
export const offerId = (route: { readonly id: string }) => `${PLUGIN}/${route.id}`;

/**
 * Where the former plugin `video-source-vangestel` kept a route it downloaded (ADR 0094): its id
 * there was the route's slug, Scenic's id less `vg-`.
 */
export const formerFolder = (route: CatalogRoute) =>
  route.source === 'vangestel' && route.id.startsWith('vg-')
    ? `videos/video-source-vangestel/${route.id.slice(3)}`
    : undefined;

/** A picture by its name: the overlay file a card's and a route's details show. */
const isPicture = (path: string) => /\.(jpe?g|png)$/i.test(path);

/** A route's picture in full size: the overlay's picture, else its small one. */
const pictureOf = (route: CatalogRoute) => route.overlay.find((file) => isPicture(file.path))?.url ?? route.tile;

/**
 * A route's pictures and which of them AI made (ADR 0133): the AI-made ones go behind the next ride
 * and on the card. The details, which show a picture larger, take an AI-made one only where the
 * route has no other.
 */
function picturesOf(route: CatalogRoute): Pick<RouteOffer, 'hero' | 'tile' | 'thumbnail' | 'generated'> {
  const { hero, tile: aiTile } = route.generated ?? {};
  const own = pictureOf(route);
  const tile = aiTile ?? route.tile;
  const thumbnail = own ?? aiTile;
  const generated = [
    ...(hero ? (['hero'] as const) : []),
    ...(aiTile ? (['tile'] as const) : []),
    ...(aiTile && !own ? (['thumbnail'] as const) : []),
  ];
  return {
    ...(hero ? { hero } : {}),
    ...(thumbnail ? { thumbnail } : {}),
    ...(tile ? { tile } : {}),
    ...(generated.length > 0 ? { generated } : {}),
  };
}

/**
 * The offer of a route on the device: the pictures of its folder replace its others, and with them
 * the label of those AI made. Its folder has no picture for behind the next ride: that one stays.
 */
export function withPictures(offer: RouteOffer, pictures: RoutePictures): RouteOffer {
  if (pictures.thumbnail === undefined && pictures.tile === undefined) return offer;
  const { generated, ...rest } = offer;
  // A picture AI made gives way even where the folder has none in its size, such as no small one.
  for (const which of ['tile', 'thumbnail'] as const) if (generated?.includes(which)) delete rest[which];
  return { ...rest, ...pictures, ...(generated?.includes('hero') ? { generated: ['hero'] } : {}) };
}

/** The country's English name by its ISO code, as the ride page names countries (`tags.country`). */
const COUNTRIES = new Intl.DisplayNames('en', { type: 'region' });
function countryName(code: string | undefined): string | undefined {
  if (!code) return undefined;
  try {
    return COUNTRIES.of(code) ?? code;
  } catch {
    return code;
  }
}

/**
 * Every route of the catalog as its downloader sees it: its kind, its size, and the catalog's
 * description of its download (a package's URL and ETag, a YouTube video's id and frame rate) with
 * the overlay's sizes and hashes; and where a former source kept it.
 */
export function routeDownloads(catalog: RideCatalog): RouteDownload[] {
  return [...trackDownloads(catalog), ...videoDownloads(catalog)];
}

/** The GPX of each track (ADR 0153): its downloader keeps the catalog's segments beside it. */
function trackDownloads(catalog: RideCatalog): RouteDownload[] {
  return (catalog.tracks ?? []).map((track) => {
    const { kind, size, ...download } = track.download;
    // The download's size is the GPX's and its terrain's; the GPX's own stays in the details.
    return {
      id: offerId(track),
      kind,
      size: trackSize(track),
      details: { ...download, size, segments: track.segments },
    };
  });
}

function videoDownloads(catalog: RideCatalog): RouteDownload[] {
  return catalog.routes.map((route) => {
    const former = formerFolder(route);
    const { kind: _kind, size, ...download } = route.download;
    return {
      id: offerId(route),
      kind: kindOf(route),
      size,
      details: {
        ...download,
        overlay: route.overlay.map(({ path, size: bytes, sha256, url }) => ({ path, size: bytes, sha256, url })),
      },
      ...(former ? { former } : {}),
    };
  });
}

/**
 * Every route of the catalog as an offer. Each needs its download first: `availability` says how
 * far it is (fetchable without it). Its picture is the overlay's picture in full size, its card's
 * Scenic's small one, or those AI made ({@link picturesOf}); a route on the device shows its own (the plugin lays them over these).
 */
export function catalogOffers(
  catalog: RideCatalog,
  availability: (id: string) => Availability | undefined = () => undefined,
): RouteOffer[] {
  return catalog.routes.map((route) => {
    const id = offerId(route);
    const source = catalog.sources[route.source];
    const author = route.author ?? source?.author;
    const road = route.download.continuous;
    return {
      id,
      kind: 'video',
      title: route.title,
      distance: road?.distance ?? route.distance,
      ascent: road?.ascent ?? route.ascent,
      ...(road ? { videos: { count: 1, share: 1 - road.missing / road.distance, offers: [id] } } : {}),
      duration: route.duration,
      sparkline: [...route.sparkline],
      ...picturesOf(route),
      climbs: route.climbs.map((climb) => ({ ...climb, category: climb.category as Category })),
      ...(route.climbNames === 'openstreetmap' ? { climbNames: route.climbNames } : {}),
      tags: { country: countryName(route.country), level: route.level, tour: route.tour },
      ...(source && author
        ? { credits: { author, source: source.name, url: route.page, license: source.license.name } }
        : {}),
      availability: availability(id) ?? { state: 'fetchable', size: route.download.size },
      world: { landscape: 'ui-world-video/landscape', route: id },
      ...(route.onlyInRoutes ? { onlyInRoutes: true as const } : {}),
    };
  });
}

/** The landscape that rides a route by its GPX: `ui-world-route` (ADR 0153, ADR 0154). */
export const ROUTE_LANDSCAPE = 'ui-world-route/landscape';

/**
 * The offers of the videos along a track (ADR 0155), each once, in the order they come along it:
 * each a video route of the catalog, `video-source-scenic/<video>`.
 */
export function trackVideos(track: CatalogTrack): string[] {
  return [...new Set(track.segments.flatMap((segment) => (segment.video ? [offerId({ id: segment.video })] : [])))];
}

/** Bytes a track's download takes: its GPX and its terrain (ADR 0163). */
const trackSize = (track: CatalogTrack) => track.download.size + (track.download.terrain?.size ?? 0);

/** A track's credits: its GPX's, then its terrain's sources (ADR 0163). */
const trackCredits = (track: CatalogTrack) =>
  [track.attribution, track.download.terrain?.attribution].filter(Boolean).join(' · ');

/** Every track of the catalog as an offer of the kind `route` (ADR 0153), first, in the catalog's order. */
export function trackOffers(
  catalog: RideCatalog,
  availability: (id: string) => Availability | undefined = () => undefined,
): RouteOffer[] {
  return (catalog.tracks ?? []).map((track: CatalogTrack) => {
    const id = offerId(track);
    const starts: Record<string, number> = {};
    for (const { video, t_from_s: time } of track.segments) {
      if (video && typeof time === 'number' && time >= 0) starts[offerId({ id: video })] ??= time;
    }
    return {
      id,
      kind: 'route',
      title: track.title,
      distance: track.distance,
      ascent: track.ascent,
      ...(track.sparkline.length >= 2 ? { sparkline: [...track.sparkline] } : {}),
      climbs: track.climbs.map((climb) => ({ ...climb, category: climb.category as Category })),
      tags: track.country ? { country: countryName(track.country) } : {},
      videos: {
        count: track.videos,
        share: Math.min(1, Math.max(0, track.video_share)),
        offers: trackVideos(track),
        starts,
      },
      ...(trackCredits(track) ? { attribution: trackCredits(track) } : {}),
      availability: availability(id) ?? { state: 'fetchable', size: trackSize(track) },
      world: { landscape: ROUTE_LANDSCAPE, route: id },
    };
  });
}
