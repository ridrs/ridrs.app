<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0129: The Next Ride Open to the Right

Status: proposed on 2026-12-01. The maintainer asked for it ("no visible border on the right side of the box", "the extra photo background is wrong", "the top border should be longer", with a target design). Amends [ADR 0125](0125-removing-the-free-ride-and-ride-again-tiles.md).

## Context

Since ADR 0125 the next ride is a pane of blue glass with a thin outline all the way round. It reads as a flat, closed box on the picture behind the page. In the maintainer's target the box is only defined on its left, and runs into the one picture behind it on its right. Only the tile's background is to change: the type, the buttons, the radii, the spacing, the size and the layout of the page stay.

## Decision

- **One picture.** The tile has no picture of its own. The one behind the page (ADR 0122) shows through it: the route's, or ridrs' own. A second picture in the tile was tried and rejected.
- **Dark glass, open to the right.** The glass is dark instead of blue, thickest on the left behind the words, and gone before the right side. The outline fades out sooner, but its top line runs almost across the tile. On a medium screen the tile reaches past the dark bands of the picture, so its glass holds longer. This replaces the edge that was whole all the way round. While something the tile takes is dragged, it still shows a whole edge in volt, as a drop target.
- **The small words stay light.** The calendar's name takes the text colour. The chart takes its text colours from the system's colour scheme, but the tile is always dark, so the tile sets the chart's text and FTP line to its own muted text colour. The zones keep their colours.

## Consequences

- The content, its order, its size, the state, the services and the drag and drop are unchanged.
- Tests: in `next-ride.feature` the check that no layer covers the tile's whole edge is replaced on purpose: the tile has no picture of its own, and its glass and its edge fade out to the right, and its top edge runs further than the rest.
