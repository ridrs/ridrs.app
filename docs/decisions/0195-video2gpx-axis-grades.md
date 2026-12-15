<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0195: Check grades on official 3D road axes

Status: proposed on 2026-12-15

## Context

Near km 6.915 on Amalfi the matched road descends while the central LiDAR terrain samples rise. On that same road the next abrupt step rises 3.44 m over 6.26 m. Smoothing can conceal such a step. Fixing both heights just outside a short warning keeps the correction inside the depression.

## Decision

Test absolute rise over horizontal distance on the original segments and on the 5 m route grid. Above 20% exclude the elevation from both direct matching and connected paths. Keep the geometry for matching so a lower parallel road cannot win just because the chosen road has an invalid elevation. Above 10% up to and including 20% check neighbouring increments. Isolated steep steps lose support. Sustained steep ramps remain eligible, with high confidence requiring agreement with local LiDAR grades. This updates the jump and gap rules of [ADR 0190](0190-video2gpx-road-axes.md).

When the discarded step is part of a larger disagreement, look for direct road observations agreeing with the LiDAR line on both sides. Allow the [terrain fusion](0191-video2gpx-elevation-evidence.md) to use the line between those anchors only with sustained local support and clear structure and video checks. The [review policy](0194-review-elevation-by-route.md) still applies to remaining conflicts. The comparison GPX never supplies heights.

## Consequences

The checks apply to ascent and descent. A genuine steep road can lose direct support, especially where survey points are sparse. Short gaps may be interpolated and other sources can take over. The separate 18% output limit remains in place. The pipeline revision invalidates stale profiles. Profile calculation and direct GPX export use the same checks.
