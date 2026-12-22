<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0258: Share contract registration and test each host profile

Status: proposed on 2026-12-22. Builds on [optional capabilities](0053-secrets-in-an-encrypted-app-file.md) and [app state and services](0068-app-state-and-services-beside-the-bus.md).

## Context

The native app, the CLI and the scenario host maintained three copies of the contract lists. The CLI blocked Scenic and Tabata Songs because it did not know the name `net.http`. Both plugins can start without its provider. It also tried to load the native WebSocket provider and two screens for the device and companion setup.

## Decision

The runtime-neutral [host profiles](../../packages/host-profiles/src/index.ts) depend only on the public contracts. Their [catalogue](../../packages/host-profiles/src/contracts.ts) explicitly lists capability, event, state and service definitions. The native app, headless CLI, replay command and test world all use it. Scenarios add their own definitions to private maps. The core continues to resolve only the contracts passed to it. An unknown optional name still blocks the plugin.

Profiles select plugins through the existing disabled IDs. Native bundling also omits Node modules at build time. Device-specific exclusions, rider choices and CLI flags still apply at startup. The headless host keeps its Node providers and skips the companion screens and native WebSocket adapter. Without HTTP, Scenic reads the last saved catalogue and Tabata Songs leaves its list empty without probing for a downloader.

## Consequences

New contracts have one registration site. A host knowing a contract gives the plugin neither a provider nor permission to use it. New built-in plugins require a decision about which hosts should run them. The [expected sets](../../tests/support/expected-profiles.ts) are reviewed separately from runtime policy. They describe a fresh installation and never restrict installed plugins.

[Resolution tests](../../tests/unit/host-profiles.test.ts) compare real manifests with the expected sets and check a deliberately misspelled optional capability. The [native startup test](../../apps/native/src/host-start.test.ts) uses the bundle and simulated IPC. The [CLI scenario](../../tests/features/apps/host-profiles.feature) replaces local Bluetooth hardware with a simulator and observes a cached Scenic offer through the plugin API.
