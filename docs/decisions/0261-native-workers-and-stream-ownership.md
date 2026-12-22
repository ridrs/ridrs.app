<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0261: Own child processes and revoke stale stream writes

Status: proposed on 2026-12-22.

## Context

Two pages can request the same output across a reload. An encoder started by a downloader can keep the output pipes open after the downloader exits. For a stream, an old HTTP response can arrive after source renewal and overwrite bytes from the new URL.

## Decision

[Programs](../../apps/native/src-tauri/src/child_process.rs) serializes admission and shutdown. It starts one child per active work key. A second caller with a new ID joins the same result and receives subsequent output. An active caller ID cannot be reused. Granted programs use the key from [ADR 0112](0112-programs-that-outlive-a-reload.md). The Swift adapter uses the resolved output path, which already identifies the stretch and interpolation factor. It alone interprets the helper's reports.

On Unix, the standard library starts a separate process group per child. Use the safe process API of `rustix`, already used by the media crate, to signal that group on cancellation before reaping its leader. Killing the direct child alone can leave a descendant holding a pipe. Never signal a reaped leader's group. Other platforms stop the direct child. Godot retains its own window and socket lifecycle and reaps each child before releasing its media.

The [stream coordinator](../../crates/ridrs-media/src/stream.rs) owns a generation of range requests. Renewal revokes outstanding requests. Before writing to the cache, the worker checks its identity and generation under the lock protecting the write. Demand reads take priority over new preloads. [Places](../../crates/ridrs-media/src/place.rs) remains responsible for moving a route after its last user releases it.

## Consequences

The [job owners](0114-background-jobs.md) still decide what the rider can pause or resume. Cancelling a shared process ends it for every attached caller. Quit closes admission before stopping workers. Process groups cover descendants which stay in the group. No process search by name is needed.

[Stream tests](../../crates/ridrs-media/src/stream/tests.rs) delay old replies through renewal. [Move tests](../../crates/ridrs-media/src/place/tests.rs) save a stream during relocation and reopen the media root. The [Mac checks](../testing/manual-checks/package-download-reload.md) cover the packaged helpers and windows.
