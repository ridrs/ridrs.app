<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0188: Estimate the two approaches to a short bridge separately

Status: proposed on 2026-12-14

## Context

A terrain grid can put the road on a bank below a bridge. The regularised profile then spreads the apparent climb across the crossing. Even with clean terrain the spline can move part of a climb ahead of its actual start. A rider feels the change in resistance too early.

## Decision

Use the mapped bridge span to fit the grade on each side independently. Exclude the deck and the existing 15 m margin from the observations. For an isolated crossing up to 60 m long, check that the terrain near each end is reasonably level across the road. With clear observations, extrapolate each approach to its deck edge. On steep banks, require a longer trend supported by multiple elevation grids and compatible estimates of the midpoint height.

Connect the edges with a straight deck. Match the regular profile's height and grade at both outer joins. Keep the existing estimate if the fit would erase a supported crest or dip, cross a tunnel, overlap another fit or exceed the grade limit. Apply the correction to the heights before the final grade clamp so that a recalculated profile and an uncached export use the same result.

The desktop GPX export refreshes stale profiles and looks up elevations on the same grid that wrote the GPX. Use the five samples per second in `gpx_points` when available, falling back to `points` for older projects. Include the extra positions recorded at standstill boundaries. A single missing position would otherwise prevent the entire file from receiving heights.

## Consequences

The calculated grade can change close to the crossing. The displayed centred 50 m grade still includes some of the road beyond it. The GPX hint remains a [visual comparison](0187-video2gpx-reference-elevation.md). Routes without a local terrain model keep their existing filter. See the [elevation strategy](../../apps/video2gpx/docs/ELEVATION_STRATEGY.md) for the assumptions and test case.
