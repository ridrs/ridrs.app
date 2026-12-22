<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0260: Reattach to a native package download after a page reload

Status: proposed on 2026-12-22.

## Context

[ADR 0112](0112-programs-that-outlive-a-reload.md) kept external programs alive across a reload. HTTP downloads have the same lifetime. A new page could ask for a second writer to the same part file. Reusing an active job ID also replaced the first writer's cancellation handle. Either completion could then remove the other handle.

## Decision

[Transfers](../../crates/ridrs-media/src/transfers.rs) reserves the attempt ID and media path together for HTTP downloads and saves from a stream. The worker holds its reservation until it stops writing, including after a cancellation request. The reservation also goes away if the worker unwinds. App exit closes admission and signals all workers.

The optional [DataFetch.active](../../packages/contracts/src/data.ts) lists live downloads once per batch of new catalog entries. The native adapter asks for IDs and paths only. Each entry provides an operation that can join the original attempt. Rust verifies the ID, path, URL and expected ETag together under the same lock. A stale listing or changed source fails without starting a new transfer.

A package has one importer. A new listener replaces the old one and receives the latest byte count even when the network is idle. Only that listener can cancel the transfer or collect its result. [Moving media](../../crates/ridrs-media/src/relocation.rs) has a different rule. Several callers can observe the same result because the worker itself moves the files.

## Consequences

The [package downloader](../../plugins/download-ride-package/downloads.ts) uses the same progress and import code on first start and on reattachment. The offer and [background job](0114-background-jobs.md) keep their existing owners. A reattached transfer can be cancelled or left to complete. Its old quality selection is absent, so the page does not offer pause.

The registry lives in memory. A transfer that already ended before attachment, an import under way and a previous app process are outside this protocol. A fresh request can still resume a partial file against an unchanged source. Stream saves share the writer reservation but do not appear in the HTTP listing.

The [reload scenarios](../../tests/features/world/background-jobs.feature) exercise the real plugins. The [native tests](../../crates/ridrs-media/src/transfers/tests.rs) also exercise a stalled HTTP response, listener replacement and shutdown.
