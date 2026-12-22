<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0262: Bind device inputs to one connection attempt

Status: proposed on 2026-12-22.

## Context

A trainer can appear both directly and through a phone. An adapter may even reuse a handle on reconnect. A rejection from a write started on the old connection could then mark a working trainer as lost. A change of shifting mode could also record a redundant freewheel input.

## Decision

[Selection](../../packages/ble-peripheral/src/selection.ts) orders sightings and calculates how long to wait. [Scans](../../packages/ble-peripheral/src/scans.ts) own discovery timers. Each [connection](../../packages/ble-peripheral/src/connection.ts) owns the current attempt, its subscriptions, reads, write queue and retry timers. Retire that attempt before disconnecting. Discard its late completions even if the device ID and adapter handle match again. Keep the existing [write timeout](0184-newest-trainer-command-wins-and-reconnect-on-a-stalled-write.md) for a live attempt.

Rust passes through raw device data and timestamps. Keep the existing `ble_adapter_state` diagnostic for compatibility. [Trainer choices](../../plugins/ui-settings/trainer-choices.ts) derive the effective freewheel from the saved choice and who shifts. A shifting change publishes a freewheel input only when the effective value changes. Explicit choices and the initial handover to each ride still reach the simulation as inputs.

## Consequences

A rider can choose the other route during a ride. Losing a link does not silently select a different trainer. The [simulator scenarios](../../tests/features/devices/device-links.feature) exercise both changes of route. [Connection tests](../../packages/ble-peripheral/src/connection.test.ts) deliberately reuse a handle. The [hardware check](../testing/manual-checks/trainer-control.md) covers the phone and the real control point.
