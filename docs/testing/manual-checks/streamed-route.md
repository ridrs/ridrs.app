<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: A Streamed Route

The decision: [ADR 0178](../../decisions/0178-a-video-streamed-into-a-cache-on-the-device.md).

Check on the Mac (run the app with `tauri dev`, see [getting started](../../guide/getting-started.md#the-native-app)) with the YouTube downloader 0.6.0 or later installed and `yt-dlp` up to date. Take a GPX route whose videos are YouTube videos and not on the device, such as the Ötztaler Radmarathon:

- The route's details offer Go, with Download beside it. Go opens the briefing while the videos connect. Once they are ready, the briefing counts them as loaded and says the route needs the internet. In the briefing, a route chosen that is not on the device starts with Start Ride, streamed, too.
- With the YouTube downloader 0.6.1, slow down the connection and press Go on a fresh video route. Record the time to the first interactive workout choice. Check that the WebView receives a probe rate and that the video worker reads the first stretch. Press Start Ride twice before the video connects and check for one ride. Repeat and leave before it connects, checking that no ride starts. Repeat with a GPX and ride on the road while its videos connect.
- A ride that starts in the second piece shows its video within a few seconds, not the road for long.
- Teleport far ahead in the route profile: the video shows the new place within a few seconds.
- Turn round with R onto a video of the same road, where there is one: it plays as a downloaded one does.
- Ride for an hour: the picture holds no longer than a moment, and Settings › General shows the cache growing.
- With a URL made to expire within minutes (in the downloader's listing), the ride goes on past the expiry without a stall.
- Settings › General: set the limit below what the cache holds; the cache shrinks under it, but not the stream being ridden. "Clear cache" empties it but for that stream.
- A second ride on the same stretch reads the cache: little network traffic in Activity Monitor.
- Limit throughput below the initial video's bitrate. Check that the selected resolution falls when a smaller format fits. Reduce throughput again during playback. Record the resolution, picture pause, distance and gradient before and after the switch. Restore the network and check that connection notices clear. With twice the higher bitrate available, check for a return to the higher resolution after two minutes and another 20 seconds of network transfers.
- Open a stream such as California Highway 89, quit and restart without internet. A partial stream whose lookup failed says **Stream unavailable**. It must create no failed download job. Reconnect and press Go to retry.
- Save a streamed GPX route from the briefing with arrows and Enter. Cancel one save, then retry. Record traffic and check that already cached bytes stay local. Once **Available offline** appears, clear the cache, restart offline with local media and ride through each video transition. Repeat with a fully cached standalone video and check for zero video traffic.

Record the route, the network, how long the first picture and each jump took, and any stall with its length. Without hardware, `tests/features/ui/stream-route-videos.feature`, `tests/features/ui/stream-cache.feature`, `tests/features/world/media-streams.feature`, `tests/features/world/video-route-files.feature` and `cargo test` in `crates/ridrs-media` run the same parts.

## Range recovery and previous caches

- Using a disposable test route and an older complete stream cache, disconnect and try to open it. Verify the app leaves the cache in place and the separately saved offline route plays. Reconnect, open the stream and confirm it refetches only the requested video. Complete the cache, then reopen it offline.
- Repeat the opening probe while its entire interval is still cached. Check that the selected video can start, with no transfer measurement attributed to the cached bytes. Record the downloader version, cache index version and requests.
- With a test origin, interrupt a download after its last byte before rename. Record the 416 and single full retry. Compare the saved bytes with the original. Repeat with a mismatched 206 and verify the previous target remains intact.
