<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0154: A Route World That Rides a GPX as a Road in 3D

Status: proposed on 2026-12-07, on the maintainer's request. Point 1 amended by [ADR 0160](0160-the-road-view-draws-a-smoothed-line.md): the road view draws a smoothed line, built ahead on the route's grid. Phase 2 of the plan `plans/routen-mit-videos.md` (kept outside the repository); follows [ADR 0153](0153-scenic-routes-ridden-by-their-gpx-in-the-list.md) (routes of the kind `route`) and builds on [ADR 0044](0044-ui-landscape-as-world-sensor-and-spatial-layer.md) (the world is the sensor) and [ADR 0093](0093-files-dropped-onto-the-window.md) (files dropped onto the window).

## Context

Since ADR 0153 a route of ridrs Scenic, such as the Ötztaler Radmarathon with its dense LiDAR heights, can be downloaded as its GPX, but not ridden: the world it names, `ui-world-route/landscape`, did not exist. Every world of the app so far is a video (the GPX belongs to the film) or a course of the demo landscape. A route that is ridden by its own GPX needs a picture where it has no video: in phase 2 everywhere, later between the videos assigned to it. The plan asks for a simple road in 3D, not a landscape, that works offline on every platform and can later be swapped (Godot) without changing the world. The rider also wants to ride a GPX of their own (D6 of the plan).

## Decision

1. **`@ridrs/road-view`**, a package that draws a route as a road: a band of asphalt 6 m wide with edge lines and a dashed centre line along the track, at the track's elevations, ground falling from it to a plain below the lowest road around the rider (a road high above the plain runs on a ridge, so distant switchbacks read as a mountain), lit by a fixed sun, a km post every kilometre, a sky and fog, seen from 1.6 m above the road and looking at the mean of the road 20 to 65 m ahead so that curves turn the view softly (since 2026-12-10 from a cyclist's line, 1.8 m right of the centre and 1.2 m in from the right edge, about 1 m inside the edge line, looking along that line; Godot's `camera_at` the same; 0.65 m from the edge was tried first and rode too far right). It gets only the route's `Track` (`@ridrs/ride`) and the distance to show. Its geometry is pure and tested; the road around the rider (60 m behind, 1.5 km ahead) is built in a local frame, anew every 300 m, so 32-bit floats stay precise on a route of 230 km. It draws with WebGL 2 itself, about 200 lines, with no new dependency; where there is no WebGL 2 it draws nothing.
2. **`ui-world-route`**, the world `ui-world-route/landscape`. Like the video world it finds the offer whose world names the ride's route in `route.offer`, reads its `route.gpx` (`parseRouteLine` in `@ridrs/ride`: a route's line without times, a missing elevation taken from the point before) and is the ride's sensor (ADR 0044): the terrain window ahead and the rider's place, from the route's track, so trainer, recording, FIT and replay follow the GPX. It draws the road at the presented distance every frame and says "Route complete" at the end. The `WorldPublisher` of the video world moved to `@ridrs/ride` for both worlds.
3. **A route of the kind `route` is ridden like any other**: Go on the ride page, the next ride in the menu, the briefing and the ride menu offer it; the exclusions of ADR 0153 (point 4) are gone.
4. **Own GPX files** are routes of `route-source-local`: dragged onto the window or chosen with "Import GPX route" in the section Scenic, a `.gpx` is copied as the route's `route.gpx` in `videos/route-source-local/<id>/`, listed with its length, its climb, a profile and its categorised climbs (ADR 0070), and ridden in the route world. `file-drop` asks the providers of `route.import` about a dropped `.gpx` as about a ZIP; the drop layer calls it a GPX route.

## Consequences

- The Ötztaler can be ridden on the trainer once Scenic serves its GPX (ADR 0153), and any GPX a rider has.
- The gradient is only as good as the GPX's elevations: a GPX from a planner with coarse or noisy heights gives a jagged ride. video2gpx's `route-elevation` makes dense, smooth ones; ridrs does not smooth a route's heights for the physics (the road view draws them smoothed since ADR 0160).
- A world that loads its route after the ride moved takes the distance it finds for the start of a switch mid-ride (ADR 0108), as the video world does. The route world keeps its route while other fields of the offer change, so a favourite or a last ride does not restart it.
- The road has no buildings, trees or terrain; turns ahead are only seen as far as the fog allows (about 1.5 km). A ground model from DEM tiles and signs for climbs are later steps.
- Phase 3 adds the videos along the route, shown where they cover it, with the road between them.

## Open

- Whether the road should follow the rider's lane (keep right) rather than the centre line.
- A picture for the card of an own GPX route.
