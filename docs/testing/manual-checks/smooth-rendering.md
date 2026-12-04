<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: Smooth Rendering

What the feature does: [README](../../../README.md#smooth-rendering-simulation-and-rendering-decoupled).

Check (run the app with `tauri dev` or `tauri android dev`, see [the native app](../../../README.md#the-native-app-start-a-ride-and-see-power-and-cadence)) on the Mac and on an Android phone (e.g. a Pixel 8), with a real smart trainer or the developer companion's simulated trainer:

- The road markings move smoothly from the first seconds of the ride. Riding faster makes them move faster; on the demo course's climb they slow down.
- Hide the app and show it again: the markings continue at the right place, and speed and distance were not affected.
- At ride finish the landscape logs `Landscape presentation at ride finish: {frames, exact, interpolated, held, none}` (WebView developer tools console).

Record the platform and its display refresh rate, the share of `held` frames at ride finish, visible stutter (yes/no), and frame drops from the WebView's developer tools, if available. This is the evidence for or against moving the physics to a Web Worker later. Without hardware the same composition runs in `tests/features/apps/ride-with-moving-road.feature` with the `simulated-trainer` fixture and a 60 FPS frame source.
