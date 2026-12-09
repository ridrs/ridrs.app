<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Recipes

Steps that are easy to get half right. Each recipe assumes the rules of [`AGENTS.md`](../../AGENTS.md): test first, contracts only, no speculative implementation.

## A New Plugin

1. Create `plugins/<id>/` with `manifest.json`, `package.json` and the entry module named in `manifest.entry` (usually `index.ts`). The manifest is validated against `manifestSchema` in `@ridrs/contracts`. It declares `id`, `name`, `version`, `types`, `provides`, `requires` and `entry`. The folder prefix (`metric-`, `ui-`, …) is a convention only ([plugins/README.md](../../plugins/README.md), [core.md](../architecture/core.md)).
2. `package.json`: name `@ridrs/plugin-<id>`, `"private": true`, `"type": "module"`, the license from [LICENSING.md](../../LICENSING.md), and only `@ridrs/contracts` and shared `@ridrs/*` packages as dependencies. Never another plugin: `dependency-cruiser` rejects it (rule 5).
3. Run `pnpm install` so that the workspace links the package.
4. Hosts find the plugin by themselves. The native app bundles every `plugins/*/manifest.json` at build time (`apps/native/src/bundled-plugins.ts`). The headless app loads the plugin folders it is given. A plugin that only works in the native app goes into `PLUGINS_FOR_OTHER_RUNTIMES` in `apps/headless/src/main.ts`, with a comment saying why.

## A New Capability, Event, State Topic or Service

A contract defined in `@ridrs/contracts` (or a shared package) is only known to a host that lists it. Every host has its own lists, and a missing entry fails quietly: nothing resolves, nothing is published, and the scenarios fail without a clear message. Add it to:

| Host | File | Lists |
|---|---|---|
| native app | `apps/native/src/compose.ts` | `CAPABILITIES`, `RIDRS_EVENTS`, `STATES`, `SERVICES` |
| headless app | `apps/headless/src/main.ts` | `CAPABILITIES`, `EVENTS`, `STATES`, `SERVICES` |
| Cucumber world | `tests/support/world.ts` | the capability list in the constructor, `PHASE_3_EVENTS`, `TEST_STATES`, `TEST_SERVICES` |
| physics unit tests | `tests/unit/physics-plugins.test.ts` | only for physics capabilities |

Search for an existing contract of the same kind (for example `metricCadenceCapability`) to find every place.

The same holds for an existing contract that a plugin starts to use: a host that loads the plugin blocks it when the plugin's manifest names a state topic or service the host does not list, even one that has no provider there (`unknown-state`, `unknown-service`). A UI plugin is then simply not mounted.

## A New Scenario

- Features live in `tests/features/<area>/` (`activity`, `devices`, `physics`, `ui`, `workout`, …), step definitions in `tests/steps/`, test plugins in `tests/fixtures/plugins/`, and simulated services in `tests/support/simulated-*.ts`.
- Write the scenario first and watch it fail (rule 1). Never weaken an existing scenario.
- A scenario that renders UI is tagged `@ui`. It runs in the second Cucumber profile (`--profile ui`) in happy-dom.
- Hardware stays out of tests: `@ridrs/ble-simulator` and the `simulated-*` fixtures stand in for devices.

## A New ADR

- File `docs/decisions/<NNNN>-<title-in-kebab-case>.md`, starting with `<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->`, then `# ADR <NNNN>: <Title>`, a `Status:` line (for example `proposed on <date>, on the maintainer's request`), then `## Context`, `## Decision`, `## Consequences` and, if needed, `## Open`.
- **Take the next number across all branches**, not only `main`: several worktrees write ADRs in parallel, and numbers have collided before (0052–0057, 0088, 0098). List them with `git for-each-ref --format='%(refname:short)' refs/heads` and `git ls-tree --name-only <branch> docs/decisions/`.
- An ADR becomes `accepted` only when the maintainer says so.
- Add its line to [the ADR index](../decisions/README.md) in the same commit; `tests/unit/adr-index.test.ts` fails without it.

## A New Library

Rule 2: generic helpers come from well-maintained, pure-JS ESM libraries or Node built-ins. Every new library gets an ADR naming the version, the license and the alternatives (example: [ADR 0146](../decisions/0146-documentation-link-check-remark.md)). Pin the exact version (`pnpm add --save-exact`). Check the license against [LICENSING.md](../../LICENSING.md).
