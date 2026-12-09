<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0158: The Route World Shows Its Videos by the Native Layer

Status: proposed on 2026-12-08, on the maintainer's request. Answers the open question of [ADR 0155](0155-videos-play-along-a-gpx-route.md) and builds on [ADR 0144](0144-route-video-shown-by-a-native-layer-on-the-mac.md) (the native layer) and [ADR 0157](0157-a-video-that-jumps-leaves-the-jump-to-the-road.md) (the pieces of a video).

## Context

Since ADR 0155 the route world shows the videos along a GPX route in a canvas over its 3D road. On the Mac the video world shows its video by a native layer below the web view (ADR 0144), which shows nearly every frame due at the right refresh and HDR as mastered. The canvas of the route world does neither. The maintainer wants the native layer in the route world too.

The layer is made for one video at a time: one `AVSampleBufferDisplayLayer`, opened with one format. A route has several videos, each video several pieces (ADR 0157), each piece its own reader, and between them the road, which fades in and out over 0.5 s.

## Decision

1. **The modules of the layer move to `@ridrs/video-playback`**: the feed of samples, the timetable and the choice between canvas and layer. `ui-world-video` keeps their names as re-exports, as in ADR 0155. Plugins import no plugin.
2. **One layer, following the rider** (`RouteVideoLayer` in `ui-world-route`). It is opened with the video of the piece the rider is in, or else of the next piece ahead that is open, and fed from the keyframe at or before the second the rider will see first. Its timetable gives that piece's second at the presented distance, held at the piece's first second before it and at its last second beyond it.
3. **The road lies above the layer.** The page is transparent down to the layer while it is open; the road's canvas is opaque. Where the layer shows the piece at the rider's distance, the road fades out over 0.5 s; where the road comes, it fades in over the held last picture. The canvas of the videos shows nothing while the layer shows the video.
4. **The layer changes only where nobody sees it**: where a video is shown, or once the road has been back for the fade's 0.5 s. With no piece ahead it is closed then.
   - **Another piece of the same video** keeps the layer open. It is flushed and fed from the next piece's reader.
   - **At a cut to another video** the layer is closed and opened with the next video. The canvas decodes the last 100 m before the cut as well. At the cut it holds the last picture at once, without a fade, and then shows the next video until the layer does.
5. **The reader of the piece the layer is fed stays open** while it is, also behind the rider while the road fades in.
6. **A layer that fails is not used again in this ride.** The canvas shows the videos from then on, as in the video world.
7. **Where the app has no layer** (Android, the web, a headless app), the route world shows its videos in the canvas, as before.

## Consequences

- On the Mac the videos along a route are paced by the layer and shown in HDR as mastered, like a video route's.
- Each video and each piece of it opens the layer anew or flushes it, a few hundred milliseconds before its first frame is shown. On the way into a stretch the layer is ready long before. Starting a ride inside a stretch shows the canvas, or the road, until the layer shows the video.
- At a cut to another video both the canvas and the layer decode for up to 100 m.
- The route world's area reads `data-output` (`layer`, `canvas` or `road`) for the debug bridge.
- The picture is checked by hand on the Mac ([manual check](../testing/manual-checks/route-videos-on-the-native-layer.md)); the choices are Cucumber scenarios with a port that records what the layer was sent.

## Open

- Two layers, so that the next video is ready at a cut without the canvas.
- Per-frame pacing of the layer in the route world's log; the canvas's measures of ADR 0157 stay.
