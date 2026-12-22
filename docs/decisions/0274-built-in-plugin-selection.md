<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0274: Select each built-in plugin once

Status: proposed on 2026-12-22. Revises the build mechanism in [ADR 0016](0016-bundled-plugins-vite.md) and the separate product lists in [ADR 0258](0258-host-contracts-and-plugin-profiles.md).

## Context

Adding a Node provider required matching edits to two Vite globs and startup expectations. Runtime exclusions duplicated the product selection. The globs also assumed specific entry filenames.

## Decision

Review a single [selection](../../packages/host-profiles/src/selection.ts) by manifest ID. Each built-in belongs to exactly one group.

| Group | Native bundle | Native start | Headless start |
| --- | --- | --- | --- |
| shared | yes | yes | yes |
| nativeOnly | yes | yes | no |
| headlessOnly | yes | no | yes |
| nodeOnly | no | no | yes |

The [Vite catalogue](../../apps/native/native-catalogue.ts) reads the manifests during the build, filters Node providers by ID and emits lazy imports of the declared entries and UI clients. Vite and Vitest load the same catalogue. The core still validates raw manifest data and resolves the declared contracts. The policy applies to built-ins. An installed plugin can be discovered without adding its ID here.

## Consequences

[Expected starts](../../tests/support/expected-profiles.ts) combine positive groups independently of the runtime exclusions, bundler and resolver output. Changes to group membership now require product review in the selection file. The [profile tests](../../tests/unit/host-profiles.test.ts) compare real disk and bundled manifests, declared modules, event permissions, both route landscape keys and resolved starts. The CLI and simulated native start check actual running plugins. The release check rejects every Node provider ID and known implementation markers. Dependency Cruiser permits Tauri imports in the native adapters with the `-tauri` suffix.
