<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0269: Ask the FIT exporter for the file before upload

Status: proposed on 2026-12-22. Extends [ADR 0069](0069-recording-devices-and-bridge-beside-the-bus.md) and [ADR 0156](0156-compact-ride-debriefing-dialog.md).

## Context

A recording may change its name while the exporter writes the first file. The old exporter ignored that change while busy. The debriefing derived a path from the new recording name and waited indefinitely for a matching notification. A failed write also left it waiting. Deleting a ride during a FIT rename could leave the new copy behind.

## Decision

Keep automatic exports and the success state `export.fit`. Add the service `export.fit.ensure` to the exporter. It takes a session id, joins an active export or retries a failed one and returns the export metadata. A missing or deleted recording and a failed export reject the request.

The exporter serializes work per session. It withdraws the published path on rename or deletion and compares the completed write with the latest recording before publishing. The same worker moves the bytes again or removes them if the recording changed.

After the recording is sealed, the debriefing prepares the title and selected images, then requests the FIT file. The returned file is the only path passed to upload services. On failure the rider can retry, keep the local recording or delete the ride.

## Consequences

The UI has no FIT naming convention. Uploads depend on the exporter being available. The operation covers a running host. It cannot make two filesystem writes atomic across a process crash. Repeating an upload after an uncertain network response remains a provider concern.
