<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: Smooth Rendering

How the feature came about: [Phase 7 smooth rendering](../../history.md#phase-7-smooth-rendering).

Check (run the app with `tauri dev` or `tauri android dev`, see [getting started](../../guide/getting-started.md#the-native-app)) on the Mac and on an Android phone (e.g. a Pixel 8), with a real smart trainer or the developer companion's simulated trainer:

- The road markings move smoothly from the first seconds of the ride. Riding faster makes them move faster; on the demo course's climb they slow down.
- Hide the app and show it again: the markings continue at the right place, and speed and distance were not affected.
- At ride finish the landscape logs `Landscape presentation at ride finish: {frames, exact, interpolated, held, none}` (WebView developer tools console).

Record the platform and its display refresh rate, the share of `held` frames at ride finish, visible stutter (yes/no), and frame drops from the WebView's developer tools, if available. This is the evidence for or against moving the physics to a Web Worker later. Without hardware the same composition runs in `tests/features/apps/ride-with-moving-road.feature` with the `simulated-trainer` fixture and a 60 FPS frame source.

## Route widget

On a downloaded route with a hairpin, ride at climbing speed and then at descending speed. Watch the position relative to the road at trainer distance. The map should move between world reports, turn continuously through north and stay fixed when paused. Confirm the lime track reaches the marker. Without tiles, the marker should move along the tilted track.

Check that the remaining distance clears the elevation trace, counts down in metres below 100 m and leaves the attribution legible. [Jump along the route](teleport.md) and verify that the map settles immediately at the new bend. Open and close the overview with M.

Record the route, speed, display refresh rate, live or offline map and the distance of any visible stutter, drift or text overlap.
