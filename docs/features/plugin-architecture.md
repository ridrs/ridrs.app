<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Everything Is a Plugin

## What Riders Get

- **An app that grows without breaking.** Devices, physics models, worlds, training platforms, screens and widgets are all plugins: more than a hundred. A new trainer protocol, a new resistance or a new platform is one more plugin, not a change to the rest.
- **Plugins the rider controls.** Settings › Plugins lists every plugin with a switch. A plugin packed as a ZIP is installed by dropping it onto the window, and the drop shows what it asks for before the rider lets go.
- **One broken plugin does not take the app down.** It fails alone; what depends on it is blocked, everything else keeps running.
- **The same core everywhere.** The headless app, the Mac and Android app and the replay run the same core and the same plugins, composed differently.

## Why It Is Hard

- **Plugin systems decay.** Without enforcement, a plugin imports another plugin's internals "just once", the core learns about a concrete device, and the architecture on paper is no longer the architecture in the code.
- **Order and wiring.** Plugins depend on each other's services, sometimes optionally. Someone must resolve who provides what, in which order to start, and what happens when a provider is missing or two claim the same thing.
- **The simulation must stay replayable.** If any plugin may read a setting, call a service or listen to any event, a ride's outcome depends on things that are not recorded.
- **A plugin installed at run time** brings code the app did not build, and may want to start programs on the device.

## How ridrs Solves It

**Contracts, not imports** ([core](../architecture/core.md), [AGENTS.md](../../AGENTS.md), rule 5):
- A plugin is a folder with a `manifest.json` and an entry. The manifest is authoritative: id, version, types, the capabilities it `provides` and `requires`, `optionalRequires`, permissions, state and services. It is validated strictly with zod and semver.
- Plugins talk only through **events** on a typed bus and **capabilities** in a registry, both defined in `@ridrs/contracts` (Apache-2.0; independently developed plugins may choose their own licence where legally permissible, [LICENSING.md](../../LICENSING.md)).
- The core knows no concrete plugin, event or file. Composition roots register the contracts and choose the plugins.

**Resolution and lifecycle:**
- The host resolves capabilities before anything starts: unknown capabilities, two providers of a `single` capability, missing providers and cycles are reported with their own codes. The start order is a deterministic topological sort, ties broken by id.
- `initialize`, `start`, `stop` and `dispose` run in dependency order. A plugin that throws becomes `failed`, its dependents `blocked`, and the rest runs. A stopped plugin loses its subscriptions, tasks and series automatically. After a [restart in the same host](../architecture/core.md#restarting-in-the-same-host), rider and bicycle parameters follow the next ride and delayed work from the previous start cannot overwrite the new state.
- An **optional** capability starts a plugin after its provider when there is one, without blocking it when there is none ([ADR 0053](../decisions/0053-optional-capabilities.md)).

The [headless profile](../decisions/0258-host-contracts-and-plugin-profiles.md) can read a saved Scenic catalogue without an HTTP provider. Tabata Songs starts with an empty list in this case. Device setup, companion pairing and the native WebSocket provider stay in the native app.

**The bus:** every event is validated against its schema when it is published and wrapped in an immutable envelope. Delivery is synchronous, run-to-completion and FIFO: an event reaches every subscriber before any event published during a handler. A throwing subscriber is reported and isolated.

**Simulation on the bus, app state beside it** ([ADR 0068](../decisions/0068-app-state-and-services-beside-the-bus.md), [app state and services](../architecture/app-state-and-services.md)):
- The bus carries what a replay or a continued ride needs: rider input, device data, derived events.
- Accounts, catalogues and downloads are **app state by key**; requests such as "download" or "upload" are **services**. Neither is recorded.
- The manifest schema allows state, services and settings only for plugin types on the input side. Simulation plugins cannot even declare them, so a ride cannot depend on something unrecorded.

**Boundaries checked on every lint.** `dependency-cruiser` enforces 55 rules, among them:
- plugins import only contracts and shared contract packages, never the core, an app or another plugin;
- the core imports only contracts and stays runtime-neutral (Node and WebView);
- only the physics engine owns a timer, and physics plugins import contracts only;
- only device and transport plugins reach Bluetooth;
- simulation code knows no presentation and no UI;
- Garmin's FIT SDK appears only in tests ([FIT without Garmin's SDK](fit-files.md)).

Biome forbids wall-clock time and timers in simulation code. What import rules cannot see is tested: that physics plugins subscribe only to lifecycle events, and that no UI manifest publishes a `physics.*` event.

**Plugins the rider installs** ([ADR 0106](../decisions/0106-plugins-the-rider-switches-installs-and-removes.md)):
- The rider's choices are a file read before the host starts; a change takes effect at the next start.
- An installed plugin is a ZIP of its manifest and one bundled module, unpacked into the media storage and loaded through the app's media scheme. The content security policy allows scripts from there only below `plugins/`.
- A plugin that starts a program on the device names it in its manifest. The program is granted at install time and started without a shell, by name only. The first such plugin, a downloader of YouTube videos, lives outside the repository.

## Measured

- **More than a hundred plugins,** composed into the headless app, the native app and the replay. A unit test reads every manifest and checks that no simulation plugin declares app state or services (`tests/unit/app-channels.test.ts`).
- **55 `dependency-cruiser` rules,** run with Biome and the link check on every `pnpm lint`.
- **The core's guarantees have scenarios** in `tests/features/core/`: discovery, manifest validation, capability resolution, lifecycle and failure isolation, the event bus, subscriptions, settings, app state and services.
- **Extension without change:** Phase 6 added gravity, the road and the environment as new plugins behind existing capabilities; `physics-engine` and `physics-total-resistance` were not changed ([physics](physics.md)).

## Try It

Start the headless host with the real plugins and a simulated trainer, and switch one off:

```bash
pnpm --filter @ridrs/headless start -- --plugins plugins --plugins tests/fixtures/plugins/simulated-trainer --disable transport-ble-noble
```

How to write a plugin, a contract or a scenario: [recipes](../agents/recipes.md).

## Further

- Architecture: [core](../architecture/core.md), [app state and services](../architecture/app-state-and-services.md), [time and scheduling](../architecture/time-and-scheduling.md), [UI and activity](../architecture/ui-and-activity.md).
- [Repository map](../guide/repository-map.md): what each plugin prefix means.
- Decisions:
  - [ADR 0003](../decisions/0003-event-bus-rxjs.md): the event bus;
  - [ADR 0004](../decisions/0004-validation-zod-and-semver.md): validation;
  - [ADR 0005](../decisions/0005-dependency-graph.md): the dependency graph;
  - [ADR 0008](../decisions/0008-quality-biome-and-dependency-cruiser.md): Biome and dependency-cruiser;
  - [ADR 0053](../decisions/0053-optional-capabilities.md): optional capabilities;
  - [ADR 0068](../decisions/0068-app-state-and-services-beside-the-bus.md): app state and services;
  - [ADR 0106](../decisions/0106-plugins-the-rider-switches-installs-and-removes.md): plugins the rider installs.
- Code: `packages/contracts/`, `packages/core/`, `plugins/plugins-manager/`, `.dependency-cruiser.cjs`.
