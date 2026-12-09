<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0164: Teleport the Ride from the Route Profile

Status: proposed on 2026-12-09, on the maintainer's request.

## Context

To check a route, its video, its terrain or the trainer's feel at a certain place, the maintainer had to ride there. A ride's distance comes only from the physics (`physics-virtual-speed`, [ADR 0149](0149-the-ride-speed-always-from-the-physics.md)), and nothing could set it from outside. The elevation profile in the route box at the top right (`ui-hud-gauges/route`) already shows the whole route and where the rider is on it.

A jump changes the ride, so it must be on the bus and replay the same (AGENTS.md rules 7 and 13). Physics plugins subscribe to lifecycle events (`activity.*`) only (rule 11).

## Decision

- **A new rider input `activity.teleport-requested`** with `{ distance }`, in m from the ride's start on the odometer, finite and not negative. It is an `activity.*` event because it moves the whole ride, like `activity.world-requested`, so the physics engine may subscribe to it.
- **The physics engine moves the ride.** `physics-engine` sets the distance of its current state (`RideSimulation.teleport`); the next step goes on from there with the speed the ride had. No state is published at once: the next `physics.state` (at most 250 ms later) shows the new place. Before the ride's first step, and without a ride, the input does nothing. While the ride is paused it moves the standing ride, which goes on from there on resume. The road at the new place comes from the spatial layer as always: until the world publishes a window there, the last road holds and a gap is reported.
- **A click in the route box's elevation profile asks for it.** The profile takes clicks (`pointer-events: auto`, a pointer cursor; the rest of the box lets the pointer through). The share of the profile's width under the pointer gives the distance along the route's track; the offset the box already keeps between the track and the odometer (a cut of the video) is subtracted, so the physics gets an odometer distance.
- **Pointer only.** The teleport is a shortcut for checking and debugging, not something a rider needs to ride, so it has no keyboard or controller control (AGENTS.md rule 12 covers what a rider does to ride).

## Consequences

- A recording keeps the input; the replay moves the ride at the same time to the same place (`replay-a-teleport.feature`).
- The ride's distance and time no longer match: a teleport counts no time for the distance it skips, so the ride's average speed and the FIT export show the jump. That is accepted for a check or debugging tool.
- The video world follows the presented distance and seeks there; whether it does so smoothly on the Mac is a manual check.
- The offset between track and odometer is the one at the rider's current place. A click beyond a later cut of the video is off by that cut's length.

## Open

- A keyboard way to teleport, if riders should use it.
