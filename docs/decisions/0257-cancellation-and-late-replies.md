<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0257: Cancel pending requests and isolate native jobs across restarts

Status: proposed on 2026-12-22. Builds on [quality selection](0105-a-downloader-for-each-kind-of-download.md), [programs across a reload](0112-programs-that-outlive-a-reload.md) and [embedded Godot](0166-godot-draws-the-route-scenery-under-the-page.md).

## Context

A download can start from a card and ask for its quality on the details screen. Back used to hide the dialog while a late answer could still start the download. Reusing the route key also confuses two visits to the same route. On the Mac, a process may outlive its pipes or the page that started it. Godot can report an old scene after a second start with the same name.

## Decision

- Each view owns a pending quality request in `@ridrs/ui-selection`. The card hands the same request to the details screen when the dialog opens. The request object identifies a single attempt. Back, a new choice and teardown invalidate it, including its timer. Checking the identity precedes both displaying the answer and calling `route.fetch`. Confirming consumes a choice before the call. A confirmed transfer continues in the background. [Stream preparation](0201-background-stream-preparation.md) can still populate the catalogue.
- Native job IDs are unique across WebView reloads. They identify individual IPC calls outside the simulation. The program key used to attach to existing work stays stable. Already cancelled calls stop before IPC. A download races both HTTP headers and body reads against a retained wakeup. Cancellation before publication leaves the previous target intact. A save waiting for a shared stream checks for cancellation at least every 50 ms while waiting on the cache condition.
- After pipe EOF, both program runners check for exit every 20 ms while releasing the child lock between checks. App shutdown ends both interpolation runs and revision checks performed by the Swift helper.
- Each window gives Godot starts and stops a generation. Only that generation can install its socket, report readiness or attach a layer. Stop shuts down both halves of a connected socket and releases a listener waiting for its first connection. A failed write ends the connection because some of its length-prefixed message may already have reached the peer.
- The bridge task removes its socket before reporting closure, including on remote close or an I/O failure. A repeated local close does nothing.

## Consequences

The UI discards stale results even if the source cannot interrupt its lookup. A cancelled save can leave useful bytes in the playback cache. A Godot transport failure requires a fresh start. The polling intervals trade a bounded delay for keeping cancellation independent of blocked workers.

[Download scenarios](../../tests/features/ui/cancel-download-quality.feature) cover all three entry points. Rust tests use loopback servers and child processes. [The Mac check](../testing/manual-checks/route-scenery-godot.md) covers the visible layer transition.
