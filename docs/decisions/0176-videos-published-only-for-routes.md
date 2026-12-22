<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0176: Videos Published Only for Routes

Status: proposed on 2026-12-12. Builds on [ADR 0153](0153-scenic-routes-ridden-by-their-gpx-in-the-list.md) and [ADR 0155](0155-videos-play-along-a-gpx-route.md).

## Context

ridrs Scenic publishes a video in its admin (`video.site_published`): only then does it play anywhere, as a point and line on the map, in the search, in its own dialog and in the app's ride catalog. A GPX route (`track`) plays only the published videos assigned to its stretches. Some videos are good pictures for a stretch of a route but not worth a page of their own: too short, cut, or only one part of a longer ride. The editors had to publish them as videos to use them in a route, or leave the stretch to the road.

The app needs every video along a route as an offer of its own (`video-source-scenic/<id>`): its download comes with the route's (ADR 0155), the briefing counts it, and the route world plays it. So such a video cannot simply be left out of the app's catalog.

## Decision

- **A third publication state.** `video.site_published` is 0 (not published), 1 (published) or 2 (published only for routes). No migration: the column already holds an integer, and every condition that asks for `= 1` keeps meaning "a video of its own". The admin's checkbox becomes a choice of the three; its list filters by „nur in Routen“, its list and route editor tag such videos.
- **Scenic shows it only where a published route needs it.** Next to `VISIBLE` (published, not hidden, public, no channel opt-out) the worker has `IN_ROUTE`: visible, or published only for routes and assigned to a published route. The route dialog (`api/tracks/:id`), the synced track (`api/sync/:id.json`, `sync/<id>.json`), the packages (Incyclist ZIP, the ride package and its files), the pictures and the ride catalog use `IN_ROUTE`; the map points, `lines.json`, the search, the video dialog, the GPX, the video2gpx job and the wishlist keep `VISIBLE`. Hidden or opted out stays hidden, in a route too.
- **The catalog lists it in `track_videos`.** Same shape as `routes`, listed only while one of the catalog's `tracks` rides it; `routes` never holds it. A segment's `video` may name either. A client that does not know `track_videos` sees those stretches as stretches without video, never as videos of their own.
- **The app offers it, marked.** `video-source-scenic` moves `track_videos` into its routes while it reads the catalog and marks their offers `onlyInRoutes: true` (a new optional field of `route.offer`). They are downloaded, kept and ridden like any video of a route. `listedOffers` of [`@ridrs/ride`](0272-route-rules-and-presentation.md) leaves them out wherever the UI lists routes: the ride page, the briefing's choice of route, the ride menu's choice of route; `route-junctions` offers no turn onto them.

## Consequences

- An editor can use a video for a route without publishing it as a video; changing it to 1 later moves it from `track_videos` to `routes`, and the app lists it from the next catalog on.
- A route-only video that a downloaded route brought stays on the device like any video of a route, and stays unlisted while the catalog that is kept marks it so.
- The flag is a plain field of the offer state: other providers need not know it, and an offer without it is listed as before.
- Tests: `web/scenic/test/published.test.mjs` and `track-rides.test.mjs`, `tests/features/world/scenic-gpx-routes.feature`, `tests/features/ui/route-only-videos.feature`, `plugins/video-source-scenic/offers.test.ts`.
