<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0178: A Video Streamed into a Cache on the Device

Status: proposed on 2026-12-12, on the maintainer's request to ride YouTube routes without downloading their videos first (plan `youtube-streaming.md`, kept outside the repository, phases 1 to 5). Builds on [ADR 0067](0067-native-media-downloads-and-archives.md) (the `ridrs-media://` scheme), [ADR 0143](0143-route-video-read-ahead-in-a-worker-and-frames-timed-for-the-display.md) (the read-ahead) and [ADR 0161](0161-a-fragmented-video-is-opened-by-its-fragment-index.md) (the fragment index).

## Context

A route video plays from a file on the device. The players read it by range through `ridrs-media://`:

- the video worker and its read-ahead (ADR 0143)
- the fragment index (ADR 0161)
- the route world (ADR 0155)
- the native layer (ADR 0144, 0158)

A YouTube video is several gigabytes, and a route may start deep inside it. The spike `experiments/youtube-streaming` (beside the repository; its `FINDINGS.md`) measured YouTube's direct formats on 12 December 2026:

- **Ranges work.** Every format from 720p is a file over HTTPS with a known size. A range anywhere in it is answered with `206`.
- **The index is at the front.** WebM has its cues there, MP4 its `sidx`, within the first 64 KB.
- **Throughput varies.** One request took 0.7–1.4 s to answer. One connection carried 12–78 Mbit/s over the day. A 1080p60 video needs 5–7 Mbit/s.
- **Requests hang now and then.** Single requests hung for up to 19 s. Once, a URL was throttled to about 0.15 Mbit/s, and a freshly resolved one was not.
- **URLs end.** A URL expires after 6 h and is bound to the IP address. An expired one is refused with `403`.

## Decision

**1. A stream is a media path whose bytes come from a URL.** The module `stream.rs` of `crates/ridrs-media` keeps the streams of the app (`Streams`). Each stream has:

- a media path
- its source: URL, size, request headers, when the URL expires, and the least rate it should reach
- a cache file

Opening a stream at a path makes the `ridrs-media://` scheme answer that path from the stream, before any file there. A read waits until its bytes are in the cache: those not there yet are fetched at once, at least 1 MB. Every player reads a stream as it reads a file.

**2. The cache is a sparse file with a list of what it holds.**

- The cache file has the stream's size. Beside it, `<cache>.ranges.json` lists the ranges it holds.
- The bytes are written as they arrive, and the list is saved whenever a fetch ends. A second ride, and a stream opened again after a restart, read what is there.
- A cache of another size is started over.
- The caller places the cache, on the device's own disk, not on a share (ADR 0131): a share that hangs would hold the player as before.
- The ranges are kept in `rangemap`'s `RangeSet` (see 11.).

**3. The player says how far to read ahead.**

- A read of the scheme may carry `Ridrs-Read-Ahead: <bytes>`. The stream then fetches that window behind the read in chunks of 8 MB, two at a time. The preflight allows the header and may be kept for 10 minutes, so a read costs no second request.
- The video's reader (`openReadAhead` in `@ridrs/video-playback`, in the worker and where there is none) sends it with every read once it has measured the bitrate: 300 s of video at that rate. At twice the speed that is two and a half minutes of riding. Rust knows bytes, not time. A file ignores the header.
- A read the player waits for comes first: no chunk ahead starts while one is fetched.
- A new window, after a jump, cancels the chunks ahead outside it. Their bytes so far stay in the cache.
- A request that brings no byte for 5 s is made again from where it stopped, three times at most.

**4. A segment index is a fragment index.** A DASH file such as YouTube's carries a segment index (`sidx`) before its first fragment, with each fragment's size and duration. mediabunny reads none, so it would walk the file fragment by fragment. The spike gave up after 150 requests and 310 MB. `segmentIndexOf` in `fragment-index.ts` turns it into the fragment index of ADR 0161, with the box headers up to it and one read of it:

- Opening a fragmented MP4 that has no kept index takes it from the segment index, so the first opening is as fast as a later one. Nothing needs to be kept.
- Readying a video in the briefing (`prepareVideo`) keeps it as before, read from the segment index instead of fragment by fragment.
- Its times are presentation times in its own time scale, which YouTube and ffmpeg write in the track's.

**5. The stream says when it needs a new URL.** Its state names the need:

- **expiring:** 30 min before the URL expires
- **refused:** at once on `403` or `410`
- **throttled:** when the chunks have been fetched for 20 s at less than the least rate

A refused URL holds the reads until a new one comes (`renew`), for 30 s at most. Then the read fails, and the scheme answers `504`: the player holds the picture, the ride goes on (rule 10). A new URL of another size ends the stream as failed. Who resolves the URL is the downloader's: the stream calls back when its need or failure changes. The YouTube downloader, an installed plugin outside this repository (ADR 0106), streams from version 0.5.1 on: it picks 1080p SDR from the direct formats of an exact size, AV1 or H.264 in MP4 before VP9 in WebM. A streamed route downloads only its package, opens the stream at its video's path, lists the video again for a new URL, and opens the stream again after a restart.

**6. In the contract.** `storage.media` gets `stream(path, source, onChange)`:

- The source is a `MediaStreamSource`: URL, size, headers, `expires` in milliseconds since 1970, and `minRate`.
- The result is a `MediaStream` with `renew`, `state` and `close`. Closing keeps the cache; the path then serves its file again, if there is one.
- `onChange` gets a `MediaStreamState`: the size, the bytes cached, `needsUrl` (`expiring`, `refused` or `throttled`) and `failed`.

A plugin that streams a video at a path needs nothing else: `url(path)` serves it to every player.

**7. In the app.** The native app keeps one `Streams` beside the media commands. The scheme's thread waits on a stream's read as it waited on the share.

- `storage-media-tauri` calls the commands `media_stream_open`, `media_stream_renew`, `media_stream_state` and `media_stream_close`. The state arrives over a Tauri channel opened with the stream.
- The cache lies in `streams/<path>` below the app's own media folder, never on the place the rider chose for media.
- Only `https://` URLs are streamed, as only those are downloaded (ADR 0067).

**8. In the headless host.** `storage-media-node` serves a streamed path from a server on the loopback, without a cache and without reading ahead.

- A refused URL holds a read until a new one comes, 30 s at most, then `504`. A stream whose new URL has another size answers `502`.
- It says when a URL expires, but it measures no rate, so it never says a URL is throttled.
- A second cache in TypeScript would repeat the Rust one; the cache's behaviour is the Rust tests'.

**9. Go streams; Download is the option to ride offline.** A route ridden by its GPX downloads its videos with it, in their recommended quality, without asking (ADR 0155): a group of stream qualities in the quality dialog would never reach them. So streaming is not a quality but the way the route comes. On the maintainer's decision of 2026-12-13 it first had a button of its own beside Download; later that day the maintainer made it the normal way to ride: a route that can be streamed is ridden as one on the device, and Download stays for riding offline.

- `route.fetch` takes `stream: true`. A video is streamed; a route ridden by its GPX downloads its own files and streams its videos, and downloads a video along it whose downloader cannot stream. A video that cannot be streamed refuses.
- A downloader says which routes it can stream (`RouteDownloads.streams`) and gets `stream` with `fetch` and `refusal`; it picks the quality. Scenic marks an offer `streamable` where the downloader of the video, or of one along the track, can stream.
- A streamed video is `ready` with `streamed: true`: it counts as loaded, the route world plays it like a file, and the route says it needs the internet while riding.
- Where the route can be streamed, Go in its details and Start Ride in the briefing stream what is missing (the route not on the device, or the videos a download left missing) and go on once it is there; Download and Load videos stay beside them. `streamStart` and `streamStartState` in `@ridrs/contracts` say what they wait for: a downloader says `fetching` only once it knows what it fetches, so a route or video counts as there once it is `ready`, or once its state changed and it is no longer on its way. A video that could not come leaves its stretch to the road; a route that could not come says why. Both work with the arrows and Enter (rule 12).
- A stream that cannot keep up says so before the ride. The YouTube downloader (0.5.2) reads a new stream's first 10 seconds, at least 4 MB, through the app before the route is ready; one that brings them slower than the video plays is closed, and the route fails with both rates, so Go names the reason instead of starting a ride whose picture stands still. A throttled stream asks for a new URL at most every 5 minutes, and only a refused URL without a new one fails the route: an expiring or throttled one goes on (2026-12-13, after a ride where YouTube sent 125 KB/s of a 620 KB/s video and the renewals every 20 s ended in a failed listing).
- A streamed route that fails during the ride is shown as failed: the video world says the downloader's reason, and a route not on the device or still coming says that, never that it "is not downloaded" (`routeFilesOf` in `ui-world-video`).

**10. The cache keeps to a limit.** It lies in `streams/` below the app's own media folder, one cache per path, and stays from ride to ride, so that a second ride reads it from there.

- Its limit is 20 GB at first, kept in `streams/limit.json`. Over it, the caches used longest ago leave, never one of an open stream. A cache counts as used when it was opened, closed or written last (`stream_cache.rs`). Room is made when a stream opens or closes and when the limit changes.
- The contract `storage.stream-cache` (`read`, `setLimit`, `clear`) is provided by `storage-media-tauri`. The plugin `media-stream-cache` keeps it as the app state `storage.stream-cache` and answers `storage.set-stream-cache` (rule 13).
- Settings › General shows what the cache holds of its limit, the limit in GB and "Clear cache". Without a cache, as in the headless app, the section is absent.

**11. Library.** `rangemap` 1.9.0 (MIT or Apache-2.0, no dependencies, released 2026-11-24) keeps the ranges a cache holds and finds the gaps of a read (`RangeSet::gaps`), pinned as `=1.9.0`. Alternatives:

- A sorted `Vec` of ranges by hand: merging, splitting and finding gaps are the generic code that rule 2 leaves to a library.
- `range-set-blaze`: made for large sets of integers; it brings more than one set of ranges needs.
- A bitmap of fixed blocks: it cannot hold the odd ranges a read asks for, and a 40 GB video in 64 KB blocks needs 80 KB per stream.

## Consequences

- A YouTube video can be ridden from any second with a few requests, streamed by the installed YouTube downloader from 0.5.1 on. The players need nothing new but the header of item 3, which their reader sends.
- A ride that streams needs the network. Without it, or while the URL is refused, the route world shows the road as for a missing video.
- The cache grows with every streamed ride, up to its limit. A stream larger than the limit stays while it is open and leaves when the next one opens.
- `cargo test` in `crates/ridrs-media` runs the stream's tests against a local range server that hangs, refuses, throttles and changes its URL, and the commands' reading of a source.
- `tests/features/world/video-route-files.feature` gives the video world's reasons for a missing video; the YouTube downloader's own tests time a stream's first seconds and limit its renewals.
- `tests/features/world/media-streams.feature` runs the contract headless against a simulated video host: reading by range, a stream before a file, a refused URL renewed, a read that gives up, an expiring URL, a new URL of another size, and the reader asking for 300 s ahead. `tests/features/ui/stream-route-videos.feature` streams a route's videos with Go in its details and Start Ride in the briefing; `tests/features/ui/stream-cache.feature` shows, limits and clears the cache in the settings; `route-downloaders.feature` passes `stream` to the downloader and refuses a video that cannot be streamed. `tests/features/world/fragment-index.feature` opens a DASH file (`long-test-pattern-dash.mp4`) at 15 s without reading the fragments before it.

## Open

- Whether the 8 MB chunks, two at a time, hold up on slow networks on real rides.
- The briefing readies a stream's head and index, not its first seconds at the start of the route: the route offer does not say at which second each video starts. Until it does, a ride starts on the road for the second or two the first lookup takes.
- Whether the rider needs a notice while a stream lags the ride. The picture holds and the ride goes on (rule 10); the notice waits for measurements of real rides.
- A stream whose cache is complete could become a download (plan S7).
