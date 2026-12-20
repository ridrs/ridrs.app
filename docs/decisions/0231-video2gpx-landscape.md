<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0231: The 3D landscape of a video2gpx route

Status: proposed on 2026-12-20.

## Context

The 3D world of a route has so far been built only in an experimental branch. There it is coupled to camera registration, video analysis, fusion and point clouds. Only the landscape is settled: the terrain around the route, the road and how the two fit together. On the Amalfi coast the road profile (the Campania 3D road axis) and the MASE LiDAR terrain contain the same road terrace, in the right place, but about one metre apart in height. Along the route the gap varies between −1.3 and +2.9 m. Absolute heights do not matter for the simulator; the grade and a coherent landscape do. Checking camera poses against the video also needs the horizon: ridges and mountain silhouettes kilometres beyond the corridor.

## Decision

A separate pipeline step `world-landscape` (`rsm/pipeline/world_landscape.py`) builds the landscape of a finished run from local caches only, without downloads:

1. **Corridor:** tiles of 32×32 cells, 2 m apart (coarser on long routes), within 240 m of the route. Laser terrain comes first (MASE LiDAR 2×2 and the laser sources in the catalogue), then the regional DTMs, then Copernicus GLO-30.
2. **Road:** per station the profile height, the offset of the driving line from the road axis, the half width, the curvature and the structure. The half width comes from laser cross sections, the mapped width, or in Campania the official AC_VEI carriageway polygons.
3. **Lift:** the terrain follows the road. The gap between the road profile and the terrain at the driving line excludes bridges and tunnels and is smoothed over 100 m along the route. It applies in full up to 40 m from the route and fades out by 150 m. Ground less than 3 m above sea level is lifted proportionally less. The tiles store the lifted heights; `surface()` gives the same landscape with the carriageway laid in, as a height function.
4. **Water:** the sea from the OSM coastline and mapped lakes from the route's OSM extract, meshed against the road. Tiles that touch water get their shore heights (`bank`), more tiles complete nearby opposite shores within the sample budget, and coarse far water (`offshore`) covers the rest. Without a readable map the landscape is built without water and marked so. Shore heights are lifted with their vertices.
5. **Horizon:** two rasters, 2 m within 1.6 km of the route and 20 m within 25 km of its centre, with the same source priority. They are written next to the run as `world/horizon.npz` and are not lifted. Laser heights are kept as they are. Elsewhere the coarser model is shifted by the local laser-minus-model offset (smoothed over 300 m, faded out over 1.5 km beyond the laser), so there is no step where the laser ends. Corridor cells without laser take these aligned heights too.

The camera, video, fusion and point-cloud steps of the experimental branch are not part of this step.

## Consequences

- One implementation of the lift: the preview no longer has to lift the terrain itself.
- On Amalfi (first five minutes) the step reproduces the experimental corridor and road exactly. The lifted landscape differs from the experimental surface by 2 mm in the median and 3 cm at the 99th percentile. The only exception is where the nearest station switches between two hairpin legs, because the lift is taken at the grid vertices.
- In the distance the horizon is almost entirely Copernicus. Copernicus is a surface model with trees and roofs, about 4 m above the laser terrain. That suits silhouettes, but not near ground.
- With water the first five minutes of Amalfi give the same 71 wet tiles, 85 far-water patches and 812 shore points as the experimental branch.
- Stage 5 of the app shows the landscape in the Godot preview ([ADR 0232](0232-video2gpx-landscape-preview.md)).
