<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0265: Keep video junctions independent of the renderer

Status: proposed on 2026-12-22. Amends T1 of [ADR 0169](0169-turning-onto-another-video-at-a-junction.md).

## Context

The junction index checked the name of the video landscape before reading a timed GPX. A change to that name removed both directions of a crossing and any reversals. The briefing could also lose a selection during a catalogue update. A saved world contains the landscape and the route name that were valid when the rider chose it.

## Decision

The [index](../../plugins/route-junctions/junction-index.ts) considers listed, ready video offers. A video offered only as a clip within another route stays excluded. Each run takes one sorted snapshot of offer IDs and optional road revisions. A pinned edition uses its road GPX. Other videos use the timed track named by the control file. A missing or unreadable track cannot contribute junctions.

The [catalogue boundary](../../packages/contracts/src/route-world.ts) retains the original video landscape name when creating a video world. An exact landscape and route match takes precedence when reading a saved world. For the original video landscape, a listed video can also be found by stable offer ID or by an unambiguous local route name. Other landscapes retain their own namespaces.

The briefing uses the current offer for a new start. Lookup leaves recorded worlds intact. Replay continues to consume the original inputs, including the terrain.

## Consequences

Changing the renderer alone requires no index rebuild or recording migration. A different road revision still triggers a track check. The index format and geometry rules are unchanged. The renderer still needs usable media before it can offer a turn.

The [junction scenario](../../tests/features/world/route-junctions.feature) checks both directions, reversals and the persisted index. The [briefing](../../tests/features/ui/briefing.feature) and [replay](../../tests/features/recording/terrain-as-input.feature) scenarios cover a new start and a ride with the original landscape ID.
