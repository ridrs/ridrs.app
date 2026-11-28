<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0121: Removing Map, Pacers and Groups, the Weekly Goal, Achievements, and Account and Subscription

Status: accepted on 2026-11-28 by the maintainer ("drop some features entirely: map, pacers and groups; weekly goal; achievements; account and subscriptions") and implemented the same day. Amends [ADR 0059](0059-app-areas-as-a-clickable-preview.md) and [ADR 0060](0060-equipment-garage-and-the-frozen-bicycle.md); continues [ADR 0118](0118-removing-events-hidden-cards-and-plan-placeholders.md).

## Context

The clickable preview of [ADR 0059](0059-app-areas-as-a-clickable-preview.md) still held four placeholders: a "Map, pacers and groups" card in the Ride area, a weekly goal (a stepper in Me and a card on Today against a fixed 2.5 hours ridden), two sample achievements in Me, and an "Account and subscription" card in Me. None of them did anything, and none has a use case in sight.

## Decision

- **No map, pacers or groups.** The Ride area's routes no longer end in that card.
- **No weekly goal.** The card `ui-area-me/weekly-goal` is gone from Me's manifest and from `layout.json`, and Me has no weekly goal stepper. Me's client keeps no document of its own any more.
- **No achievements** and **no account or subscription** section in Me. Me holds the athlete profile (FTP, weight, maximum heart rate), the training zones, the activities placeholder and the connected services.
- **Old documents.** Me's `preview` document, still read once on the host side to hand an old FTP and weight to the profile ([ADR 0075](0075-data-sources-for-the-athlete-profile-and-the-training-plan.md)), is no longer strict about `weeklyHours`: it is dropped when the document is read, and the document is written back empty.

## Consequences

- Tests: `app-areas.feature` has scenarios that Ride, Today and Me show none of the four; the garage scenario checks that Me keeps the athlete profile instead of the achievements; the hand-over step expects an empty preview document.
- Each of these comes back only with a use case of its own (AGENTS.md, rule 3).
