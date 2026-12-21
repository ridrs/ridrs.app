<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0238: Share training search across the three entry points

Status: proposed on 2026-12-18

## Context

The [global search](0204-search-by-training-time.md) opens details. The briefing and the ride menu keep a draft until the rider confirms. Their lists include choices such as free ride, planned workouts and courses that cannot be switched to during a ride. The same typed query should work in each place.

## Decision

Use `@ridrs/ui-selection` for name matching, the search field, detection of nearby rows and the lifecycle of chart and elevation previews. Each caller supplies its own eligible items. The two selectors also share the filter rules for workout folders and planned entries.

Match all terms as substrings in any order, ignoring case and combining marks and treating × as x. Keep the order of a phrase containing a separate hyphen so the start of a route remains searchable. Clearing the field keeps the filters and draft. Down after typing moves to the first enabled match.

## Consequences

The global dialog keeps time and history ranking, paging and navigation. The selectors keep their catalogue order and confirmation behaviour. Only the displayed rows and their neighbours need to mount previews. A missing provider leaves the result usable. The three plugins declare their own UI capability uses.
