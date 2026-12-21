<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0242: Read past rides from the calendar on demand

Status: proposed on 2026-12-21.

## Context

The [calendar](0076-done-workouts-from-every-provider.md) combines activities from several sources. A richer remote entry can supply the displayed name and load. A recording kept locally holds the actual sensor streams, course, workout, step transitions and changes in trainer targets. A remote summary alone cannot answer those questions. The live [ride menu](0147-the-ride-menu-as-a-live-dashboard.md) holds only one session.

## Decision

Open completed rides in the Training area's existing details flow. Both calendars retain their position and use the same matching rules to find the local session. The details page reads local records through services of the history provider. It asks for one recording at a time and stops requesting comparisons when closed.

Move the live ride tally into the headless workout package. Its optional observer covers active time slices up to each second boundary. Use them for time-weighted readings and the steps the rider actually rode. The history page can show ride bests before the comparison with the other local rides finishes. A failed comparison suppresses record claims.

Show the recorded part of the course alongside the totals. A catalog route can be longer than the ride, change later or disappear. Use the positions in the recording and the same active clock as the graphs. Share the lazy map loader, style and attribution with the [HUD](0097-route-map-maplibre-and-openfreemap.md). Opening a route in history also requests tiles from OpenFreeMap, exposing the region and IP address to that provider. No workout or position stream is uploaded. The projected track remains available offline.

A recorded workout is an explicit choice in the briefing. It carries the resolved workout without the old plan association. An explicit null world chooses a free ride even if a course was remembered. Repeating the route selects its original course from the start. The normal briefing checks availability and the rider confirms the start.

Export a copy through the existing save dialog. Reuse an existing FIT file or rebuild it from the sealed recording with the activity encoder.

## Consequences

The [startup index](0111-a-rides-summary-in-its-file-name.md), recording format and simulation remain unchanged. No new dependency or remote permission is required. The first comparison after launch reads the local files, sequentially. Results stay in memory by file name for the provider's lifetime. A large history can take time to compare. The scope is the local history outside the bin. Remote-only rides have a summary page.
