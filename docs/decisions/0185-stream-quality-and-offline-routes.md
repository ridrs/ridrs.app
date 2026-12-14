<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0185: Stream quality and offline routes

Status: proposed on 2026-12-14, on the maintainer's request. Extends [ADR 0178](0178-a-video-streamed-into-a-cache-on-the-device.md).

## Context

A route can start minutes into a video. Its opening bytes tell us little about the wait at that point. A stream can also be playable while an offline copy is being saved. A failed URL lookup for a saved stream used to show up as a failed download on the ride page.

## Decision

- Scenic includes the first video second of each stretch's offer in `videos.starts`. The briefing uses the standalone video's start frame when there is no stretch. The playback reader starts at the preceding keyframe and reads through the next five seconds without decoding or starting the ride's long read-ahead.
- The native stream reports waiting range reads and interrupted reads over its existing channel. The external YouTube downloader 0.6.0 delays a buffering notice by 750 ms. It reports slow or refused URLs immediately. The briefing and the two video landscapes read that information from `route.offer`. It never enters the ride log.
- The downloader times its opening probe and can try a smaller direct SDR format with ten percent headroom. A sustained throttle during playback can trigger a lower format as well. Measurements span 20 seconds of active transfers, excluding idle time and cache hits. After two minutes the downloader can move back up to 1080p if it measures twice the candidate bitrate and the new format passes a probe. A new format gets its own media path, range cache and decoder. A URL renewal stays within a format. The route keeps the same distance reference while changing decoder.
- A stream, including its initial lookup, reopen and failure, carries `offer.stream`. Only a download creates a download job. Calling `route.fetch` without `stream` saves streamed videos too. A track includes its GPX, terrain when provided, and all its video offers, including hidden ones. Each save has its own progress, cancellation and error. The route counts as offline when all of these are local.
- The native media provider can reopen a completely cached stream without listing its formats. The persisted range set must cover the whole file. Saving uses the range reader to copy four MiB at a time, fetching gaps through the open stream. The target is a temporary file beside the final video in the chosen media location. It is flushed and renamed before the downloader closes the stream and removes its marker. A permanent copy survives cache eviction.

## Consequences

The rider can keep the quality already in the cache. An explicit download still offers the usual quality choice before streaming. A temporary copy needs free disk space and a media location on a network share still requires access to that share. A cancelled save leaves the cached ranges available. A quality change can briefly hold the picture while the new decoder opens.

The [manual check](../testing/manual-checks/streamed-route.md) covers the Mac player. The media crate tests exercise sparse files and local HTTP, Cucumber exercises the briefing and the job list, and the separately installed downloader has its own tests with simulated listings.
