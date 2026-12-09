<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0159: The Missing Videos of a Route Are Loaded on Request

Status: accepted on 2026-12-09 by the maintainer, who chose this over loading them unasked. Follows [ADR 0155](0155-videos-play-along-a-gpx-route.md) (the videos come with their route).

## Context

Since ADR 0155 downloading a route ridden by its GPX also downloads its videos. But nothing brought the videos of a route that was already on the device. The maintainer downloaded the Ötztal Challenge before ADR 0155 and rode it on the road all along: its details offered Go, not Download, and none of its six videos came. A video whose download failed stayed missing in the same way.

`route.fetch` of a track already starts the download of each of its videos that is not on the device. Asked for a track that is on the device, it starts nothing else. Only the request was missing.

## Decision

1. **Load videos, asked for by the rider.** The details of a downloaded GPX route and the briefing offer "Load videos" while some of its videos are missing and can be downloaded (`fetchable` or `failed`), and none of them is loading. It calls `route.fetch` of the route, which starts the download of each missing video, each a job of its own. Nothing downloads unasked: a route's videos are many gigabytes.
2. **The count says what is there.** The details say "x of y videos loaded" beside the videos along the route, as the briefing does since ADR 0155.
3. **On the ride path with the keys** (rule 12). In the briefing, Load videos is an icon button at the end of the route's row, as Remove workout is in the workout's row. Once it is pressed, the focus goes on to Change route, since the button goes away while the videos load.

## Consequences

- A route downloaded before ADR 0155 gets its videos with one press.
- A video that cannot come leaves its stretch to the road, as before, and Load videos is offered again.
- The ride area and the briefing count the videos each in their own words: plugins import no plugin.
