<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: Route Videos on the Native Layer

The decisions: [ADR 0158](../../decisions/0158-the-route-world-shows-its-videos-by-the-native-layer.md), and [ADR 0161](../../decisions/0161-a-fragmented-video-is-opened-by-its-fragment-index.md) for the start.

Check on the Mac (run the app with `tauri dev`, see [getting started](../../guide/getting-started.md#the-native-app)), on mains power and on the built-in 120 Hz display, with a real smart trainer or the developer companion's simulated trainer. Download a Scenic GPX route with videos, such as the Ötztaler Radmarathon, and ride it:

- A route whose first video starts at 0 m, such as the Ötztaler: choose it in the briefing, wait a few seconds, start. The video shows from the start, not after some metres of road. Once more after a restart of the app: the fragment indexes are kept.
- Before a video's stretch the road shows; at the stretch the road fades out and the video shows. The route world's area reads `data-output="layer"` (debug bridge).
- An HDR video shows as bright as in the video world.
- Where the video ends, the road fades in over the video's last picture, without a black frame.
- Across a jump inside a video the road carries the ride, and the video goes on beyond it.
- At a cut to the next video the picture cuts without a black frame or a flash of road.
- The HUD and the controls stay above the video.

Record the route, the stretches ridden, `data-output` at each, and any black frame, flash of road or stutter. Without a display, the choices run in `tests/features/world/route-video-layer.feature`.

## Availability and fallback

Record macOS version, display, reported video availability and the route world's output. On 11–13 the layer lacks the renderer and on 14.0–14.3 the renderer lacks frame access. Check that a supported video plays on the canvas in both cases. On 14.4 or newer with both methods, verify the layer displays advancing frames and a screenshot includes the video. Lack of the optional extended dynamic range setter must still allow SDR playback.

## Compare the saved picture with the display

Use the [current route project](../../../apps/godot-route/route.gd) for Godot and note the project path, screen scale, macOS version and route. Take a ride JPEG and a debug PNG before a video begins, during playback and after the road returns. Compare the road markings, video crop and HUD positions with the window. Repeat after resizing and during a quick change of route. Check that the first and last pictures show the correct road and that a video being prepared never covers it.

Record the output dimensions and the logged durations for WebKit, total capture, compositing, encoding and writing. WebKit time is included in total capture. When the road is missing, record whether the scene announced snapshot support. An older installed project can take precedence over the checkout.
