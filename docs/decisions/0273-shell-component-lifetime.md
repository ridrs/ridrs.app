<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0273: End UI work with its owning component

Status: proposed on 2026-12-22.

## Context

The shell coordinated navigation, slots, imports, capabilities and cleanup in one function. A delayed call to a closed screen's render handle could start another provider even though the screen had released its previous one.

## Decision

[Navigation](../../packages/ui-shell/src/navigation.ts) owns the screen stack and outlets. [Slots](../../packages/ui-shell/src/slots.ts) match contributions. The [component loader](../../packages/ui-shell/src/component.ts) owns module caching, mount state and releases. [Capability renderings](../../packages/ui-shell/src/renderings.ts) take ownership before looking for a provider.

Mark the owner closed before releasing its resources. Immediately release anything registered on a closed owner. Check liveness when a module resolves and when a queued navigation runs. Defer the component's own teardown by a microtask so that React can finish the current render.

## Consequences

A late import cannot attach a component. A late render request cannot bring back a provider. Imports can still finish and be reused by a live component. These guarantees cover resources registered through the shell. Plugins remain responsible for their own asynchronous work. The [shell scenarios](../../tests/features/ui/ui-capabilities.feature) control both orders of completion.
