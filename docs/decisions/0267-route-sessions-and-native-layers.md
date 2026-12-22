<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0267: Own route rendering by session and native layers by window

Status: proposed on 2026-12-22. Extends [ADR 0158](0158-the-route-world-shows-its-videos-by-the-native-layer.md), [ADR 0162](0162-the-road-in-3d-in-a-window-beside-the-video.md) and [ADR 0166](0166-godot-draws-the-route-scenery-under-the-page.md).

## Context

A new route can begin before the previous video finishes opening. A delayed close then removes the new picture. Godot and AVFoundation also used to restore WebKit's background independently, hiding the other layer. WebKit snapshots contain the page and its canvases. Godot's embedded context belongs to a different process and was absent from the saved image.

## Decision

One [route session](../../plugins/ui-world-route/client/route-session.ts) reads the presented ride, publishes observations from the track and owns its subscriptions, road window and renderers. Each [frame decision](../../plugins/ui-world-route/client/route-frame.ts) takes the route, available pieces, distance and speed. Only an explicit rider action can request a gap skip. Opening and closing are ordered across sessions. A late reply cannot transfer ownership.

The [Godot client](../../packages/godot-view/src/index.ts) has an independent instance, generation and polling clock in each window. A native session owns its child, socket, media leases and pending screenshots. Failure, replacement or window destruction releases them. A startup timeout stops the child.

The [window layer registry](../../apps/native/src-tauri/src/window_layers.rs) keeps the actual layers on the main thread. A replacement gets a new ticket. Only that ticket can move or release its layer. Godot lies below AVFoundation and both lie below WebKit. A preloaded video has an empty frame outside its stretch. The last removal restores the WebKit background. Only the AVFoundation renderer is shared with the playback thread.

A [snapshot](../../apps/native/src-tauri/src/web_snapshot.rs) retains an immutable Core Graphics image in the WebKit callback. A worker collects visible native images, composes the page above them, encodes the result and writes the file. The Godot project advertises version 1 in `ridrs:ready`. Each `ridrs:snapshot` reply carries a token, byte offset, total length and PNG bytes. The [receiver](../../apps/native/src-tauri/src/godot_view/snapshot.rs) accepts at most two pending requests per scene, 32 MiB each, in order. A fully covering video avoids a Godot readback.

## Consequences

The native pictures and page are sampled independently and can differ by a frame. An older Godot project, a missing response after three seconds or a replaced scene leaves the road out of the picture. The other available layers are saved. The protocol is local to the app and Godot. It adds no ride input or screen recording permission.

The [route switch scenario](../../tests/features/world/route-video-layer.feature) holds the old open pending. The [window scenario](../../tests/features/ui/road-window.feature) checks keyboard repeat and continued rendering. Native tests exercise both closure orders, stale tickets and pixels in PNG and JPEG. The [display check](../testing/manual-checks/route-videos-on-the-native-layer.md) covers the complete ride.
