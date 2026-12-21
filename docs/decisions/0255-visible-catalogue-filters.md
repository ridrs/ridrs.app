<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0255: Make catalogue filters visible and reversible

Status: proposed on 2026-12-21

## Context

The search panorama repeated the landscape above Ride. Opening the sidebar changed the width and arrangement of the cards. With the [inline search](0241-inline-catalogue-search.md) collapsed, the filter count left riders guessing which constraints excluded a ride or workout. On a narrow display the results count followed the entire panel. With a short result list the browser scrolled back to the calendar as the rider typed.

## Decision

Replace the decorative panoramas from [ADR 0240](0240-search-preview-intensity.md) and the wide-screen sidebar from [ADR 0241](0241-inline-catalogue-search.md) with a plain search bar and a panel directly beneath it. The cards keep the full catalogue width. Category lists open over the controls so the rows stay in place. Escape closes the list before closing the panel. Keep the existing Back action that restores all workouts on Training. Both the filter toggle and the results button keep the selection when closing the panel. The results button also focuses the first match.

[AreaSearch](../../packages/ui-selection/src/area/area.tsx) keeps the count near the field and derives removable buttons from the same filters used for matching. Ride supplies its saved presets and their removal actions. While the panel is open the controls show the values directly, keeping the sliders in place under a dragging finger. The three duration shortcuts set the same inclusive upper limit as the slider.

Allow complete country names, workout goals and library folders alongside title fragments. Reuse the catalogue's accent and multiplication sign handling. Keep direction queries and the briefing and ride menu selectors scoped to names.

## Consequences

The rider can undo one constraint, clear filters while keeping the query after an empty search, or reset the page. A partial title such as “sweet” stays specific. The full goal “sweet spot” also finds workouts whose names omit the goal. The expanded panel uses vertical space even on wide screens. Reserving the visible page for search leaves space below short result lists.
