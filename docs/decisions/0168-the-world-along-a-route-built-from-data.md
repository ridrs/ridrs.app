<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0168: The World Along a Route, Built from Data

Status: proposed on 2026-12-10 (brief 21, stage 2: the world from data; its first slice, Sölden km 0–3).

## Context

Brief 21 turns the terrain along a route ([ADR 0163](0163-the-road-view-draws-the-terrain-of-a-route.md)) into a world checked against the route's videos. Its decisions W1–W10 were accepted on 2026-12-09: geometry from data, the AI only enriches and judges later (W1); a vector file beside the route, not meshes (W2); data in video2gpx (W3); parametric objects (W5); the score against segmented frames (W7); view only (W9); the world file under the ODbL (W10). Brief 22 moved the renderer to Godot (G8, [ADR 0166](0166-godot-draws-the-route-scenery-under-the-page.md)). Stage 1 measured the frames' lens ([ADR 0165](0165-the-road-view-seen-through-a-videos-lens.md)). On 2026-12-10 the maintainer chose to cut stage 2 as Sölden end to end first, allowed the downloads of the surface model, and left guard rails and walls, which OpenStreetMap barely has there, to the AI inventory of stage 3.

## Decision

1. **The world file** (`world.pmtiles`, [ridrs-route-world-v1](../formats/ridrs-route-world-v1.md)): MVT tiles in one PMTiles v3 file, buildings at zoom 14 within 2 km of the road view's line, single trees at zoom 16 within 300 m. Each feature lies whole in the tile of its centre, so readers need no joins; ids are stable. Its metadata credits OpenStreetMap and the surface model and names the ODbL.
2. **video2gpx builds it** (`python -m rsm.pipeline route-world`, `rsm.pipeline.routeworld`): the building ways from the local OpenStreetMap extract, read in place by pyosmium (a file-backed location index for large extracts); heights from BEV's ALS surface and terrain models at 1 m (`SurfaceModel`, the nDSM = DSM − DTM, by demsrc's COG reader), fetched in the trees' corridor and at each building's centre only; trees as the nDSM's peaks clear of buildings. The road view's line is routeterrain's, so world and terrain agree.
3. **Read like the terrain.** `@ridrs/road-view`'s `World` reads it by byte range (`around`, `groundOf`); Godot's `world.gd` reads it the same way (an MVT decoder in GDScript, which has no library for it) and `pnpm check:godot-route` holds them equal: the same buildings and trees at places along the route, their heights, roofs, corners, crowns and the ground under each building.
4. **Godot draws it** on the terrain: per tile one mesh of buildings (walls from the lowest ground under them up to the roof; gable and hip roofs as planes cut to the footprint, the hips at 45°, the pitch 25° up to 45 % of the height; flat roofs flat) and one multimesh of trees (a spruce of a trunk and a cone, its crown down to 8 % of its height, scaled by height and crown). A tile is built once the terrain under it is read to zoom 15; one tile a frame while riding, all of them before the picture is ready and in the capture mode. The world's shader shares the terrain's air: the earth's fall, the grain fixed to the ground, the class colours.
5. **The route world passes it on.** Where a route has `world.pmtiles` beside its GPX and a terrain, the route world gives it to Godot (`world.godot-view.start`'s `world`) and credits its sources and licence in the corner above the terrain's.
6. **The class score** (W7, part 2): the capture mode draws buildings and trees in classes of their own (`VIEW_CLASSES` sky, terrain, road, building, tree); `@ridrs/same-view`'s `classOverlap` gives per class the overlap of a segmented frame and the view (the frame's distant, rock, grass and terrain count as terrain, its forest as tree); `same-view compare` reports the median per class over the pairs.

**Libraries:** `mapbox-vector-tile` 2.2.0 (MIT, with `protobuf` BSD-3 and `pyclipper` MIT) writes the tiles in video2gpx; `@mapbox/vector-tile` 3.0.0 and `pbf` 5.2.1 (BSD-3, pure ESM, Mapbox) read them in `@ridrs/road-view`. Not chosen: GeoJSON tiles of our own (larger, a format to define), flatgeobuf (a second container beside PMTiles), an own MVT reader in TypeScript (rule 2).

## Consequences

- Sölden km 0–3 (`d7Wd9-VOhpE`): 1336 buildings (1325 gable, 10 flat, 1 hip) and 7331 trees in 119 KB; built in 7.5 min, nearly all of it one pass over the 2.3 GB Alps extract.
- The class score's baseline over the 20 pairs of km 0–2, terrain alone → with the world: sky 0.89 → 0.87, terrain 0.35 → 0.45, road 0.74 → 0.75, building 0 → 0.52, tree 0 → 0.47; the skyline fit 3.92 → 3.61 px, as the trees by the road now stand in the skyline.
- Godot alone at 2560 × 1440 on the M3 Pro with the world: 66–78 fps (70 without). Walls first cut every 0.5 m cost a third of the frame; cut only where the roof bends, they cost nothing measurable, nor do the trees' shadows.
- The fixture `tests/fixtures/terrain/world.pmtiles` is synthetic (make-fixture.py), not derived from OpenStreetMap. Real world files stay in the media folder, as the terrain does.
- Open: the whole Ötztaler (the surface model's downloads, South Tyrol's surface model for the Italian part), land cover and the forests on the slopes beyond the trees' corridor, water, the road window's world, Scenic's download of the world (stage 5), the maintainer's look and frame-rate check in the app; the buildings' look (façades, roof colours, balconies) and the trees' kinds come with the AI inventory (stage 3).
