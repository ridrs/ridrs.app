<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0271: Open the briefing after the host accepts the selection

Status: proposed on 2026-12-22.

## Context

Route details, Next Ride and workout details each wrote the fixed choice through `ride.briefing-set`. All three opened the briefing even after a rejection. The rider could see an earlier selection. Go could also begin streaming a video for an abandoned request.

## Decision

The three entry points share [useBriefing](../../packages/ui-preview/src/briefing.tsx) in the UI kit they already use. Each supplies its own `RideBriefing`. The plugin still declares its service permission and the host still owns the fixed selection.

One pending request per mounted control blocks repeated activation. A successful response allows the route to start its stream and the shell to open the briefing. A rejection leaves the control focusable and announces a localized error. Navigation and unmounting retire the request. The route's existing direct start remains available on hosts without a briefing screen.

## Consequences

The UI can ignore a late reply. It cannot undo a choice the host has already received. Every new handoff writes its own selection before navigating. No new service, event or package dependency is required.

[Keyboard retries](../../tests/features/ui/next-ride.feature) exercise all three entry points and leaving a pending request. [Video routes](../../tests/features/ui/stream-route-videos.feature) check when streaming starts.
