<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: The Route's Scenery in Godot

The decisions: [ADR 0166](../../decisions/0166-godot-draws-the-route-scenery-under-the-page.md), and for the look [ADR 0167](../../decisions/0167-godot-lights-the-route-scenery.md).

Godot's editor build (4.7) lies in `tools/godot/Godot.app` beside the checkout, or `RIDRS_GODOT` names its binary. First, without the app: `pnpm check:godot-route` (the test route), then with a real route and its terrain, such as `pnpm check:godot-route <route.gpx> <terrain.pmtiles>` of the Ötztaler; each says that Godot builds the road as the road view does.

Then check on the Mac (run the app with `tauri dev`, see [getting started](../../guide/getting-started.md#the-native-app)), on mains power (WebKit runs at 30 Hz in Low Power Mode, see [debugging](../../agents/debugging.md)), on the built-in 120 Hz display. Ride a GPX route with videos and terrain, such as the Ötztaler Radmarathon, with a real smart trainer or the developer companion's simulated trainer:

- Leave while the road is loading, start another route and return to the first. Repeat with the separate road window. Record the route order, macOS version and whether the correct road appears each time. Check for a stale layer, an old failure message or a Godot process left after closing the window.
- At the start the route world says the road is loading, then shows Godot's road under the page: the HUD, the route box and the buttons stay above it.
- Where a video covers the route it plays above the road; between the videos the road runs on, at the place the video left (compare a bend before and after a video).
- The road, the terrain, the tunnels and the bridges look as in [the terrain's check](route-terrain.md): no gaps between terrain pieces, no flicker of the road on the terrain, the km posts on the right.
- The sun lights the slopes from the south-west and casts shadows of the mountains and the railings; the shade is lit by the sky, the far mountains fade into a blue haze.
- The asphalt, the grass, the rock and the snow have a grain that stays on the ground while riding (no swimming, no jump every 300 m), and no shimmer far off.
- A tunnel's mouth is dark from outside. Inside, as in the route's video: light walls, a grey vault with a row of warm lamps, a kerb along each wall with red reflectors, no terrain inside the tube and no light beside the road; the picture brightens within a second after the mouth and the exit is bright.
- It moves smoothly at the ride's speed; resizing the window keeps the road filling the world's area.
- G opens the road window with its own Godot ([the road window's check](road-window.md)).
- Finishing the ride stops both Godot processes (Activity Monitor shows no `Godot` left).
- With `RIDRS_GODOT` pointing nowhere, the route world says the road needs Godot and rides the videos and the profile.

`RIDRS_PROFILE=1` makes Godot print its own time per frame to the app's log (`godot: ridrs route: … ms a frame`). Record the route, the frame time, Godot's memory in Activity Monitor and anything that lags, jerks or looks wrong. Without a display, the calls run in `tests/features/ui/route-scenery-godot.feature`.

Compare the road and controls in a saved picture with the window using the [native screenshot check](route-videos-on-the-native-layer.md#compare-the-saved-picture-with-the-display). Also run the [two closure orders](road-window.md) while Godot loads.
