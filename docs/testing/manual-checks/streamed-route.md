<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: A Streamed Route

The decision: [ADR 0178](../../decisions/0178-a-video-streamed-into-a-cache-on-the-device.md).

Check on the Mac (run the app with `tauri dev`, see [getting started](../../guide/getting-started.md#the-native-app)) with the YouTube downloader 0.5.2 or later installed and `yt-dlp` up to date. Take a GPX route whose videos are YouTube videos and not on the device, such as the Ötztaler Radmarathon:

- The route's details offer Go, with Download beside it. Go streams the videos and opens the briefing within seconds; the briefing counts them as loaded and says the route needs the internet. In the briefing, a route chosen that is not on the device starts with Start Ride, streamed, too.
- A ride that starts in the second piece shows its video within a few seconds, not the road for long.
- Teleport far ahead in the route profile: the video shows the new place within a few seconds.
- Turn round with R onto a video of the same road, where there is one: it plays as a downloaded one does.
- Ride for an hour: the picture holds no longer than a moment, and Settings › General shows the cache growing.
- With a URL made to expire within minutes (in the downloader's listing), the ride goes on past the expiry without a stall.
- Settings › General: set the limit below what the cache holds; the cache shrinks under it, but not the stream being ridden. "Clear cache" empties it but for that stream.
- A second ride on the same stretch reads the cache: little network traffic in Activity Monitor.
- Where YouTube sends slower than the video plays (`yt-dlp` shows the speed of a download of the same format), Go says so within a minute, with both rates, and starts no ride.

Record the route, the network, how long the first picture and each jump took, and any stall with its length. Without hardware, `tests/features/ui/stream-route-videos.feature`, `tests/features/ui/stream-cache.feature`, `tests/features/world/media-streams.feature`, `tests/features/world/video-route-files.feature` and `cargo test` in `crates/ridrs-media` run the same parts.
