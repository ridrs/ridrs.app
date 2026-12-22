<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0272: Keep ride decisions with their consumers

Status: proposed on 2026-12-22.

## Context

The public SDK described a route and also decided when to start a stream, which image to show and when to clear the next ride. Four instruments independently mapped training zones to colours. A change to one mapping could give a rider different colours during and after a ride.

## Decision

Keep schemas, rights, stable world identities and their compatibility semantics in the Apache-2.0 contracts. Use the following owners for application behaviour.

| Former contract export | Owner after migration |
| --- | --- |
| `offlineRoutes`, `listedOffers`, `routeStreamInfo`, `StreamStart`, `streamStart`, `streamStartState` | [Route offers](../../packages/ride/src/route-offers.ts) in `@ridrs/ride` |
| `cardPicture` | [Card presentation](../../packages/presentation/src/card-picture.ts) in `@ridrs/presentation` |
| `rodeNextRide` | [Workout planning](../../packages/workout/src/plan/rode.ts), internal to the completion decision |

The chart, workout widget, HUD and debriefing use the [same zone index and ramps](../../packages/presentation/src/zone-palette.ts). Contrast, geometry and the fixed scale for comparing prescriptions stay with each instrument. The HUD separates coordinate projection and picking from React, map rendering, the elevation profile and ride commands.

## Consequences

The repository and the available installable plugin releases were checked before removing the old exports from the 0.1 workspace. External source using them needs migration. The application packages use AGPL-3.0-or-later. Re-exporting them from contracts would reverse the dependency and cross the SDK licence boundary. Independent plugins can keep consuming the public data and make their own decisions. Manifest, service, recording and state formats stay unchanged.

[Stream retries](../../packages/ride/src/stream-start.test.ts), [ride completion](../../packages/workout/src/plan/rode.test.ts), [zone colours](../../packages/presentation/src/zone-palette.test.ts) and [map picking](../../plugins/ui-hud-gauges/client/map-projection.test.ts) exercise the owners directly.
