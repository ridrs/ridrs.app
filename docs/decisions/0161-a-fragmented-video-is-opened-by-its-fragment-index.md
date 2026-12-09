<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0161: A Fragmented Video Is Opened by Its Fragment Index

Status: proposed on 2026-12-09, on the maintainer's request. Builds on [ADR 0101](0101-matroska-and-webm-videos-read-by-their-cues.md) (mediabunny reads fragmented MP4) and [ADR 0143](0143-route-video-read-ahead-in-a-worker-and-frames-timed-for-the-display.md) (lookups read as asked).

## Context

The maintainer rode the Ötztaler Radmarathon (ADR 0155) and saw the road for the first tens of metres before the video came. The first video is placed from 0 m of the route at its second 1268. Its file is a YouTube download: a fragmented MP4 of 3.5 GB in 1044 fragments of about 3.4 MB, with no `sidx` and no `mfra`. Nothing says where a fragment begins, so to find second 1268, mediabunny reads the header of every fragment before it, one after the other. Measured on the share outside the app: 754 reads, 1.7 s. In the app each read is a range request through the asset protocol, so it takes several seconds. The worker opens the video only once the ride runs and the video is placed, so the rider rides on the road meanwhile. The same wait comes at every piece that begins deep inside a video, such as the Ötztal video's second piece at 21.2 km.

A fragmented MP4 may carry such a table at its end: the `mfra` box (ISO/IEC 14496-12, 8.8.9) with a `tfra` entry per random access point. mediabunny reads it there and jumps straight to the fragment it needs.

Nothing runs before the ride: the activity goes from `idle` to `running`, and the route world is mounted with it.

## Decision

**1. The fragment index is read once and kept.** Opening a fragmented MP4 without a table of its own (`packages/video-playback`, `fragment-index.ts`):

- The headers of its boxes are read from the start: the whole `moof` of each fragment and the header of the `mdat` after it, never the media data. One read per fragment, as large as the last `moof` and the next header; the reads go past the read-ahead (ADR 0143).
- From each `moof` come the track (`tfhd`) and the decode time it begins at (`tfdt`). Those of the first track become the entries of a `tfra` box: a random access point at the first sample of every fragment. With the `mfro` that gives its size, they make an `mfra` box.
- That box is kept by the file's URL and size in the WebView's IndexedDB, which the page and the video workers share. Where there is none, as in the scenarios, it is kept in memory.
- The video is opened as the file with the box after it: the reader answers the bytes past the file from the box. mediabunny finds it by the file's last four bytes and goes straight to the fragment.
- Kept from an earlier reading, it is read from IndexedDB, not from the file. A store that fails, a fragment without `tfdt`, or anything else that goes wrong opens the video as before.
- Not kept yet, the video opens as before, and its index is read in the background once its first keyframe was looked up, for the next opening. Not before: reading it takes about a minute for the Ötztal video on the share (1059 reads), far longer than a lookup near the start, as the video world makes.

**2. The briefing readies the chosen route's videos.** While the briefing is open, each video of the chosen route that is on the device is readied, one after the other in the order of the route (`prepareVideo`). A fragmented MP4 gets its fragment index read and kept; any other video needs nothing, checked by the headers of its first boxes. So the slow first reading happens while the rider chooses the workout, not on the road.

**3. Library.** `idb-keyval` 6.3.0 (Apache-2.0, pure ESM, no dependencies) keeps the indexes: two calls in place of IndexedDB's requests and transactions. Alternatives:

- IndexedDB by hand: some 40 lines of requests, transactions and upgrades, which rule 2 leaves to a library.
- `idb`, by the same author: a whole promise wrapper for IndexedDB, more than two calls need.
- The Cache API: made for HTTP responses, keyed by requests; the indexes are no responses.
- A file beside the video in the media place: the workers have no services, and it would need a native command and a writable share.

mp4box.js (ADR 0061) neither parses a single box from bytes by its public API nor writes `tfra`; mediabunny reads `mfra` but writes none. The few fields read and written here are ridrs' own code in `fragment-index.ts`.

## Consequences

- A fragmented video opens at any second with a few reads: `moov`, the table, the fragment. The route starts with its video, and a piece deep inside a video is ready in time.
- Measured on the share with the Ötztal video: reading its index took 62 s (cold, while the tests ran); kept, the video opened in 8 ms and found second 1268 in 17 ms.
- The briefing reads the index before the ride. A ride started before it is done, or a video that came during the ride, starts as slowly as before; the index read in the background then serves the video's later pieces and the next ride. Meanwhile its reads share the share with the read-ahead.
- An index is kept per URL and size. A file replaced by another of the same size at the same place would be opened by the old index; mediabunny's lookup steps back to an earlier entry where an entry does not fit.
- IndexedDB lives in the WebView's data. Clearing it loses only the indexes; they are read again.
- `tests/features/world/fragment-index.feature` and `tests/features/ui/briefing-reads-fragment-index.feature` run it headless, with the 20 s test pattern in 20 fragments (`long-test-pattern-fragmented.mp4`).

## Open

- Whether the start is soon enough on the Mac: [manual check](../testing/manual-checks/route-videos-on-the-native-layer.md).
