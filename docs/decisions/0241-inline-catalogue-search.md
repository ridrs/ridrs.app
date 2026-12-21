<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0241: Search within Ride and Training

Status: proposed on 2026-12-20

## Context

The global dialog in [ADR 0204](0204-search-by-training-time.md) repeated both catalogues. Ride already knows how to download a route and show its details. Training owns the calendar, the library and the actions on each workout.

## Decision

Remove the search action and dialog. Embed [the same field and filter panel](../../packages/ui-selection/src/area/area.tsx) above the route sections on Ride and below the calendar on Training. Each area passes its own catalogue through [the matching rules](../../packages/ui-selection/src/area/training.ts) and renders the filtered entries with its existing cards. Each area keeps its own query, inclusive ranges and expanded state in memory for the lifetime of the plugin host. Ride continues to store its existing presets and favourites in its settings.

The shared panel retains the [range controls](0239-training-search-ranges.md) and [catalogue pictures](0240-search-preview-intensity.md). The [briefing and ride menu](0238-shared-training-search.md) keep their own confirmation flow.

## Consequences

The rider switches pages to search a different catalogue. The two time budgets are independent. Reset affects the current page. Existing route sections and workout providers group the matches, with ranking applied within each group. The route area requests a missing local history index when its filters are opened. Training reuses the loaded libraries and the selected athlete. No global screen subscribes to both catalogues.
