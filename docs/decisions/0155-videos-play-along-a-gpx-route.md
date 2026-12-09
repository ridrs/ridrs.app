<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0155: Videos Play Along a GPX Route, the Road Between Them

Status: proposed on 2026-12-07, on the maintainer's request. Phase 3 of the plan `plans/routen-mit-videos.md` (kept outside the repository); follows [ADR 0154](0154-a-route-world-that-rides-a-gpx-as-a-road.md) (the route world) and [ADR 0153](0153-scenic-routes-ridden-by-their-gpx-in-the-list.md) (routes of the kind `route` and their `segments.json`), and builds on [ADR 0062](0062-smooth-video-time-from-the-gpx-track.md) (the smoothed video time), [ADR 0114](0114-background-jobs.md) (background jobs) and [ADR 0143](0143-route-video-read-ahead-in-a-worker-and-frames-timed-for-the-display.md) (the read-ahead worker).

## Context

Since ADR 0154 a route of ridrs Scenic, such as the Ötztaler Radmarathon, is ridden on a road in 3D. Scenic also says which of its videos covers which stretch of the route, from which second of the video to which (`segments.json`, ADR 0153). The plan asks for those videos at their stretches: the route stays the world and its GPX the distance, gradient and place (rule 10: the picture never steers the ride); a video is only a window onto it. A video's GPX does not lie exactly on the route's, its camera stops and its GPS jumps, so the second of the video that shows a metre of the route has to be found, not assumed.

## Decision

1. **The videos come with the route.** `route.fetch` of a Scenic track also starts the download of each of its videos that is not on the device yet, in its usual quality. Each is a download of its own, so a background job of its own (ADR 0114), and a video route of its own (D2 of the plan): another route that runs along it uses it too, and removing the route keeps it. The track's offer names the videos' offers (`videos.offers` of `route.offer`).
2. **The video is projected onto the route** (`projectVideoOnRoute` in `@ridrs/ride`, section 4 of the plan). The points of the video's track between the stretch's first and last second are projected onto the route's line, each forward of the one before within a window ahead of it; a point more than 30 m beside the route, or behind the last one, is left out. The route's distance over the video's time is smoothed as a video route's is (σ 4 s, ADR 0062) and never falls; `routeVideoTimeAt` gives the second for a metre, held within the stretch's seconds. Where fewer than two points lie on the route, the video runs straight from the stretch's beginning to its end, and the world logs it. A track's time 0 lies at the package's start frame of the video, as in the video world.
3. **The mapping is made when the ride starts, not at download time.** The plan placed it at download time (D3), stored in `segments.json`. A video often arrives after its route, or is shared by several routes, and the projection of a video's track takes milliseconds; so the route world places each video when its files are there, also when its download ends during the ride. Nothing is stored.
4. **The route world plays the videos** with the video world's playback, moved into the package `@ridrs/video-playback` (plugins import no plugin): the read-ahead worker, the frame player for the render clock and the reading of a package. `ui-world-video` keeps its modules' names as re-exports. At a metre covered by a video on the device the route world draws that video's frame on a canvas over the road; elsewhere, and where a video cannot be played, the road. A video is opened 2 km or 90 s ahead of its stretch, whichever is more, and closed behind it. From the road to a video and back the picture fades in 0.5 s; from one video to the next it cuts (D5), the last picture held up to 2 s for the next one's first frame. Ahead of the next video, within 5 km, the world says "Video in 1.4 km".
5. **The briefing counts the videos**: "3 of 4 videos loaded" beside the route's distance and climb, so a rider can wait for a download before riding.

## Consequences

- The Ötztaler is ridden in its videos where Scenic has them and on the road between, offline once the downloads are done.
- A route on the device whose videos are missing gets them on request: Load videos ([ADR 0159](0159-the-missing-videos-of-a-route-are-loaded-on-request.md)).
- Starting a ride inside a stretch shows the road for a moment until the video's first frame is decoded; on the way into a stretch the video is open long before.
- The route world shows a video's frames as the canvas gets them: an HDR video is shown as the browser maps it, without the video world's HDR canvas or its native layer (ADR 0144), and a package's refined stretches (ADR 0109) are not used here. Since [ADR 0158](0158-the-route-world-shows-its-videos-by-the-native-layer.md) the native layer shows them on the Mac.
- A video whose GPS leaves the route for a while plays on through it; since ADR 0157 such jumps are gaps of the road.

## Open

- Sound across a cut between two videos.
- ~~Whether the route world should use the native video layer (ADR 0144) on macOS.~~ It does: [ADR 0158](0158-the-route-world-shows-its-videos-by-the-native-layer.md).
