<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0256: Check video ranges before reuse and select the Mac renderer by capability

Status: proposed on 2026-12-22. Updates [download recovery](0067-native-media-downloads-and-archives.md), [stream caching](0178-a-video-streamed-into-a-cache-on-the-device.md), [stream preparation](0201-background-stream-preparation.md) and [native playback](0144-route-video-shown-by-a-native-layer-on-the-mac.md).

## Context

A server can return the first four bytes for a request starting at byte four. Checking only status 206 and the final length accepts the wrong video. A crash after the last write can also leave a complete part whose next request gets 416. Older range indices have no record of checking the offsets. On macOS, the display layer predates two methods needed for playback.

## Decision

- Both the native and Node providers check the requested offset, inclusive end, total size when known and body length. A resume requests the entire tail and retains the original size alongside its validator when known. A contradictory ETag fails. A full 200 replaces the part from byte zero. A 416 on resume allows exactly one new request without a range. Only a successful transfer replaces the target.
- Native streams advertise only ranges received under matching headers. A stalled request can resume at the next missing byte. With no framing length the last block waits for the end of the body. The version 2 range index must describe ordered intervals inside a file of the recorded size. An offline open leaves an unverified index untouched. An online open rebuilds only that cache. The version records validation of the interval, without asserting a checksum of the content.
- A probe measures newly filled gaps within the requested opening interval. A fully local sample has no measured rate. Rust returns zero for that case. The WebView maps it to positive infinity for the numeric `MediaStream.probe` API so installed downloaders that compare the result with playback cost can start. The sentinel stays in JavaScript. Consumers reporting throughput must use finite samples only. The ongoing transfer measurement stays separate.
- The Mac reports native video availability only when the layer has `sampleBufferRenderer` and the renderer has `copyDisplayedPixelBuffer`. The latter also counts frames during playback. Direct opens use the same check. Extended dynamic range is optional. The existing canvas path remains available when the native layer cannot run.

## Consequences

The first online use of an older stream cache fetches ranges again. A previously cached stream may need a connection before another offline ride. Saved offline videos are independent of this cache. A 416 recovery can cost a full download. A source that supplies incorrect bytes with otherwise consistent headers cannot be detected from the range alone.

Check [stream recovery](../testing/manual-checks/streamed-route.md) and [renderer selection](../testing/manual-checks/route-videos-on-the-native-layer.md) on the Mac.
