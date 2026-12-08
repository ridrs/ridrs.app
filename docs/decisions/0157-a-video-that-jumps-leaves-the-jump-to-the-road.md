<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0157: A Video That Jumps Leaves the Jump to the Road

Status: proposed on 2026-12-08, on the maintainer's request. Phase 4 of the plan `plans/routen-mit-videos.md` (kept outside the repository); follows [ADR 0155](0155-videos-play-along-a-gpx-route.md) (videos along a GPX route) and builds on [ADR 0062](0062-smooth-video-time-from-the-gpx-track.md) (the smoothed video time).

## Context

Since ADR 0155 the videos of a Scenic route play at their stretches and the 3D road between them. A video was mapped onto its stretch as one piece: where it cut forward, or its camera left the route for a while and came back further on, the picture ran on through the jump, smoothed across it, and showed what was not the route. The plan asks for such jumps to be gaps the road carries the ride across (D4: from 80 m of the route on), for a measurement per ride of how much of a route was video, and for the remaining polish of section 5 and 7: the hint that a video ends, and stretches placed on the route's own line rather than by the metres the source measured on a simpler one. Its last risk asks for a minimum level of localization for the videos of a route.

## Decision

1. **A jump splits a video into pieces** (`projectVideoOnRoute` in `@ridrs/ride`). Where the route's distance between two points of the video's track that are kept grows by more than 80 m, and points were left out between them (beside the route, behind the last) or the camera would have been faster than 108 km/h, the video jumped: the piece ends at the one point and the next begins at the other. Each piece is smoothed on its own (σ 4 s), so the smoothing reaches across no jump. The first and the last piece reach the stretch's ends where they are within 80 m of them; a piece shorter than 100 m is left to the road. `routeVideoTimeAt` gives no second where no piece covers the metre, and the road shows there. A track with sparse points whose camera speed is plausible is one piece.
2. **Each piece is opened and read ahead on its own**, as a video is (ADR 0155): the next piece of the same video is ready beyond the jump, at the price of a second reader of the same file for a while. From the video to the road and back the picture fades.
3. **The world says that a video ends** within 200 m of where the road comes: "Video ends" / "Video endet" in place of "Video in 1.4 km". Not where another video follows at once.
4. **A stretch's ends lie where its points are on the route.** Scenic measures a stretch's metres on its line of at most 4000 points and scales them to the GPX's length; with each stretch it names the point where it begins (`at`). The route world projects that point onto the route within 500 m or 1 % of the metres either way, whichever is more, and takes the metres as they are where the point lies more than 50 m beside the route.
5. **Each ride measures what it showed of its videos** and logs it as one line when it ends: the share of the distance ridden with a video seen, the spells of road between and beside the videos and the longest, how long after a piece began its first picture was seen (median and longest), and how many pieces were ridden through without their picture. Each video placed logs the share of its stretch it shows and in how many pieces.
6. **No minimum level in the app.** Scenic lists a route's video for the app only where the video is in the ride catalog, at Lokalisierungsstufe 3 or better with a package (`catalogTracks`, ADR 0153); any other is a gap of the route already. The app adds no rule of its own.

## Consequences

- A cut in a video is no jump of the ride and no picture of somewhere else: the road shows across it.
- A video whose GPS is poor for a while shows the road there rather than a picture that runs ahead or lags.
- The log of a ride says how well a route's videos cover it, a basis for the editor's share of a stretch that is really video (section 10 of the plan).

## Open

- Showing the share of a stretch that is really video in Scenic's route editor: it needs the video's full track there, which only the app has.
- The video stretches in the ride's elevation profile (section 5 of the plan).
