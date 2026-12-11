<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0170: Turning Round onto a Video of the Same Road

Status: proposed on 2026-12-10, on the maintainer's request ("if there is a video the other way, I want to turn round with the R key"). Builds on [ADR 0169](0169-turning-onto-another-video-at-a-junction.md) (turning onto another video at a junction) and [ADR 0108](0108-activity-menu-over-the-ride.md) (a route changed during a ride).

## Context

ADR 0169 lets a rider turn onto another video where it crosses or forks off. A video of the same road ridden the other way is deliberately no junction there: it never leaves the road. Yet it is exactly what a rider needs to turn round: Lahntal–Marburg and Marburg–Lahntal are one valley road filmed both ways; Menée 1 and Menée 3 share 8 km of the Col de Menée the other way.

## Decision

1. **Stretches, not points.** `findReversals` in `@ridrs/ride` finds where another track runs this one's road the other way: samples every 5 m, a point of the other within 20 m whose heading differs by ≥ 150°, in an unbroken run in which the other's metre never rises, of ≥ 50 m. A stretch is kept as knots every 100 m that pair metres along this route with metres along the other, linear between them; knots with less than 1 km of the other route left are dropped (as ADR 0169's minimum).
2. **In the same index.** `route-junctions` keeps the stretches beside the junctions: `route.junctions` gains `reversals: [{ offer, knots }]`, `videos/route-junctions.json` goes to version 2 (an index of version 1 is found again once), and they are kept and found again incrementally like the junctions.
3. **R, or the button.** Where the rider is on such a stretch and the other route's video is ready to be joined in the middle, the video world shows a button at the bottom: "R  Turn round · <route>". R (no modifier, not typed into a field) or the button, reached with the arrows and Enter like the ride's other buttons (AGENTS.md, rule 12), turns round at once. Of several, the one with the most of it left is offered.
4. **A turn like any other.** Turning round publishes `activity.world-requested { world: { landscape, route, entry } }` with the entry at the rider's metre (ADR 0169, decision 2): recorded, replayed and continued like a turn at a junction. The picture cuts.
5. **Readied like the ways.** The briefing and the video world ready the videos of the stretches with those of the junctions (ADR 0169, decision 7).

## Consequences

- A video route filmed both ways becomes a road the rider can ride back and forth.
- The index takes longer: on the 29 routes of stage 0 the stretches add 2.4 s (76 stretches) to the 3.7 s of the junctions, once per change of the routes.
- The video of the route turned round onto is not opened ahead, as the moment is the rider's: it is opened at the turn, and the picture takes as long as a route's start to show.
- R is the video world's: no other plugin of the ride uses it. A controller reaches the button with the arrows.

## Open

- A rider who turns round at a junction card's place gets the turn round, not the card's way.
- A track that is wrong where it runs (a video mapped onto a parallel road) offers a stretch that is not there; the same check as ADR 0169's frames applies.
