<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0118: Removing the Events Area, Hiding Cards on Today, and the Plan and Suggestion Placeholders

Status: accepted on 2026-11-28 by the maintainer ("lets remove some stuff: events page, hide and pin stuff to home screen, training: training plans, suggestion") and implemented the same day. Amends [ADR 0059](0059-app-areas-as-a-clickable-preview.md) and [ADR 0071](0071-global-screens-in-a-dialog-over-the-page.md).

## Context

The clickable preview of [ADR 0059](0059-app-areas-as-a-clickable-preview.md) gave the app an Events area, let the rider hide each area's card on Today and show it again in the area, and showed placeholder training plans (Base Builder, FTP Builder) and a suggestion in the Training area. None of them did anything: they were placeholders for features with no use case in sight, and they made the app look further along than it is.

## Decision

- **No Events area.** The plugin `ui-area-events` is gone, with its screen `events`, its menu entry and its card `next-event` on Today. The menu holds Today, Ride and Training. The search finds routes and workouts only; its kinds are `route` and `workout`.
- **Cards on Today are always shown.** `TodayCard` of `@ridrs/ui-preview` has no Hide button, and the areas have no "On Today" section. The Ride and Me areas no longer keep `showOnToday`; documents written before still hold it, and it is dropped when they are read (the Ride area's document is therefore no longer strict). Whether a card shows is up to its area alone, e.g. "Ride again" only while its route is on the device.
- **No plans or suggestion in the Training area.** The calendar, the workouts and the library stay. The training plan from intervals.icu ([ADR 0048](0048-intervals-icu-connection-and-training-plan.md), [ADR 0075](0075-data-sources-for-the-athlete-profile-and-the-training-plan.md)) is unaffected: it is the calendar, not the removed placeholder.

## Consequences

- Tests: `app-areas.feature`, `app-area-changes.feature`, `language.feature` and `controller-bindings.feature` no longer name the Events area; the scenario of the hidden card became "Today shows the card of an area, with nothing to hide it". The search's unit test covers the two kinds left.
- Documents of earlier versions keep working: a stored search document with the kind `event` fails its check and falls back to no chosen kinds.
- Events, a card the rider can hide, training plans and a suggestion for the day come back only with a use case of their own (AGENTS.md, rule 3).
