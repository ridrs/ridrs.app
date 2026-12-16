<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0205: Directions and controls at video junctions

Status: proposed on 2026-12-16. Updates [ADR 0169](0169-turning-onto-another-video-at-a-junction.md) and the position of the button in [ADR 0170](0170-turning-round-onto-a-video-of-the-same-road.md).

## Context

Grimone 3 turns left where Menée 3 continues straight. The old arrows assumed that the current video always went straight. The ride facts covered the choice at the top centre. After a rider returned by map or profile, the junction remained marked as passed.

## Decision

Compare the heading 50 m before the junction on the approach with the heading 50 m beyond each exit on its own track. Each heading spans 25 m on either side of the sample where available. This keeps the turn itself out of the approach and avoids treating a lateral GPS offset as a turn. Within 20° the arrow points straight. Store the current route’s direction as `staySide` alongside the options. Rebuild the version 3 index once as version 4.

Offer the nearest junction with a ready exit. Keep an existing choice if an earlier video becomes ready. A move of at least one sample (5 m) back from the furthest presented distance clears the pass and the old choice. Smaller corrections leave the pass intact.

Use 44 px round arrows at the lower left with 8 px gaps. Start with the current video selected and only the arrows visible. Deliberate focus or a click reveals one tooltip above the row. The name and remaining distance stay in the accessible label. Moving focus away or locking the choice hides the tooltip. The intro uses that corner until it ends or the rider rolls. The HUD leaves room for the controls while present. Turning round still takes R or activation of its own button.

## Consequences

The route switch and its recorded input stay the same. A route may share a directional arrow with another route. Each choice carries its own route name. The arrows describe track geometry and cannot account for road signs or turn restrictions.

See [the manual check](../testing/manual-checks/turning-onto-another-video.md).
