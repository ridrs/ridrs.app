<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0187: Compare GPX elevations by position in Video2GPX

Status: proposed on 2026-12-14

## Context

A route hint can contain heights. Comparing them with the elevation model helps a rider spot a noisy climb or an unexpected descent. The video may start partway along the GPX, take a shortcut or follow the route backwards. Comparing equal distances from the two starts can put different hills side by side.

## Decision

Use the detected route's distance axis in both charts. For each sample, project the detected position onto the nearest GPX segment with elevations within 50 m. Interpolate the reference height on that segment. Measure each grade over a centred 50 m window along its own path, shortening it at the ends. Show the sign in the direction of the ride.

Keep the comparison in Video2GPX's presentation layer. The estimator, stored elevation profile and exports continue to use the calculated heights.

## Consequences

The reference works with existing project hints and without a terrain download. Missing elevations, separate track segments and distant detours leave gaps. At crossings or closely spaced parallel roads the nearest segment can be ambiguous. The reference is a visual aid for review.
