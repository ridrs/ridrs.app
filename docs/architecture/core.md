<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Application Core

How it grew: [phase 1](../history.md#phase-1-the-application-core). What it gives riders: [everything is a plugin](../features/plugin-architecture.md).

The headless foundation of **ridrs**: a contract-driven plugin host and a typed in-memory event bus.

## Packages and Boundaries

- **`@ridrs/contracts` (`packages/contracts`)**: Public developer contracts licensed under `Apache-2.0`. Defines `manifestSchema`, `definePlugin`, `defineEvent`, `defineCapability`, `Clock`, `PluginContext`, `Diagnostic`, and `RidrsError`. Imports no internal packages.
- **`@ridrs/core` (`packages/core`)**: Platform runtime licensed under `AGPL-3.0-or-later`, runtime-neutral (Node and WebView). Implements `discoverPlugins`, `resolveCapabilities`, `CapabilityRegistry`, `EventBus`, `DiagnosticCollector`, and `PluginHost`. Uses contracts and the temporal and spatial math packages.
- **`@ridrs/host-profiles`** supplies [one typed catalogue](../../packages/host-profiles/src/contracts.ts) and the [built-in plugin selection](../../packages/host-profiles/src/selection.ts). The [host defaults](../../packages/host-profiles/src/index.ts) and [native build](../../apps/native/native-catalogue.ts) use this selection ([ADR 0274](../decisions/0274-built-in-plugin-selection.md)). It imports only contracts. The CLI, native app, replay and Cucumber share registrations. Each scenario adds its own definitions. [ADR 0258](../decisions/0258-host-contracts-and-plugin-profiles.md) explains how the profile tests distinguish resolution from startup.
- **`@ridrs/headless` (`apps/headless`)**: Headless CLI composition root licensed under `AGPL-3.0-or-later`. Discovers plugins from a target directory, starts the `PluginHost`, and handles graceful shutdown on `SIGINT`/`SIGTERM`.

Architectural boundaries are enforced in CI via `dependency-cruiser` (`.dependency-cruiser.cjs`). Plugins use public contracts and the shared packages permitted for their role. Imports from `@ridrs/core`, `apps/*` or another plugin's folder are forbidden. [ADR 0272](../decisions/0272-route-rules-and-presentation.md) lists the route, display and planning functions moved out of the public SDK. The [plugin checks](../decisions/0275-plugin-quality-checks.md) apply to the entire plugin tree.

## Plugin Discovery & Manifest Validation

Discovery goes through the `PluginSource` port, so the core stays runtime-neutral (see [ui-and-activity.md](ui-and-activity.md#runtime-neutral-core)). `createFileSystemPluginSource(dir)` (Node-only entry `@ridrs/core/node`, `tinyglobby`) lists the immediate subdirectories of a plugin root; `createBundledPluginSource(set)` takes a plugin set bundled at build time. Every candidate's `manifest.json` is validated against `manifestSchema` (Zod v4 `.strict()` plus `semver`):

- Missing `manifest.json` reports `missing-manifest`.
- Invalid JSON or schema violations report `invalid-manifest` with field-level details.
- Duplicate `id` values across folders report `duplicate-id` and reject all conflicting folders.

## Capability Resolution & Lifecycle

1. **Resolution**: `resolveCapabilities` validates that every capability referenced in `provides`/`requires` has a registered `CapabilityContract` (`unknown-capability`), checks `single` cardinality conflicts (`ambiguous-provider`), verifies providers exist (`missing-capability`), and uses `dependency-graph` (`DepGraph`) to detect cycles (`dependency-cycle`) and compute a deterministic topological `startOrder` (ties broken alphabetically by plugin `id`).
2. **Lifecycle**:
   - `initialize(ctx)`: Providers register implementations via `ctx.capabilities.provide(contract, impl)`. Providing an undeclared capability fails with `undeclared-capability`; omitting a declared capability fails with `capability-not-provided`.
   - `beforeStart(ctx)` is optional. Every plugin in the batch completes preparation before any start hook runs. The recorder attaches its pre-roll observation here.
   - `start(ctx)`: Started plugins may publish and subscribe to events. After all startable plugins start, the host emits `core.host.started`.
   - `stop(ctx)`: Called in reverse dependency order (`stopPlugin(id)` stops transitive dependents first). All event subscriptions of a stopped plugin are automatically unsubscribed.
   - `dispose(ctx)`: Stops running plugins if needed, then disposes all initialized plugins in reverse initialization order.
3. **Failure Isolation**: A plugin failing to load (`entry-load-failure`) or throwing in `initialize`/`start` (`lifecycle-failure`) transitions to `failed`, and its transitive dependents transition to `blocked`, while unrelated plugins continue running.

### Restarting in the same host

A plugin has one identity, `ctx.instance`, across `stopPlugin` and `startPlugin`, also when the entire host stops and starts again. The first context covers initialization and the first start. Later starts receive fresh contexts and signals. Providers initialize once. A consumer can restart only when its providers have started. Restart stopped providers first, then their consumers.

[PluginRun](../../packages/core/src/plugin-run.ts) owns the timers, observations and validity checks for one start. Stop immediately aborts the signal and prevents scheduling or registering more work. The stop hook can send a final device disconnect before the host removes its keys and subscriptions. The same release path runs after a failed hook. [ADR 0259](../decisions/0259-plugin-lifetime-and-restarts.md) lists the lifetime of each resource.

## Typed In-Memory Event Bus

- Events are defined with `defineEvent(id, zodSchema)`.
- Every published event is validated synchronously against its Zod schema (`invalid-event-payload` on failure) and wrapped in an immutable `EventEnvelope` (`id`, `type`, `payload`, `source`, `timestamp` from the injected `Clock`).
- Delivery uses RxJS `Subject` and `queueScheduler` to guarantee synchronous run-to-completion FIFO semantics: an event is delivered to all subscribers before any event published *during* a subscriber handler is dispatched.
- Subscriber exceptions are isolated and reported as `event-handler-failure` diagnostics without affecting the publisher or other subscribers.

## Host Observation and Description

- **Permissions.** A manifest may declare `permissions`; the only value is `observe-host` (anything else: `invalid-manifest`). It grants `ctx.host`; without it every call throws `RidrsError('permission-denied')` ([ADR 0030](../decisions/0030-host-observation-permission.md)).
- **`ctx.host.observe({ onEvent, onDiagnostic })`.** `onEvent` gets every envelope synchronously at publish time, after validation and before queued delivery: the one global publish order, nested publishes included. Observers are read-only (publishing from one throws), a throwing observer becomes one `event-handler-failure`, observations end when the plugin stops. Composition roots use the same tap as `PluginHost.observe(owner, observer)`.
- **Settings** ([ADR 0054](../decisions/0054-plugin-settings-and-remembered-devices.md)). `"persistence": ["machine"]` grants `ctx.settings.machine(document)`, only to plugins of a driver type (`transport`, `storage`, `ui`, `device`; else `invalid-manifest`), without it `permission-denied`. A document is `{ name, version, schema, migrate? }`; `read()` never rejects (unusable values: `settings-invalid`), `write()` replaces `config/machine/<plugin id>/<name>.json` atomically (`AppFiles.replace`) in the host's `storage.app-files` (or `PluginHostOptions.settingsFiles`); without them (a replay) nothing is read or written.
- **App state and services** ([ADR 0068](../decisions/0068-app-state-and-services-beside-the-bus.md), [app-state-and-services.md](app-state-and-services.md)). Two channels beside the bus, for the same input-side types as settings. Manifest: `state: { owns, watches }` and `services: { provides, calls }` (strict; on any other type `invalid-manifest`). `ctx.state` (`set`, `remove`, `get`, `entries`, `watch`: one owner per key, validated, deliveries coalesced per microtask) and `ctx.services` (`provide`, `call`: one provider, or routed to the owner of `request.key`); undeclared use `undeclared-state` / `undeclared-service`, other types `permission-denied`. Composition roots register the definitions (`PluginHostOptions.states`, `.services`); unregistered ones in a manifest are `unknown-state` / `unknown-service`, two providers of a service without a key `ambiguous-service` (all blocked). `PluginHost.getState`, `callService`, `observeState` and `watchState` serve roots, bridges and tests. Neither channel is recorded.
- **`ctx.host.describe()`.** The platform (from `PluginHostOptions.platform`), the plugin set (`id`, `version`, `types`, `provides`, `requires`, `state`), the disabled plugins, the capability resolution and `TEMPORAL_DEFAULTS`. `PluginHost.getProviders(contract)` lists the providers of a `multiple` capability for composition roots (the replay's configuration snapshot).
- The core still knows no concrete event, plugin or file: recording lives in `recording-session` ([recording-and-replay.md](recording-and-replay.md)).

## Logical Time, Turns and the Input Queue

- **Clock.** `ctx.clock` is the host's logical clock: `now()`, `scheduleAt`, `scheduleEvery`, `cancel`. `LiveClock` runs on a monotonic time source (`PluginHostOptions.timeSource`, `timers`), `ReplayClock` on the replay (`PluginHostOptions.replay`). A plugin's tasks are cancelled when it stops.
- **Turns.** Every task and every external input is one synchronous turn with one logical time; items run in `(logical time, tasks before inputs, sequence number)` order.
- **Inputs.** `ctx.inputs.accept` and `PluginHost.publishEvent` queue external inputs (`input: true`, `receivedAt`); `PluginHost.input(run)` runs a composition root's action as an input turn; `injectInput` and `advanceTo` drive a replay host. Publishing or writing a series outside a turn throws `outside-turn`, except publications of input-side plugins, which are accepted as inputs.
- **Envelopes** carry a global `seq`; ids and `ctx.ids` derive from the host's `runId` (in `describe()`).
- Details and the ordering rules: [time-and-scheduling.md](time-and-scheduling.md).

## Optional Capabilities

A manifest may list `optionalRequires`: the plugin starts after their providers when they are there and may access them (`ctx.capabilities.find` returns the provider or `undefined`; their series may be read), but a missing provider does not block it. `physics-engine` uses `physics.trainer-load` this way, `physics-trainer-load` the virtual gear ([ADR 0053](../decisions/0053-optional-capabilities.md)).
