<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0200: Trainer connection in the briefing footer

Status: proposed on 2026-12-16 at the maintainer's request. Updates the footer in [ADR 0130](0130-the-briefing-as-a-dialog.md).

## Context

The trainer, heart rate and route checks competed for space with Back and Start Ride, even when everything was ready.

## Decision

Leave the centre empty while a trainer is connected. Otherwise show a short hint and offer **Connect** when the device dialog is available. Keep route availability, download and quality selection together in the route panel.

## Consequences

The rider can still start without a trainer. The device dialog still handles heart rate sensors. A missing route can still prevent a start, with the reason next to the route.
