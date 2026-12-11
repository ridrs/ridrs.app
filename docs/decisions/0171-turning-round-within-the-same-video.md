<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0171: Turning Round within the Same Video

Status: proposed on 2026-12-11, on the maintainer's request, after measuring the media set. Extends [ADR 0170](0170-turning-round-onto-a-video-of-the-same-road.md) (turning round onto a video of the same road).

## Context

ADR 0170 offers turning round onto another video that runs the road the other way. Many videos ride a road out and back themselves: up a pass and down the same road. Measured on the 29 routes of the media set, 4 do so for kilometres (Col de Rousset 28 km of its 49, Col de Menée 2 and 3 about 16 km each, Tenerife the last 5 km); 4 more show stretches under 1.5 km, mostly hairpins, roundabouts or an inexact track.

## Decision

1. **The route's own track as one more.** `findReversals(from, others, self)` also compares the track with itself: a point of the way back within 20 m, heading the other way (≥ 150°), at least 200 m away along the route. A stretch must be at least 300 m long (hairpins are shorter) and leave 1 km of the route after the turn, as for another route. It is kept as a reversal onto the route itself.
2. **The same index and the same R.** `route-junctions` passes each route's own key; the index file goes to version 3, so that it is found once more. The video world offers the route itself like any other; R or the button turns round.
3. **A turn onto the route itself** is `activity.world-requested` with the same route and another entry. The video stays open: the video world sets up the route anew from the entry, and the junction card starts afresh there, with none of the junctions ahead passed.

## Consequences

- On the media set: 12 stretches on 5 routes (Col de Rousset, Col de Menée 2 and 3, Tenerife, Sa Calobra, the last 0.6–0.7 km and unchecked), in 0.5 s; the Ötztal's short stretches drop out at 300 m.
- An inexact track that crosses back on itself for 300 m offers a turn that is not there; the frame check of ADR 0169 applies.
