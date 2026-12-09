<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0160: The Road View Draws a Smoothed Line, Built Ahead on the Route's Grid

Status: proposed on 2026-12-10, on the maintainer's request (steps A–C of the [study of smooth GPX routes](../research/smooth-gpx-routes-study.md)). Amends [ADR 0154](0154-a-route-world-that-rides-a-gpx-as-a-road.md), point 1.

## Context

The road view of the route world (`@ridrs/road-view`, ADR 0154) drew the route's GPX as it is: linear between its points, a cross section every 2 m counted from where the road was built, its right vector from the chord between neighbouring sections, the camera on that polygon. A route's GPX from video2gpx `route-elevation` is an OSM way resampled every 5 m, with heights rounded to 0.1 m. Measured on the Ötztaler Radmarathon (228.9 km):

- **The road's edges break at OSM's nodes**: a gentle curve is 10–30 m straight, then a corner of 2–10° (vertex turns p90 7°, p99 23°).
- **The eye bobs** on the heights' steps: on a 1 % climb the gradient flips between 0 % and 2 % every one or two points. At 8 m/s, 2.8 % of the frames have a jump of the eye's vertical speed of up to 0.11 m/s, every 0.6 s: the artificial periodic jerk.
- **The view jerks** at the corners: yaw acceleration p99 10 °/s² at 8 m/s, 30 °/s² at 14 m/s, in spikes.
- **Every 300 m the road was built anew** in one frame (1860 m of road, 2–13 ms), its sections at another phase, so the edges in a curve moved, and the plain under it jumped by whatever the lowest point of the new window gave (3 m on a 1 % climb, 22 m on 7.5 %), with the ground's outer edges.

## Decision

1. **A smoothed line, for the view only.** `SmoothLine` (`packages/road-view/src/line.ts`) samples the GPX every metre of its distance and smooths the place with a Gaussian of σ 6 m and the height with one of σ 25 m (3 σ reach), the GPX continued beyond its ends by its point reflection, so that a straight end stays straight and the line reaches the ends. Between its samples the line is a Catmull-Rom curve, so its direction does not step at a sample either. It keeps the GPX's distance: the line at `d` m is the GPX around `d` m. It is computed in chunks of 256 m as the view asks for them, 32 chunks kept; a sample depends only on the GPX around it. **The rider's place, the terrain the physics reads, the recording and the FIT stay the GPX's**: no physics result changes, and a replay is unchanged.
2. **The road and the camera on the line.** A cross section's centre is the line's point, its right vector across the line's direction there, not a chord. The camera stands on the line and looks at the mean of its points 20 to 65 m ahead, every 5 m (was 4 points).
3. **Cross sections on the route's grid.** Every 2 m from the route's start, every metre where the line turns more than 0.25°/m, and at the route's end. Which distances get one depends only on the route: a road built from elsewhere has the same sections where it reaches.
4. **The next road built ahead.** `RoadWindow` keeps the road built for the rider from `at` m on (60 m behind to 1800 m ahead, its ends on the grid) and builds the next one, for `at + 300` m, 150 m a frame. Only where the rider jumped, or went back behind the road's start, is a road built at once.
5. **The plain follows the rider.** The plain lies 2 m below the lowest point of the line from 60 m behind the rider to 1800 m ahead (`plainAt`), computed every frame: it moves with the rider, without a jump. The ground's outer edges and the plain are placed at that height by the vertex shader (a vertex's `ground` attribute: −1 or 1 for the outer edge on that side, 2 for the plain; `groundAt` is the same in TypeScript), so the plain moves without building the road anew.

The Gaussian is own code, as the video time's is (ADR 0062): a few lines of domain smoothing over the route's distance, not a generic helper worth a library. A spline library (a centripetal Catmull-Rom of the GPX's points) was the alternative; it would keep OSM's corners as places the curve must pass through, and the line would still bend sharply there.

## Consequences

- Measured on the Ötztaler, 20 min at 8 m/s and 14 m/s, 60 frames a second: the eye's vertical speed jumps by at most 0.002 and 0.004 m/s (was 0.11 and 0.22 m/s at p99); yaw acceleration p99 1.3 and 4.3 °/s² (was 10.4 and 29.7); the plain moves at most 9 and 16 mm a frame; a frame builds at most 150 m of road, in under 3.1 ms in Node.
- The line lies within 1 m of the GPX at p99, up to 4.7 m in hairpins and at the Ötztaler's out-and-back near km 81.5, whose 180° turn it rounds. The road is drawn there, the rider's place is the GPX's: the position in the FIT is at most that far from what the road shows.
- What is felt (the gradient over 20 m of the GPX) and what is seen (the height smoothed over σ 25 m) can differ on a short ramp. Whether the physics should take the smoothed height too is open: it changes physics results, so a replay must take the line it was ridden on.
- Up to twice as many cross sections in curves: the road around the rider has 32 000 to 48 000 vertices on the Ötztaler's first 60 km (was 30 720, plus the plain, which is now drawn on its own). The swap to the next road still uploads it to the GPU in one frame.
- The videos' cadence (frames held 4 or 5 refreshes at a slow playback rate) is not touched; it is step D of the study.

## Open

- Whether `route-elevation` should write heights with more than one decimal (the line removes the steps anyway; other consumers would gain).
- Whether the physics should read the smoothed height.
