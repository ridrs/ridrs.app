<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: The Route's Scenery in Godot

The decision: [ADR 0166](../../decisions/0166-godot-draws-the-route-scenery-under-the-page.md).

Godot's editor build (4.7) lies in `tools/godot/Godot.app` beside the checkout, or `RIDRS_GODOT` names its binary. First, without the app: `pnpm check:godot-route` (the test route), then with a real route and its terrain, such as `pnpm check:godot-route <route.gpx> <terrain.pmtiles>` of the Ötztaler; each says that Godot builds the road as the road view does.

Then check on the Mac (run the app with `tauri dev`, see [getting started](../../guide/getting-started.md#the-native-app)), on mains power (WebKit runs at 30 Hz in Low Power Mode, see [debugging](../../agents/debugging.md)), on the built-in 120 Hz display. Ride a GPX route with videos and terrain, such as the Ötztaler Radmarathon, with a real smart trainer or the developer companion's simulated trainer:

- At the start the route world says the road is loading, then shows Godot's road under the page: the HUD, the route box and the buttons stay above it.
- Where a video covers the route it plays above the road; between the videos the road runs on, at the place the video left (compare a bend before and after a video).
- The road, the terrain, the tunnels and the bridges look as in [the terrain's check](route-terrain.md): no gaps between terrain pieces, no flicker of the road on the terrain, the km posts on the right.
- It moves smoothly at the ride's speed; resizing the window keeps the road filling the world's area.
- G opens the road window with its own Godot ([the road window's check](road-window.md)).
- Finishing the ride stops both Godot processes (Activity Monitor shows no `Godot` left).
- With `RIDRS_GODOT` pointing nowhere, the route world says the road needs Godot and rides the videos and the profile.

`RIDRS_PROFILE=1` makes Godot print its own time per frame to the app's log (`godot: ridrs route: … ms a frame`). Record the route, the frame time, Godot's memory in Activity Monitor and anything that lags, jerks or looks wrong. Without a display, the calls run in `tests/features/ui/route-scenery-godot.feature`.
