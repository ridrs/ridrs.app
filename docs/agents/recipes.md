<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Recipes

Steps that are easy to get half right. Each recipe assumes the rules of [`AGENTS.md`](../../AGENTS.md): test first, contracts only, no speculative implementation.

## A New Plugin

1. Create `plugins/<id>/` with `manifest.json`, `package.json` and the entry module named in `manifest.entry` (usually `index.ts`). The manifest is validated against `manifestSchema` in `@ridrs/contracts`. It declares `id`, `name`, `version`, `types`, `provides`, `requires` and `entry`. The folder prefix (`metric-`, `ui-`, …) is a convention only ([plugins/README.md](../../plugins/README.md), [core.md](../architecture/core.md)).
2. `package.json`: name `@ridrs/plugin-<id>`, `"private": true`, `"type": "module"`, the license from [LICENSING.md](../../LICENSING.md), and only `@ridrs/contracts` and shared `@ridrs/*` packages as dependencies. Never another plugin: `dependency-cruiser` rejects it (rule 5).
3. Run `pnpm install` so that the workspace links the package.
4. Enter the manifest ID once in the [built-in selection](../../packages/host-profiles/src/selection.ts). Choose `shared` for both hosts, `nativeOnly` for the app, `headlessOnly` for CLI defaults that may be bundled, or `nodeOnly` for providers the WebView cannot load. Keep the directory name equal to the ID for native `-tauri` adapters. The [build](../../apps/native/native-catalogue.ts) reads the declared entry and client paths. Restart Vite after adding a directory. Run `pnpm check:native-bundle`.
5. Check both discovery and startup with `pnpm exec vitest run tests/unit/host-profiles.test.ts apps/native/src/host-start.test.ts` and the [CLI scenarios](../../tests/features/apps/host-profiles.feature). The expected sets express intent. Never regenerate them from the resolver. See [ADR 0274](../decisions/0274-built-in-plugin-selection.md).

### Making a plugin restartable

Register capabilities once in `initialize`. Use `ctx.instance` as a weak key for values shared with later starts. Acquire series writers, subscribe and register services in `start`. Keep per-start work local to that context. Release external handles on abort even if startup fails. Exercise two stop and start cycles on the same host in the [lifecycle scenarios](../../tests/features/core/plugin-lifecycle.feature). See [ADR 0259](../decisions/0259-plugin-lifetime-and-restarts.md).

## A New Capability, Event, State Topic or Service

1. Define and export the contract in `@ridrs/contracts`. Register it once in the matching array of [hostContracts](../../packages/host-profiles/src/contracts.ts). The native app, CLI, recording commands and Cucumber world use that catalogue. Keep scenario-only contracts in [the test world](../../tests/support/world.ts).
2. Declare the actual provider, consumer or UI permission in the corresponding manifest. An optional capability needs a known definition even when a host has no provider. Add scenarios for both cases and keep unknown names as errors. UI capabilities belong to the UI registry and use their manifest declarations.
3. For physics changes, check the focused fixture in [physics plugin tests](../../tests/unit/physics-plugins.test.ts). For the host boundaries and rationale see [ADR 0258](../decisions/0258-host-contracts-and-plugin-profiles.md).

## A New Scenario

- Features live in `tests/features/<area>/` (`activity`, `devices`, `physics`, `ui`, `workout`, …), step definitions in `tests/steps/`, test plugins in `tests/fixtures/plugins/`, and simulated services in `tests/support/simulated-*.ts`.
- Write the scenario first and watch it fail (rule 1). Never weaken an existing scenario.
- A scenario that renders UI is tagged `@ui`. It runs in the second Cucumber profile (`--profile ui`) in happy-dom.
- Hardware stays out of tests: `@ridrs/ble-simulator` and the `simulated-*` fixtures stand in for devices.

## Plugin quality checks

Run `pnpm exec biome check --write plugins/<id>` before the full checks. Check changes to imports and keep simulation timers on the host clock. [ADR 0275](../decisions/0275-plugin-quality-checks.md) explains the remaining accessibility warnings. When removing a warning, remove the corresponding file from that rule's override once no instances remain. Tighten the UI value limits with `pnpm check:ui-values --update` after removing local copies.

## A New ADR

- File `docs/decisions/<NNNN>-<title-in-kebab-case>.md`, starting with `<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->`, then `# ADR <NNNN>: <Title>`, a `Status:` line (for example `proposed on <date>, on the maintainer's request`), then `## Context`, `## Decision`, `## Consequences` and, if needed, `## Open`.
- **Take the next number across all branches**, not only `main`: several worktrees write ADRs in parallel, and numbers have collided before (0052–0057, 0088, 0098). List them with `git for-each-ref --format='%(refname:short)' refs/heads` and `git ls-tree --name-only <branch> docs/decisions/`.
- An ADR becomes `accepted` only when the maintainer says so.
- Add its line to [the ADR index](../decisions/README.md) in the same commit; `tests/unit/adr-index.test.ts` fails without it.

## A New Library

Rule 2: generic helpers come from well-maintained, pure-JS ESM libraries or Node built-ins. Every new library gets an ADR naming the version, the license and the alternatives (example: [ADR 0146](../decisions/0146-documentation-link-check-remark.md)). Pin the exact version (`pnpm add --save-exact`). Check the license against [LICENSING.md](../../LICENSING.md).
