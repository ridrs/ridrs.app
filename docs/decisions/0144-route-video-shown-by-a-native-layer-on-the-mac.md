<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0144: A Route's Video Shown by a Native Layer on the Mac

Status: accepted on 2026-12-04 by the maintainer (plan video-streaming, phase 3), after the spike and a live check on the Mac.

## Context

After ADR 0143 the web view reads the video far ahead and renders at the display's rate. But a frame still reaches the display only when the page's rendering update draws it. The page can only pick the next refresh, so at a rider's speed the video frames land on the refreshes unevenly.

The spike `experiments/native-video-layer` (beside the repository; its `FINDINGS.md`) showed Amalfi (VP9 PQ-HDR, 1080p60) natively on a MacBook Pro M3 Pro. The video followed a ride's speed profile: 1.0 to 1.3, a swell of 0.8 to 1.8, a climb at 0.55 and a sprint at 2.0.

- **On mains power, on the built-in 120 Hz display:**
  - An `AVSampleBufferDisplayLayer` with its own `CMTimebase`, re-anchored every 50 ms, showed 2918 of the 2946 frames due (99 %).
  - VideoToolbox with a `CAMetalLayer`, presenting at each display tick, showed 2927 of 2929. Each frame was on the display 20 ms after it was due, with a spread of 7.8 ms (p5–p95).
  - Both engines showed nearly the same pattern of 1, 2, 3 or 4 refreshes per frame.
- **In Low Power Mode, and on a 60 Hz display,** every path presents at 60 Hz at most. A native layer is no better there than the web view.
- **HDR:** the layer shows PQ/BT.2020 with EDR by itself. The EDR headroom rose to 8–10.
- **Decoding** takes 2.7 ms per frame (median), and the process uses 8–15 % of a core. VP9 decodes from raw samples. The format description is rebuilt from `vpcC`, the colour and the size, as the worker has them.
- **`AVAssetReader` takes 23–25 s** to open Amalfi at 1200 s on the share, because it walks the fragmented MP4.

## Decision

- **Presented by `AVSampleBufferDisplayLayer`, on the Mac only.** It decodes the samples itself (VP9 through the supplemental decoder), shows HDR with EDR, and shows each frame when its control timebase reaches the frame's time. VideoToolbox with Metal, presented at the display tick, stays the fallback should the layer show visible errors on real rides; its measured spread is the yardstick.
- **Below the web view, in the app's process.** The Rust module `video_view.rs` (objc2, AVFoundation, CoreMedia) inserts the layer below the `WKWebView`'s layer and turns off the web view's background (`drawsBackground`), as for Godot (ADR 0100), but without `CALayerHost` and without a second process. The video world's area of the page is transparent while the layer shows. The HUD and every control stay in the page, above the video. The layer follows the video world's element: its place and size come with every timetable. When `web_snapshot.rs` ([ADR 0102](0102-screenshots-of-a-ride.md)) takes a screenshot while the layer is open, `VideoView::backdrop` reads the layer's displayed `CVPixelBuffer` (tone-mapped to sRGB via CoreImage `CIToneMapHeadroom` when `contentHeadroom > 1`) and draws it aspect-filled over black behind the transparent `WKWebView` snapshot, so screenshots capture both the video frame and the HUD instead of flattening transparent pixels to white.
- **A transport plugin, not a direct `invoke`.** A new plugin `world-video-view-tauri` (native app on the Mac only, left out of the headless app) provides:
  - the services `world.video-view.open` (the video's codec, size, format description and colour), `world.video-view.samples` (a batch of samples), `world.video-view.timetable`, `world.video-view.flush` and `world.video-view.close`
  - the app state `world.video-view`, which is `unavailable` with a reason, `idle`, `shown` with the frames shown so far, or `failed` with a reason. The app reports it through a channel opened with the layer, every 500 ms when it changed; the plugin sets no timers.

  `ui-world-video` calls the services through `ctx.call` (`ui.calls`) and watches the state. It shows the video in its canvas, as today, while the state is not `shown` and wherever there is no provider.

  These are app calls, not bus events (rule 13). A replay redraws from the presented state, as every landscape does. Rendering only reads (rule 10).
- **The worker reads and demuxes; the layer only decodes.** The samples come from the video's worker (ADR 0143) as they do for WebCodecs. A batch of times, key flags, sizes and one data buffer goes to the app as the raw body of a command, with no JSON. The video world sends the samples in decoding order, from the keyframe at or before the shown time, up to 3 s of video ahead of it. After a jump (start, "Skip intro", a decoder that skipped a stretch), it flushes the layer and starts again from the keyframe at or before the new time.
- **The video time is computed in TypeScript, as a timetable.** Whenever a physics batch arrives, the video world computes the video time at every display time up to the newest sample plus the presentation's delay (150 ms). That is as far as the presented state is known. It uses the same presentation and `VideoClock` as for its canvas, so the lead-in and the hold before the first state behave the same.
  - The timetable is a sequence of segments: a display time, the video time there and the rate.
  - Neighbouring segments merge while the merged line stays within 2 ms of video time.
  - A thread of the app sets the timebase when each segment begins, anchored at the segment's own start in the host clock, so a late wake-up does not shift the line.
  - Beyond the timetable's end the video holds, as the presentation holds the last sample.
  - Display times are in the page's clock (`performance.now()`, the frame clock's time). The app maps them to the host clock with the smallest difference between sending and arrival over the last seconds.

  There is no port to Rust, so there is one source of truth.
- **HDR as mastered.** The format description gets the video's colour and, where the container has them, its mastering display (`mdcv`, or `SmDm` for VP9) and light levels (`clli` or `CoLL`). The MP4 index reads them. Without them the layer showed Amalfi visibly flatter than the browser did.
- **Refined stretches (ADR 0109) stay in the canvas for now.** A route with refined stretches is shown in the canvas, as today, HDR routes with refined stretches in PQ (plan Z9) included. Later the layer may switch the source at a stretch's bounds: flush it and feed it from the stretch's keyframe, with the stretch's format.
- **Measured.** Every 4 ms at most, the app's timetable thread reads which frame the layer shows (`copyDisplayedPixelBuffer`, identified by IOSurface id and seed) and counts the new ones. The app state carries the count, and the video world logs the frames shown every minute instead of the canvas's pacing. Intervals per frame are not measured yet.

## Consequences

- **On a 120 Hz display on mains power,** the video shows nearly every frame due at the right refresh, independently of the page's rendering updates.
- **On 60 Hz displays and in Low Power Mode,** the gain is small: there, all paths present at 60 Hz. Variable refresh rates (ProMotion, Adaptive Sync) are the next step to try; computed in-between frames come last (plan video-streaming).
- **Two outputs for one video world.** The canvas path stays for Android, the web and a failing layer. When the layer fails during a ride, the canvas takes over from the shown time.
- **Private API.** `drawsBackground` is set by key-value coding, as for Godot.
- **Tests stay headless:** the timetable, the feeding of samples and the choice of output are Cucumber scenarios with a fixture provider. The picture itself is checked by hand on the Mac.
