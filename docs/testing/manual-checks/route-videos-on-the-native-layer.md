<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: Route Videos on the Native Layer

The decision: [ADR 0158](../../decisions/0158-the-route-world-shows-its-videos-by-the-native-layer.md).

Check on the Mac (run the app with `tauri dev`, see [getting started](../../guide/getting-started.md#the-native-app)), on mains power and on the built-in 120 Hz display, with a real smart trainer or the developer companion's simulated trainer. Download a Scenic GPX route with videos, such as the Ötztaler Radmarathon, and ride it:

- Before a video's stretch the road shows; at the stretch the road fades out and the video shows. The route world's area reads `data-output="layer"` (debug bridge).
- An HDR video shows as bright as in the video world.
- Where the video ends, the road fades in over the video's last picture, without a black frame.
- Across a jump inside a video the road carries the ride, and the video goes on beyond it.
- At a cut to the next video the picture cuts without a black frame or a flash of road.
- The HUD and the controls stay above the video.

Record the route, the stretches ridden, `data-output` at each, and any black frame, flash of road or stutter. Without a display, the choices run in `tests/features/world/route-video-layer.feature`.
