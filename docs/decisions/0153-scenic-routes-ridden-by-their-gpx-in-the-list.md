<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0153: Scenic Routes Ridden by Their GPX, Listed Beside the Videos

Status: proposed on 2026-12-07, on the maintainer's request. Phase 1 of the plan `plans/routen-mit-videos.md` (kept outside the repository); builds on [ADR 0068](0068-app-state-and-services-beside-the-bus.md) (route offers), [ADR 0105](0105-a-downloader-for-each-kind-of-download.md) (downloaders by kind) and the [ride catalog](../formats/scenic-ride-catalog-v1.md).

## Context

ridrs Scenic holds routes the editors upload as GPX (table `track`), for example the Ötztaler Radmarathon, with videos assigned to stretches of them. The app only knew Scenic's videos: every offer was a world's course or a video, and a GPX only came with a video. The maintainer wants such a route as a new element in the Scenic list of the ride page first, before it can be ridden: the GPX decides the ride, the videos are pictures along stretches of it. Scenic kept only a line simplified to 4000 points and a profile of 1000, too coarse for the gradient of a ride.

## Decision

1. **Scenic keeps the GPX whole** in R2 (content-addressed, `tracks/<sha256>.gpx`), serves it at `api/tracks/<id>/route.gpx` for a published route, and lists such routes in the ride catalog's new field `tracks` with their segments (which video from where to where, gaps as `null`), the number of videos, their share of the distance and the GPX's own credits. A route's GPX can be replaced in the admin; its video assignments move onto the new line.
2. **A new kind of offer, `route`.** `routeOfferSchema.kind` gains `route`, with the optional fields `videos` (`count`, `share`) and `attribution`. `video-source-scenic` offers each catalog track as `video-source-scenic/track-<n>`; its world is `ui-world-route/landscape`, the world of phase 2.
3. **A downloader of the kind `ridrs-route`** (`download-route-gpx`) brings the GPX into the route's media folder `videos/<offer id>/` as `route.gpx`, checks its SHA-256 and writes `segments.json` beside it (the catalog's segments; the mapping onto the video's time follows in phase 3). The videos themselves are not downloaded yet.
4. **On the ride page** a route is a card in the section Scenic, before the videos, with its own label and icon and "n videos · x % with video". Its details say that riding it comes soon and offer no Go; it cannot be dragged onto the next ride, and the briefing and the ride menu do not list it, until its world exists.

## Consequences

- The Ötztaler and every other published route with a kept GPX appear in the app as soon as Scenic is deployed; a route uploaded before needs its GPX uploaded again ("GPX ersetzen" in the route editor).
- Phase 2 adds the world `ui-world-route` and lifts the exclusions of point 4; phase 3 downloads the videos and maps the route onto their time.
- Every place that lists offers must know the third kind: the ride page shows it, the pickers leave it out.

## Open

- Credits of a route are the GPX's description as the editors' tool wrote it, not a structured list of sources.
- A picture for a route's card (a map, or one made by AI) is not decided.
