<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0243: Preview nearby OSM roads on LiDAR terraces

Status: proposed on 2026-12-21.

## Context

The [landscape](0231-video2gpx-landscape.md) already shows terraces in the laser terrain. Authors want to see how nearby roads affect the view from the route and in free flight. The complete route can use a grid wider than a road.

## Decision

Use the project's cached OpenStreetMap graph in `out/map/graph_real.npz` within 240 m of the ride. Collapse opposite directions and join compatible sections at shared degree-two nodes. Leave clearance for the ride and skip mapped bridges and tunnels. The preview needs no external imagery. Aerial views can serve as visual comparisons only.

[Trace the terraces](../../apps/video2gpx/research/route-shape-matching/rsm/pipeline/world_streets.py) at roughly four-metre intervals along each road. Sample native laser data across the axis at one-metre spacing before reducing the terrain grid. This spacing can include interpolated samples. Compare strips of three heights, with a centre up to four metres either side of the mapped axis. Where the scan intersects a nearby parallel road, split the search window halfway between their OSM axes. Keep the original axis available at a shared node. Dynamic programming penalises lateral jumps and abrupt grade changes. Between reliable sections up to 24 m apart, accept rougher cross sections only with laser support at every station. Split at voids and excessive steps.

Use mapped widths where available. Otherwise start with lane counts or class estimates and constrain them to the visible shelf. Limit sideways movement in bends to keep adjacent sections in order. Fit height against the resulting horizontal distance and penalise sudden changes of grade. Keep the terrain's vertical correction, limiting changes along each street because the nearest ride station may switch between arms of a hairpin.

Store each independent run as `streets` samples of east, height, south and half width in metres. Grids coarser than two metres also carry `streetBanks`, the left and right laser height differences relative to each station, 2.35 m outside the estimated pavement. A missing measurement is null. The [Godot preview](0232-video2gpx-landscape-preview.md) cuts all strips into one terrain mesh. The optional bank measurements correct the coarse terrain locally, fading back to the tile. Between secondary road stations the renderer uses monotone cubic heights. It rounds changes of grade while preserving each station and keeps the ride profile linear between its samples. The secondary pavement and adjoining slopes use separate material tags in UV2.y. Only the ride has a painted axis, a video clock and an exported profile.

## Consequences

Older landscapes still load and need one rebuild to include streets. Coverage depends on the road classes in the project graph and the local laser cache. Junctions can overlap or stop short. A checkbox rebuilds the preview mesh from the same saved landscape, which can take several seconds on a long route. The [repeatable preview check](../testing/manual-checks/video2gpx-camera.md#nearby-streets) uses the same Godot renderer with and without the layer.
