<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0110: Refining a Route after Its Download

Status: proposed on 2026-11-25 (plan `video-zwischenframes.md`, phase 3). Builds on [ADR 0109](0109-refined-stretches-beside-a-routes-video.md); amends it in one point (the stretches' codec).

## Context

ADR 0109 says how a route's refined stretches lie beside its video and how the video world plays them. Something must compute them:

- `planRefinement` (`@ridrs/ride`) finds the stretches from the route's track.
- Apple's frame rate conversion (`VTFrameProcessor`, macOS 15.4+) computes the in-between frames at 30–130 per second at 1080p (`experiments/rife-onnx-spike`, round 2).
- The work takes minutes per route. It runs after the download, in the background, and must leave the ride alone.

The `objc2-video-toolbox`, `objc2-av-foundation` and `objc2-core-video` crates (0.3.2) bind every API the work needs. The maintainer chose a separate program in Swift all the same (2026-11-25), for three reasons:

- `bin/vtfrc` of phase 0 already works.
- AVFoundation is safe to use from Swift.
- A crash or a memory problem of the media frameworks then ends the program, not the app, and cancelling ends the program.

## Decision

- **`ridrs-refine`, a Swift program in the app's bundle** (`apps/native/src-tauri/helpers/`, built by `build.rs` with `swiftc` on macOS, shipped as an external binary of the bundle). It computes one stretch per call:
  - **Input:** the video's absolute path, `from`, `to`, `factor`, and the output path.
  - **Work:** `AVAssetReader` reads the video's samples as they are stored, from the keyframe at or before `from` (found with an `AVSampleCursor`) to `to`. A `VTDecompressionSession` of the program decodes them, in the order of their time. `VTFrameProcessor` computes `factor − 1` frames between each pair from the first frame at or after `from`. `AVAssetWriter` writes the video's frames and the in-between frames as H.264 to the output, its first frame a keyframe at time 0.
  - **Why it decodes on its own (2026-11-25):** the first run in the app found that AVAssetReader's own decoding stops for good with "Cannot Decode" (-12137) in every AV1 video of Van Gestel, after reading from a time that is not a keyframe. The 3-byte "show existing frame" units of libaom's AV1 are the likely trigger. Read from the keyframe and decoded by its own session, the same stretches come out whole. A frame that does not decode is left out, so the stretch goes on.
  - **VP9 (2026-11-25):** the program registers Apple's supplemental VP9 decoder (`VTRegisterSupplementalVideoDecoderIfAvailable`) before it reads. Without it, a VP9 video in MP4 fails with "decoder required cannot be found" (-12906). YouTube offers VP9 in MP4 as HLS formats (617, 623 and 628, 1080p to 2160p). They carry the same bitstream as its WebM formats, measured on l4nELza3ohQ: the same bit rate and bit-identical frames. So the downloader fetches VP9 as MP4, and its routes are refined like any other.
  - **Times of a fragmented MP4 (2026-12-03):** `from`, `to` and the stretch's times are the container's, as the frame player (mediabunny) and ffmpeg read them. In a fragmented MP4 a fragment's samples start at its `tfdt`; AVFoundation instead adds up the sample durations of the fragments before it. YouTube's VP9 fragments last 6.005 s by their durations but 6.006 s by their `tfdt`, so AVFoundation's times fall behind 1 ms per fragment: a stretch at 600 s was 0.1 s (6 frames) late, one at 7000 s 1.2 s. The program reads the `tfdt` and the sample durations of the fragments from the `moof` boxes and maps between the two timelines: the reader's range and the keyframe search from the container's times, and each decoded frame's time to the container's, by the fragment of its sample. An MP4 that is not fragmented is read as before.
  - **Its revision (2026-12-03):** the program's stretches have a revision, raised where a stretch computed before may come out differently: 1 until the times of a fragmented MP4 followed its `tfdt`, 2 since. `ridrs-refine --video <path> --unchanged-since <revision>` says whether a video's stretches of an earlier revision would come out the same: those of revision 1 differ where a fragment of the video begins at another time on AVFoundation's timeline than on the container's. It reads only the boxes, up to the first such fragment, as AVFoundation would walk the whole file before it named a track: 0.4 s for Amalfi, 4 s for the 44 minutes of Verdon, over the network share.
  - **HDR videos (plan Z9, measured 2026-12-03):** the program keeps the video's colour. VideoToolbox decodes a 10-bit PQ video to 8-bit 4:2:0 with the video's colour attached (BT.2020, PQ), the pixel transfer to half-float RGBA keeps the PQ signal (0 to 0.79 on Amalfi, no tone mapping), the frame rate conversion works on it, and the H.264 stretch carries the colour in its `colr` box. Measured on Amalfi (VP9 Profile 2, 1080p60), 600–610 s × 2: against a 10-bit HEVC Main 10 variant of the same stretch the 8-bit stretch has 38.4 dB PSNR-Y in 10 bits and the same mean level. WebKit decodes either to 8-bit `NV12` (ADR 0091), so the 10-bit variant is not worth its own path.
  - **Output:** progress lines and a last line with the stretch's actual `from` and `to` (the times of its first frame and of the frame after its last) on stdout, as JSON. It exits with 0, or with 1 and a reason on stderr.
- **The stretches are H.264**, not the route video's codec as ADR 0109 said. VideoToolbox encodes H.264 and HEVC but not AV1, the codec of the Van Gestel videos, and every platform's WebCodecs decodes H.264.
- **The capability `video.interpolate`** (single, `@ridrs/contracts`) computes one stretch from media paths, with progress and an `AbortSignal`, and answers the actual times.
  - It says the `revision` of its stretches, and `unchangedSince(video, revision)` whether a video's stretches of an earlier revision would come out the same (2026-12-03).
  - `video-interpolate-tauri` provides it: the command `video_interpolate` resolves the media paths, starts `ridrs-refine` without a shell, passes its lines to a channel and ends its process group on `video_interpolate_cancel`. `video_interpolate_unchanged` runs it with `--unchanged-since`.
  - The Node host has no provider. The scenarios use a test provider.
- **The plugin `video-refine` does the work**, app state and services only (rule 13):
  - It watches `route.offer`, and refines each ready video route whose folder `videos/<offer id>` has a control file, a track and its video as a file of its own. A video stored in `route.ride` is skipped with the reason.
  - It plans with `planRefinement` at 100 W.
  - It computes the stretches one route and one stretch at a time. Each goes to `refine/<name>.part` and is moved to its name once whole.
  - A stretch that cannot be computed is left out, and the video plays there. The refinement failed only when not one stretch could be computed.
  - A WebM or Matroska video is skipped with the reason: AVFoundation cannot read either container. The YouTube downloader fetches WebM only when a video has no VP9, AV1 or H.264 in MP4 at its frame rate.
  - After each stretch it writes `refine/refine.json` with the stretches done so far, so a cancelled or interrupted refinement keeps them and goes on from there.
  - A refinement whose stretches equal the plan's is done; otherwise the stretches that differ are computed again and those no longer planned are removed.
  - Each stretch in `refine/refine.json` records the interpolator's revision. A stretch of an earlier revision is kept where `unchangedSince` says the video's stretches of that revision come out the same, and is then written with the current revision, so the video is asked once. Otherwise it is computed again. So after the fix of 2026-12-03 only the stretches of fragmented videos whose timelines differ (YouTube's VP9) are computed again, not every route's (2026-12-03).
  - Its state `video.refinement`, by offer id, says `waiting`, `refining` with its progress, `done`, `skipped` or `failed` with the reason.
  - `video.refine` starts or cancels a route's refinement.
  - It waits while a ride runs or is paused (`activity.state-changed`) and goes on after it.
  - A route the rider paused on the jobs page waits, and the others have their turn ([ADR 0114](0114-background-jobs.md), 2026-12-01).
- **`route.refresh`** (keyed by `route.offer`): the source of a route reads its files on the device anew, through its downloader (`RouteDownloads.refresh`, optional), and offers them. `video-refine` asks for it after each stretch, so the next ride's video world finds them.
- The track the job plans with is the video world's: the GPX track with its times (`parseTimedTrack`, `@ridrs/ride`), made plausible (`plausibleTrack`, moved from `ui-world-video` to `@ridrs/ride`).

## Consequences

- A route downloaded on a Mac with macOS 15.4 or later is refined without the rider doing anything. Elsewhere the routes play as before, and the state says why.
- The app bundle grows by the program, about 1 MB.
- `RouteDownloads.refresh` is optional: a downloader without it (one outside the repository) offers new files from the next start on.
- Not covered: the athlete's weight and another power than 100 W (plan Z1).
