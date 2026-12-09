<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: The Terrain Around a GPX Route

The decision: [ADR 0163](../../decisions/0163-the-road-view-draws-the-terrain-of-a-route.md).

Prepare: write the terrain of a route with video2gpx (`python -m rsm.pipeline route-terrain --gpx route.gpx --dest terrain.pmtiles --elevation-report report.json`, see `apps/video2gpx/research/route-shape-matching/PIPELINE_CLI.md`) and put `terrain.pmtiles` beside the route's `route.gpx` in the media folder (`videos/<route>/`). Or: upload it in Scenic's route editor („Gelände hochladen“) of the route made from the same GPX, publish the route, and download it in the app; its size in the route's details is the GPX's and the terrain's.

Before riding, check the file without a display: `pnpm check:route-terrain <route folder>` reads `route.gpx` and `terrain.pmtiles` of the folder as the route world does. It fails where the terrain does not lie 0.1 m under the road (p95 above 0.1 m, any place above 0.5 m, tunnels and bridges left out), where the road has no terrain, or where a piece around the rider gets no heights. It also counts the tunnels longer than 60 m with no terrain above their middle (galleries, or a terrain model that follows the road), and says how long building all pieces anew takes.

Check on the Mac (the maintainer runs `tauri dev`, see [getting started](../../guide/getting-started.md#the-native-app)), on mains power, riding the route where the road shows, such as the Ötztaler Radmarathon:

- The road lies on the terrain: no wall beside it, no road in the air or sunk into the slope.
- The mountains around stand where the video shows them, far ones fading into the fog.
- Near the rider the slopes are detailed; moving on, no piece pops, flickers or leaves a gap.
- A tunnel: the cut leads to a portal, the road runs into a closed tube and out at the other portal; the mountain stands over it.
- A bridge: railings either side, a deck under the road, piers down into the valley (their foot may float over a valley deeper than 80 m).
- The credits of the terrain's sources show in a corner.
- A frame takes no longer than without terrain (no stalls); note the frame time.

Record the route, where something looks wrong and the frame time. Without a display, the terrain's geometry runs in `tests/features/world/route-terrain.feature`.
