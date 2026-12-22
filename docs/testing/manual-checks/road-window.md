<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: The Road Window Beside the Video

The decision: [ADR 0162](../../decisions/0162-the-road-in-3d-in-a-window-beside-the-video.md).

Check on the Mac (run the app with `tauri dev`, see [getting started](../../guide/getting-started.md#the-native-app)), on mains power. Ride a GPX route with videos, such as the Ötztaler Radmarathon, with a real smart trainer or the developer companion's simulated trainer:

- G opens a second window with the road in 3D, drawn by a Godot of its own under the window's page ([ADR 0166](../../decisions/0166-godot-draws-the-route-scenery-under-the-page.md)); the main window keeps the focus and the video plays on.
- On a route with terrain (see [the terrain's check](route-terrain.md)) the window shows the same terrain, tunnels and bridges as the route world.
- The road in the window moves with the ride, smoothly, at the place the video shows (compare a bend or a junction in both).
- The window can be moved to a second display and resized; the road fills it.
- G in the main window, G in the road window and the window's close button each close it; G afterwards opens it again.
- Finishing the ride closes it, and its Godot ends with it.
- ⌘G and G typed into a text field do nothing to it.

Record the route, the distance and anything that lags, jerks or does not match. Without a display, the calls run in `tests/features/ui/road-window.feature`.

Hold G long enough for keyboard repeat. Exactly one window should open. Close it while Godot starts and reopen it on a different route. Close the road window first and check the main picture, then repeat with the main ride ending first. Record the order, any stale picture, and the number of Godot processes after each close.
