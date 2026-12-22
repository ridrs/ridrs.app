<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0279: Take the ride's heights from the LiDAR terrace

Status: proposed on 2026-12-22, on the maintainer's request. Replaces the preference for the 3D road axis in [ADR 0190](0190-video2gpx-road-axes.md) and [ADR 0191](0191-video2gpx-elevation-evidence.md) wherever usable laser terrain covers the road.

## Context

The height profile sampled every terrain model at fixed distances from the route and smoothed the mixture over 60 to 100 m. A route two metres beside the road measured the bank. In Campania the regional 3D road axis had priority and the laser terrain only checked it. The [side roads of the landscape](0243-video2gpx-streets.md) already trace the terrace a road lies on.

## Decision

Trace the terrace along the road axis of the ride and take its heights as the profile. Smooth it with a stiffness of 35 m. Heights come from the laser terrain alone.

Bridges, tunnels, voids and implausible stretches are gaps. A gap takes only its shape from the profile calculated so far. That shape is the grade of the 3D road axis where one is reliable, otherwise the multi-source estimate. The height difference at both ends is spread evenly over the gap, so no step remains. A route without a usable terrace keeps the earlier profile unchanged.

Use the laser models of Austria, Bavaria, Hesse, North Rhine-Westphalia, South Tyrol, Switzerland and the local MASE tiles, and RGE ALTI in France. Leave out the Spanish MDT05: it stores whole metres, and its rounding steps look like terraces.

Author decisions still apply on top. Warnings about a conflict between road axis and laser end where the terrace is measured. A clear contradiction by the video remains visible.

## Consequences

Existing profiles become stale and are calculated again. [Measurements](../../apps/video2gpx/docs/ELEVATION_STRATEGY.md#lidar-terrace) show smaller grade errors on 14 of 15 recorded rides and in every 5 km section of Amalfi. Where terrace and road axis disagree on Amalfi, the terrace is closer to the comparison track each time. The ride and the terrain of the 3D landscape now share a source.

`terrace.ENABLED = False` restores the earlier calculation.

## Open

Austria, Switzerland, South Tyrol, Bavaria and North Rhine-Westphalia have no recorded reference ride. The 2 m Spanish model would need its own download.
