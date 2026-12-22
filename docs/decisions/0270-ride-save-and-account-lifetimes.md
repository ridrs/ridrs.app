<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0270: Save one ride at a time and bind provider work to the account

Status: proposed on 2026-12-22. Extends [ADR 0269](0269-fit-export-before-upload.md) and [ADR 0116](0116-strava-integration-and-upload-targets.md).

## Context

Save can precede the recording's final write. A missing recorder cannot publish an outcome. A failed screenshot used to disappear silently. A retry could repeat successful work, including a Strava upload whose processing request had already been accepted. Disconnect could wait behind an old request, whose response might arrive after a different sign-in.

## Decision

The recorder owns `recording.result`. It joins the seal for a finished session and returns its recording state. A missing provider gives the dialog a distinct failure. Delete closes the dialog only after the recorder accepts the deletion.

One [save coordinator](../../plugins/ui-debriefing/client/ride-save.ts) per dialog and session runs a single attempt at a time. It applies the name, saves the selected images, requests FIT only for outstanding destinations and collects results independently. A failed rename stops the attempt. Individual image failures are shown alongside upload failures. Retry skips successful work. A separate [adapter](../../plugins/ui-debriefing/client/use-ride-save.ts) observes the destination before calling it and disposes observers with the dialog.

Each sign-in and disconnect retires the previous [account session](../../packages/remote-provider/src/account-session.ts). It owns the mail queue, pending uploads and cached data. A retired session cannot publish state, queue a write or occupy the provider gateway while awaiting a response. A local write already underway finishes before account cleanup. Pacing and rate limits belong to the provider across sessions.

On retry Strava resumes polling by upload id. Without an id, a lost response triggers an activity lookup by external id where read access permits. Intervals.icu checks the days around the ride. A failed lookup leaves the outcome unresolved. A known success avoids another POST.

## Consequences

The recording stays local even if images or destinations fail. The same dialog can retry pending effects. The upload receipt and attempt history live in memory. An aborted wait cannot recall a request already sent. Across restarts, with missing read access, or while a recent upload is absent from the provider's history, provider duplicate detection remains important. No account credentials or upload decisions enter a ride replay.
