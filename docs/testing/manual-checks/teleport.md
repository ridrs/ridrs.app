<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: Teleport from the Route Profile and the Maximized Map

The decisions: [ADR 0164](../../decisions/0164-teleport-the-ride-from-the-route-profile.md), [ADR 0179](../../decisions/0179-maximize-the-route-map-with-m.md).

Check on the Mac (run the app with `tauri dev`, see [getting started](../../guide/getting-started.md#the-native-app)) with a real smart trainer or the developer companion's simulated trainer. Have at least two nearby video routes downloaded, and ride a video route and a GPX route with videos, such as the Ötztaler Radmarathon:

- The elevation profile at the top right shows a pointer cursor; the mini-map above it also shows a pointer cursor.
- A click far ahead in the profile moves the rider marker in the profile and on the map there within a moment, and the remaining distance follows.
- Pressing `M` (or clicking the mini-map) opens the big north-up overview map over the HUD, fitted to the route, with pan and zoom working smoothly on OpenFreeMap tiles.
- Other downloaded video routes appear in sky-cyan beneath the active white route (and border the stretches of a GPX route covered by downloaded videos); hovering a road shows the route or video title and distance in km.
- Clicking on the active route on the big map teleports the ride to that place and keeps the big map open; clicking behind the rider moves the ride back and updates the gradient promptly.
- Clicking on another video's track away from the active route switches the ride onto that video at the clicked spot, and the big map updates to follow the new route.
- Pressing `M` again, pressing Escape/Back, or clicking the close button minimizes back to the mini-map.
- The video, or the road, shows the new place: the video seeks there without a long black frame, the road loads the terrain there.
- The ride goes on with the speed it had; the trainer's resistance follows the new gradient within a few seconds.
- After a cut of a video route, a click near the route's end lands near the end of the video.

Record the route, where you clicked (on the profile, on the active route in the big map, and on another video), the distance shown before and after, and how long the video or road took to show the new place. Without hardware, `tests/features/physics/teleport.feature`, `tests/features/ui/route-box.feature`, `tests/features/ui/maximize-route-map.feature` and `tests/features/recording/replay-a-teleport.feature` run the same parts.
