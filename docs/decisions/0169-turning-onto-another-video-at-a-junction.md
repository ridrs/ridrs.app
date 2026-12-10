<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0169: Turning onto Another Video at a Junction

Status: proposed on 2026-12-10, on the maintainer's request; its decisions T1–T9 were accepted as recommended in the brief `ridrs_elephant/prompts/23-turning-onto-another-video.md` (kept outside the repository). Builds on [ADR 0108](0108-activity-menu-over-the-ride.md) (a route changed during a ride), [ADR 0061](0061-video-frames-chosen-by-the-render-clock.md) (the video world) and [ADR 0161](0161-a-fragmented-video-is-opened-by-its-fragment-index.md) (fragmented videos opened by their fragment index).

## Context

A rider rides one video route from its start to its end. Several videos on the device often meet: Grimone and Menée at Menglon, Kühtai and Ötztal at the A12 roundabout. The maintainer wants a choice at such a place to turn onto the other video, without keeping a list of where videos meet: every video route on the device should take part by itself.

Since ADR 0108 the ride's route can change during a ride: `activity.world-requested` is a recorded input, and the worlds anchor the new route at the odometer. But the new route always started at its 0 m.

## Decision

1. **Video routes only** (T1). The routes of the video world (`ui-world-video/landscape`) take part, as junctions and as the routes turned onto. A GPX route's videos are video routes too, and are turned onto as such.
2. **A turn is a change of the route with an entry** (T2). `RideWorld` gains `entry`: m along the route where the ride joins it, absent for its start. A turn publishes `activity.world-requested { world: { landscape, route, entry } }`; nothing else is new on the bus. The video world anchors the route at `odometer − entry`, so its terrain, positions and video follow from the entry; the HUD looks for the rider on the new track at the entry.
3. **Junctions from the tracks' geometry** (T4, `findJunctions` in `@ridrs/ride`). Both tracks are sampled every 5 m; a point of the other track within 20 m (30 m for its first 30 m) meets this one. Per run of meetings:
   - a stretch of ≥ 50 m in opposite directions (> 150°) is the same road ridden the other way, its hairpins included: no junction;
   - a stretch of ≥ 50 m the same way (≤ 30°) is a shared road: a junction where it ends, the fork;
   - else a meeting at 30°–150° is a crossing or turn-off: a junction where they lie closest;
   - else the other track starting on this one, the same way.
   A junction is kept when ≥ 1 km of the other route is left, it lies ≥ 200 m before this route's end, and 200 m after it the other track lies more than 30 m from this one. Junctions within 50 m become one, with an option per route. The side (left, right, straight) is where the other track lies 50 m after the junction.
4. **The index** (T3). The new plugin `route-junctions` watches `route.offer`, reads the GPX of every downloaded video route through `storage.media` and keeps the junctions as the app state `route.junctions` (by the offer's key). It keeps them in `videos/route-junctions.json` with each track's SHA-256: at a start with the same tracks nothing is searched again, and after a change only the routes and pairs it touches are.
5. **The card** (T5, `JunctionChoice` in the video world). From 300 m ahead, or 30 s at the presented speed if that is more, the video world shows the ways at the next junction, left to right, "Straight on" among them. The focus goes onto Straight on once; the arrows move it, and the focused way is chosen; Back leaves the card and rides on. From 50 m ahead the choice holds. When the presented distance passes the junction with another way chosen, the turn is published (T8).
6. **The picture cuts** (T6). The way chosen is opened ahead (its video read ahead in its worker); at the turn the world mounts the other route with it, and the native layer opens anew.
7. **Only ready ways** (T7). A way is offered only when its offer is on the device and its video is readied to be joined in the middle (ADR 0161): the briefing readies the videos of the chosen route's junctions after the route's own, and the video world readies those of the ride's route, one after the other, in the order of the junctions.
8. **After the turn** (T9) the HUD, the profile and later junctions are the other route's; the ride's summary names the route the ride ends on, as after any change of ADR 0108.

### Where this differs from the brief

- The brief put the readying of the fragment indexes into the index's background job. The indexes live in the web view's IndexedDB (ADR 0161), which a host plugin cannot reach; the UI readies them (point 7).
- The brief said the summary keeps the route the ride started on. Since ADR 0108 it names the route of the ride's latest state, the one it ends on; that is kept.
- The brief asked for the index as a background job in the jobs list. Finding the junctions of the 29 routes on the maintainer's device takes about 4 s, and a start with the same routes finds nothing again; no job is shown.

## Consequences

- On the maintainer's media folder (29 video routes) 16 ways at 10 places are found in 3.7 s; one frame of each video at 10 of them showed the same place in 7, a plausible one in 1 and 2 not confirmed, both in Innsbruck (brief, section 4a).
- A turn is an input like any change of the route: the recording holds it and the terrain windows that follow, and a replay needs no catalogue.
- At the turn the physics may read up to about 170 ms of the old route's gradient beyond the junction (≈ 2 m at 40 km/h), as for every window of ADR 0044.
- A continued ride after a turn mounts the route at its entry from the odometer it continues at, as ADR 0108's route change does.
- Scenarios: `tests/features/world/route-junctions.feature` (the index, a real media folder), `tests/features/world/turning-onto-another-video.feature` (the card), the turn in `tests/features/activity/activity-session.feature`; Vitest for `findJunctions`. The picture at the cut is checked by hand ([manual check](../testing/manual-checks/turning-onto-another-video.md)).

## Open

- Going on onto another video where this one ends (Timmelsjoch → Ötztal at Sölden).
- Junctions to and from GPX routes of the route world; U-turns.
- Showing the junctions on the ride page or in the briefing.
