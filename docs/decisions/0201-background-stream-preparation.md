<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0201: Open the briefing while streams connect

Status: proposed on 2026-12-16, on the maintainer's request. Updates [ADR 0178](0178-a-video-streamed-into-a-cache-on-the-device.md) and [ADR 0185](0185-stream-quality-and-offline-routes.md).

## Context

Go used to wait for the GPX, format listings and bandwidth probes for all missing videos before opening the briefing. On a slow connection the rider could not even pick a workout. The opening probe also sent several MiB per format through the WebView just to measure how fast they arrived.

## Decision

Go fixes the route and opens the briefing immediately. The route and its videos load independently through `route.fetch`. Scenic reports the stream as connecting from the first lookup. The rider can choose a workout, change the route or leave without waiting for a response.

Only an explicit Start Ride in the briefing requests a ride. A standalone video needs its stream. Pressing Start Ride early joins the pending request once. Leaving the briefing or editing the selection clears this intent. A GPX needs the track files, and the route world picks up the videos as they arrive. Hosts without a briefing keep their direct start after preparation.

The YouTube downloader 0.6.1 asks the native stream to probe the opening ranges on a blocking worker. Only the measured bytes per second return to the page. The cache keeps the ranges for playback. Older providers retain the asynchronous range request. The briefing asks the video worker to read the index and five seconds at the first stretch of a stream. The worker sends back completion or failure and stops when the briefing leaves or the source changes.

## Consequences

The rider can start on the 3D road before the first video arrives. Leaving a briefing ends its warm-up. An outstanding lookup can still finish and make the route available for later. The [manual check](../testing/manual-checks/streamed-route.md) covers responsiveness on a slow link.
