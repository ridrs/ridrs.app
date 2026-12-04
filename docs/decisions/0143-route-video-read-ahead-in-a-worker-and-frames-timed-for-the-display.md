<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0143: A Route's Video Read Far Ahead in a Worker, and Frames Timed for the Display

Status: accepted on 2026-12-04 by the maintainer (plan video-streaming, phases 1 and 2), after rides on the Amalfi route from the share.

## Context

On a ride on 3 December 2026, the Amalfi route (VP9 PQ-HDR, 1080p60, fragmented MP4 of 6.5 GB, keyframes every 6 s) froze for about a second again and again. The video lay on the rider's SMB share (ADR 0131). Measured that day:

- **Packet-sized reads.** The fragmented MP4 is read through mediabunny's `StreamSource` without prefetch (ADR 0101). That makes one request per packet: 362 requests of about 14 KB for 6 s of video. Each request is a `fetch` over the media scheme, and the Rust side opens the file on the share for every one of them.
- **The share hangs now and then.** Most reads take a millisecond or a few. Some take 55–450 ms, and twice in 90 s a read hung for about 5.5 s.
- **The buffer is short.** The frame player kept 30 decoded frames ahead (ADR 0061): 0.5 s at 1×, 0.28 s at 1.8×. When it ran dry, the picture held. When the time crossed a keyframe meanwhile, the decoder started again there.
- **The render thread does the work.** Demuxing and the promise chain of every read ran on the page's main thread, which also renders the HUD.
- **The frame time is late.** A render frame took its time when its handler ran, not when the frame is on the display.
- **The web view runs slow.** WebKit holds rendering updates near 60 per second by default, even on a 120 Hz ProMotion display, and near 30 in Low Power Mode. In a `WKWebView` on macOS 26.7, on battery in Low Power Mode, requestAnimationFrame ran at 30.1 Hz with the default and at 59.7 Hz with the WebKit feature `PreferPageRenderingUpdatesNear60FPSEnabled` turned off. The ride app itself showed 25 Hz.

## Decision

- **Read far ahead in blocks.** A route's video, and each refined stretch (ADR 0109), is read through a read-ahead (`read-ahead.ts`):
  - It reads in blocks of 4 MB.
  - While the reads go forward, it keeps **60 s of video** ahead of the last read. The bitrate is measured from the samples the player takes, and the read-ahead holds at most 256 MB.
  - Reads go through blocks only from the file's start on, or once they have gone on without a jump for more than 64 KB. A read that jumps, and the few right after it, read just what they ask. A keyframe lookup in a fragmented MP4 reads each fragment's header and body and then jumps to the next fragment. Read in blocks, the lookup at 4194 s into Amalfi read 3.4 GB and took 42 s in the app; read as asked, it reads 3 MB and takes 11.5 s.
  - The stretch read ahead doubles with every forward read.
  - A read the player waits for goes out at once. Blocks ahead go out at most two at a time.
  - Over the limit, blocks behind the last read go first, then the farthest ahead.
- **In a worker.** One module worker per opened video (`video-worker.ts`) opens the file, demuxes it and keeps the read-ahead. The render thread asks it for keyframes and batches of samples over `video-channel.ts`. A batch's data comes as one transferred buffer. The render thread never reads the file. Where there are no workers, the same read-ahead runs on the page's thread. Measured in the app's `WKWebView`: a worker reads over `ridrs-media://` like the page.
- **Decoded frames ahead by size.** The frame player keeps up to 60 decoded frames ahead for videos of 1080p or less (1 s at 60 fps). Larger videos get proportionally fewer frames, at least 24, because a 4K frame takes four times the memory.
- **Frames timed for the display.** The shell's frame source passes the frame clock a *lead*: how long from now until the frame is on the display. That is the start of the rendering update, from requestAnimationFrame's timestamp, plus one refresh interval (the median of the last ones). A frame's time is then when it is seen, whenever its handler runs. Sources that do not know the lead (timers, tests) pass none, and the time stays as before.
- **The display's rate.** On the Mac, the app turns off `PreferPageRenderingUpdatesNear60FPSEnabled` for its web view (`frame_rate.rs`), so rendering follows the display's refresh rate. It is a private WebKit feature, reached through `WKPreferences`' `_features`, like `CALayerHost` for Godot (ADR 0100). Where it is missing, nothing changes.
- **Measured on every ride.** Every minute and at the end, the video world logs:
  - the render frames per second and their intervals (median, p99, max)
  - the different pictures drawn per second
  - stalls: stretches in which the picture lagged the wanted video time by more than 0.1 s while the rider rolled
  - the decoder's restarts
  - the megabytes read ahead
  The canvas carries the read-ahead as `data-read-ahead`.

## Consequences

- **Hangs are covered.** A share that hangs for seconds no longer holds the picture while the read-ahead lasts, and it lasts a minute of video. Starting a ride, or jumping far, still waits for the first block.
- **Memory.** The read-ahead takes up to 256 MB per open video, and refined stretches open beside the video for a few seconds. Decoded frames stay bounded by their count.
- **More frames.** At 120 Hz, the page renders twice as often. That costs CPU and GPU for the HUD too, and on battery it costs power.
- **Native rendering is not covered here.** The video still renders in the web view. A native layer behind it, timed by the display link and presented at the moment the next video frame is due, is the next step to decide once the measurements of real rides are in (plan video-streaming, phase 3).
