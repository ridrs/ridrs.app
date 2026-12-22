<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0259: Separate plugin identity from the rights of one start

Status: proposed on 2026-12-22.

## Context

A restart in the same host creates a new context. The rider and bicycle plugins used their first context as a key to retrieve the parameters exposed by their capabilities. The next start silently lost the listener, leaving the previous ride's masses in force. In the other direction, a check of the plugin ID and its current status let an earlier context write through a later start.

## Decision

[PluginHost](../../packages/core/src/plugin-host.ts) creates one identity per discovered plugin in a host. It calls `initialize` once. The identity `ctx.instance` is a key for data shared with the capabilities registered there. Each start has its own [PluginRun](../../packages/core/src/plugin-run.ts). The first run includes initialization. The optional `beforeStart` hook runs after initialization and before the first start hook in each batch. This lets the recorder observe the activity plugin's initial state on every restart.

Restarting a single plugin keeps the host run ID. A full stop and start derives a new run ID by appending the run number to the initial ID. The host resets per-source counters so a replay that starts at exactly the same logical millisecond reproduces the recorded IDs. An [end-to-end ride](../../tests/features/athlete/athlete-profile-in-the-ride.feature) checks exact event equality after two such restarts.

| Resource | Owner and release |
| --- | --- |
| Identity and capability implementations | The host keeps them across a normal stop. Failure, blocking and disposal remove providers. |
| Abort signal, timers, subscriptions and host observations | One start owns them. Stop aborts synchronously. Overlapping stops await the same cleanup. Timer cancellation checks ownership. |
| State keys, watches, inputs and event publication | A stopping device can report its final disconnect through its hook. The host revokes remaining writes at hook completion and removes keys and subscriptions even on error. |
| Service registrations and calls | Register on each start. The registry checks caller and provider before dispatch and after the handler resolves. A replacement registration cannot inherit a pending call. |
| Settings | Plugin and client writes share the queue for their path. The issuing start must still be open when the write reaches storage. |
| Temporal and spatial series | Acquire writers on every start. Stop removes the series, its deadlines and the start's handlers. Old writers stay invalid in every later turn. |
| Accepted simulation inputs | Once accepted they belong to the host queue. They retain their order through continuation and replay. A stale context cannot submit another input. |

The host stops dependents before providers. A failed initialization, missing capability, failed preparation or failed start releases the affected runs in reverse dependency order. A dependent that initialized but never started also loses its registrations. Unrelated plugins continue running. Disposal calls the hook once for each successfully initialized plugin, including those whose start failed.

## Consequences

Use `ctx.instance` for shared values such as rider parameters. Keep connection attempts, listeners and writers local to a single start. Reacquire them in `start`. The host can reject a delayed answer and prevent new writes. An adapter still has to cancel any external operation already dispatched, using its abort signal or cleanup hook.

The [lifecycle scenarios](../../tests/features/core/plugin-lifecycle.feature) cover two restarts, overlapping stops and partial failures. [Focused tests](../../tests/unit/plugin-restart.test.ts) exercise stale writers, calls and continuation. The [native host test](../../apps/native/src/host-start.test.ts) restarts the bundled plugins with simulated Tauri IPC.
