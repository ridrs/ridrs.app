<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0277: Keep the Video2GPX sample rate in Scenic

Status: proposed on 2026-12-22 at the maintainer's request.

## Context

A two-hour ride sampled every 100 ms exceeds the old Scenic point limit and the size of one D1 row. Undo records both versions of a track.

## Decision

Compute the GPX grid at 10 Hz. Use those samples for the Scenic coordinates, elevation and jump checks. Keep the one-second grid for coverage. Older results retain their saved rate. Accept up to 144,001 points including both endpoints and 8 MB per file.

Keep small tracks inline. Split larger tracks into immutable parts of up to 500,000 bytes keyed by track hash and part number. Commit the parts, references and edit log together. Resolve references on read and stream the manual export one record at a time.

## Consequences

The wire format stays compatible with existing players. Apply migration 0016 before deploying the worker. The edit history needs old parts for undo, so replacing a track retains those parts. A denser time grid does not increase the accuracy of the underlying measurements.
