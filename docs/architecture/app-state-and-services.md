<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# App State and Services

What it gives riders: [everything is a plugin](../features/plugin-architecture.md), [intervals.icu and Strava](../features/training-platforms.md).

AGENTS.md rule 13: simulation on the bus, app state beside it. Two channels beside the simulation bus ([ADR 0068](../decisions/0068-app-state-and-services-beside-the-bus.md); the reasoning, references and alternatives: [the proposal](../ideas/app-state-and-services.md)). The bus carries the ride; app state carries the current value of the app's things by key; services carry the app's requests. Neither is recorded, replayed or re-executed when a ride continues.

## Which channel

**"Does a replay or a continued ride need it to reproduce the ride?"**

| Answer | Channel | Examples |
|---|---|---|
| Yes | simulation bus (`ctx.events`, `ctx.inputs`) | rider input that changes the ride (`activity.*-requested`, `drivetrain.shift-requested`, `trainer.erg-requested`), device data and connections, terrain and position, every derived event |
| No, a value | app state (`ctx.state`) | an offer and its download progress, an account, a plan |
| No, a request | a service (`ctx.services`, `ctx.call`) | download, remove, connect, upload |
| Both | the owner keeps it as app state or settings and **hands it to the ride as an input** | the garage's bicycle (`equipment.bicycle-changed`, ADR 0060) |

App state never reaches the simulation by any other path; a service that changes the ride must not exist (a provider that should change it publishes an input, as before). There is no order between the channels: a UI renders from the latest of each.

## App state

- **Topics** are `defineState(id, schema)` (`@ridrs/contracts`, `app-state.ts`). Composition roots register them (`PluginHostOptions.states`), like events; the core knows no concrete one. An unregistered topic in a manifest is `unknown-state` at start, and its plugin is blocked.
- **Keys** are strings; the first plugin that sets a key owns it until it removes it or stops (`state-key-owned` for anyone else, naming both plugins). Several plugins may own keys of one topic: the topic is the merge. For such topics, keys are `<plugin id>/<local id>` by convention.
- **Validation** on every `set`, once, in the writer: `invalid-state-value` with the paths of the issues.
- **Delivery** (`StateStore`, `packages/core/src/state-store.ts`): a watcher's first delivery is the snapshot (`changed` = every key, also when there is none), then the keys changed since its last delivery, each with its last value. All deliveries of a tick are coalesced into **one `queueMicrotask` flush**: never inside a turn, never inside the writer. Writes made during a delivery go into the next flush; a watcher that writes the topic it is receiving gets one `state-feedback` diagnostic. A listener that throws is an `event-handler-failure`.
- **Lifetime**: memory only. A stopped plugin's watches end and its keys are removed (delivered as removed); an owner that needs its state after a restart keeps it in its storage and sets it again at start.

## Services

- **Definitions** are `defineService(id, { request, response, keyedBy? })` (`services.ts`), registered by composition roots (`PluginHostOptions.services`). `keyedBy` names a topic; the request must then have `key: z.string()` (checked when the service is defined).
- **Routing** (`ServiceRegistry`, `packages/core/src/service-registry.ts`): a service without a key has one provider (two: `ambiguous-service` at start, both blocked); a keyed call goes to the owner of `request.key` in the topic (`unknown-key` if none). No provider, or one that stopped: `service-unavailable`. A service in `calls` without a provider blocks nobody.
- **Restarts.** Register handlers in `start`. A call checks the issuing start and provider registration before dispatch and after the handler resolves. Queued work from a stopped context fails with `plugin-not-active`. [ADR 0259](../decisions/0259-plugin-lifetime-and-restarts.md) also covers pending settings writes.
- **Validation** of the request before the handler (`invalid-request`) and of the answer after it (`invalid-response`). A handler's `RidrsError` reaches the caller as it is; any other error becomes `service-failed` with its message.
- **Answers are quick**: a handler answers when the work is accepted. Long work is a call that starts it, state that reports it, and a call that cancels it. The handler runs after a microtask: never inside its caller or a turn.

## Who may use them

Only plugins of the types `transport`, `storage`, `ui`, `device`, `recording` and `export` (`APP_CHANNEL_TYPES`; ADR 0069 added the recorder and its exports, which a replay leaves out; settings keep `PERSISTENCE_TYPES`) declare and use them. **Device plugins run in a replay** (they decode recorded raw data): they may own state and provide services, but never declare `state.watches` or `services.calls` (`invalid-manifest`).

| Manifest | Grants | Without it |
|---|---|---|
| `state.owns: [topic]` | `ctx.state.set`, `remove`, `get`, `entries` | `undeclared-state` |
| `state.watches: [topic]` | `ctx.state.watch`, `get`, `entries` | `undeclared-state` |
| `services.provides: [service]` | `ctx.services.provide` | `undeclared-service` |
| `services.calls: [service]` | `ctx.services.call` | `undeclared-service` (rejects) |
| `ui.state: [topic]` (ui plugins) | the client's `ctx.state.watch` | `undeclared-state`; the bridge: `state-not-allowed` |
| `ui.calls: [service]` (ui plugins) | the client's `ctx.call` | `undeclared-service`; the bridge: `call-not-allowed` |

A simulation plugin that declares `state` or `services` is `invalid-manifest`; one that calls `ctx.state` or `ctx.services` gets `permission-denied`. `tests/unit/app-channels.test.ts` checks every manifest under `plugins/`.

## Host and UI

- **`PluginHost`**: `getState(topicId)`, `callService(serviceId, request, caller?)`, `provideService(owner, service, handler)` (a composition root provides a service itself, e.g. `recording.continue`, which only the root can do; ADR 0069), `observeCalls(owner, observer)` (every finished call, read-only), `observeState(owner, observer)` (every write as it happens, read-only: tests and roots), `watchState(owner, topicId, listener)` (coalesced deliveries: the bridge).
- **`UiBridge`** (`@ridrs/ui-sdk`): `watchState(topicId, listener)` sends `StateUpdate` messages (`{ snapshot, values, removed }`: the first one the snapshot, then the changes) and `call(serviceId, request)` resolves with the answer or rejects with the `RidrsError` (code and message). Both are shaped as messages, so a remote bridge can carry them later. The in-process bridge checks the registry's `state` and `calls` unions and ends its watches on `dispose()`.
- **`UiContext`**: `ctx.state.watch(topic, listener)` rebuilds the `StateView` from the bridge's messages (values checked against the topic; invalid ones dropped with a warning) and `ctx.call(service, request)`; both limited to the plugin's own `ui.state` / `ui.calls` and released with the component.

## Recording, replay and continuation

The recorder observes the bus ([recording-and-replay.md](recording-and-replay.md), "What the journal holds"; since ADR 0069 no app event is left on it); app state and services are not on it, so they never enter a journal, a replay or a continued ride. Proven by `tests/features/core/app-state.feature` ("The recording of a ride during which state was written holds none of it") and `tests/features/core/services.feature` ("A call made during a ride is not made again when the ride continues").

## Topics and services today

| Owner | Topics (key) | Services (keyed by) | Clients |
|---|---|---|---|
| `ui-settings` | `hud.settings` (key `hud`, [ADR 0183](../decisions/0183-configurable-ride-hud.md)) | `hud.set-settings` | `ui-hud-gauges`, `ui-widget-workout`, `ui-settings` |
| `ui-settings` | `app.language` (`app`, ADR 0072), `data.source` (the data type, ADR 0075), `data.upload-targets` (`targets`, ADR 0116), `data.library-sources` (`sources`, ADR 0150); watches `athlete.profile`, `training.calendar`, `training.account`, `training.library` | `app.set-language`, `data.select` (`data.source`), `data.toggle-upload`, `data.toggle-library` | every UI plugin, `ui-area-me`, `ui-debriefing`, `planner-intervals-icu` (watches `data.library-sources`) |
| `profile-local` | `athlete.profile` (`ridrs`, ADR 0075) | `athlete.profile.update` (`athlete.profile`) | `ui-settings`, `ui-area-me` |
| `ui-landscape-demo` | `route.offer` (`ui-landscape-demo/demo-course`) | — | `ui-area-ride` |
| `video-source-scenic` | `route.offer` (`video-source-scenic/<Scenic's id>`, ADR 0103) | `route.download-options`, `route.fetch`, `route.cancel`, `route.remove` (`route.offer`; passed on to the downloader of the route's kind, ADR 0105) | `ui-area-ride`, `ui-briefing`, `ui-world-video` |
| `route-junctions` | `route.junctions` (the offer's key, ADR 0169): where a video route on the device meets others, and where it can be turned round onto another (ADR 0170); kept in `videos/route-junctions.json`; watches `route.offer` | — | `ui-world-video`, `ui-briefing` |
| `plugins-manager` | `plugins.list` (one key per plugin, ADR 0106) | `plugins.set-enabled`, `plugins.remove` (`plugins.list`), `plugins.preview`, `plugins.install` | `ui-settings`, `file-drop` |
| `planner-intervals-icu` | `training.account`, `training.calendar`, `training.history`, `training.library`, `athlete.profile` (`intervals.icu`), `training.upload` (service and session id); watches `recording.ride`, `data.library-sources` (leaves the library out while excluded, ADR 0150) | `training.connect`, `training.disconnect`, `training.refresh`, `training.library.load`, `training.upload` (`training.account`) | `ui-training-plan`, `ui-debriefing` |
| `recording-session` | `recording.ride`, `recording.recoverable` (session) | `recording.result` ([ADR 0270](../decisions/0270-ride-save-and-account-lifetimes.md)), `recording.finish` (`recording.recoverable`), `recording.delete`, `recording.rename` (`recording.ride`), `ride.screenshots`, `ride.screenshot.read`, `ride.screenshot.delete`, `ride.data-screenshot` ([ADR 0156](../decisions/0156-compact-ride-debriefing-dialog.md)) | `ui-debriefing`, `ui-ride-recovery`, `export-fit`, `history-ridrs`, `planner-intervals-icu` |
| native composition root | — | `recording.continue` (`provideService`) | `ui-ride-recovery` |
| `export-fit` | `export.fit` (session); watches `recording.ride` (also renames the FIT export when `recording.rename` renames the recording) | `export.fit.ensure` ([ADR 0269](../decisions/0269-fit-export-before-upload.md)) | `ui-debriefing` |
| `ride-summary` | `ride.summary` (session, ADR 0147, ADR 0156): the ride so far and its peak `5s / 1m / 5m / 20m` power, `Pw:Hr` decoupling and target compliance, from its events; only the latest session | — | `ui-debriefing` |
| `ftp-detection` | `ride.ftp-test` (session, ADR 0172, ADR 0173): for a workout marked as an FTP ramp test (from the start or loaded mid-ride; kept across a later cool-down workout), the ramp's step and target, its live estimate and result (Kuipers MAP × 0.75), the best sustained power over the window across the ride and its FTP, and a new FTP above the ride's; `ftp.detection` (`settings`): ridrs' window, 20 or 30 min, and the one that applies with the chosen profile | `ftp.detection-set` | `ui-widget-ftp-estimate`, `ui-debriefing`, `ui-area-me` |
| device plugins (`@ridrs/ble-peripheral`) | `device.status` (`<plugin id>/<kind>/<n>`) | `device.connect`, `device.forget`, `device.discover` (`device.status`) | `ui-devices` |
| `transport-ble-bridge` | `bridge.state`, `bridge.companions`, `bridge.pairing` (plugin id) | `bridge.pair`, `bridge.connect`, `bridge.disconnect`, `bridge.forget` | `ui-devices`, `ui-bridge-pairing` |
| `ui-next-ride` | `ride.next` (`next`, ADR 0096, ADR 0123); kept as the user document `next-ride`, cleared by a finished ride that rode it, its workout filled and let go by the plan; watches `data.source`, `training.calendar`, `training.history`, `trash.item` | `ride.next-set` (`ride.next`) | `ui-next-ride`, `ui-workout-details` |
| `ui-recycle-bin` | `trash.item` (`calendar-entry:<provider>:<id>`, `done-ride:<provider>:<id>`, ADR 0096); kept as the user document `recycle-bin` | `trash.put`, `trash.restore`, `trash.purge` (calls `training.calendar.remove`, `training.history.remove`) | `ui-area-training`, `ui-next-ride`, `ui-briefing` (hide what it holds) |

## Data sources (ADR 0075)

A data type that several providers can offer is defined with `defineDataType(id, dataSchema, writes)` (`@ridrs/contracts`, `data-sources.ts`): the topic `<id>`, **keyed by the provider id** (`ridrs`, `intervals.icu`), with the value `{ provider, label, status: 'ready' | 'offline' | 'unavailable' | 'loading', writable, fetchedAt?, data? }`, and one service `<id>.<name>` per write, keyed by that topic, so the host routes a write to the provider that owns the key (`{ ok: true }`, or `{ ok: false, reason: 'read-only' | 'unreachable' }`: a write is refused, never queued). A provider offers a type by owning its key (`state.owns`) and providing the services; the keys of the topic are the choice on the settings page. So far one data type exists, `athlete.profile` (`athlete.ts`; write `athlete.profile.update`, a partial change without the name). The rider's choice is the app state `data.source`, keyed by the data type, with the service `data.select`; its owner is the host side of `ui-settings`, which keeps it in the user document `data-sources`. A choice whose provider is gone is not shown (`ridrs` is in use) and not forgotten. A provider behind an external API sets `remote: true` in its value: the pages then collect changes in a draft and save them once, and the provider reads with a validity per resource and sends through one gateway (ADR 0078).

The chosen profile enters a ride as an input, like the garage's bicycle: the owner of `data.source` accepts `athlete.profile-changed { provider, ftp?, weight? }` once all plugins have started (`core.host.started`) and after every change of the chosen profile, and again when a ride finishes; `activity-session` freezes it for a new session as `activity.athlete`, and `physics-rider` takes the frozen weight (origin `profile`) ([recording-and-replay.md](recording-and-replay.md)).

**Workout templates (ADR 0174).** The `ridrs` library (`library-ridrs`) holds each built-in workout once: `training.library` carries the workout at its usual length in `workout` and its [template](../formats/ridrs-workout-template-v2.md) in `template`. A length chosen for it is app state beside the pick: `durationSeconds` on the briefing's library pick (`ride.briefing`), on the dragged workout of the next ride and on the editor's copy. The UI resolves the template at that length with `@ridrs/workout` (`workoutAtLength`) and hands the ride an ordinary workout v1, with `library.durationSeconds` on `activity.start-requested`; a replay needs neither the library nor the template.

## What lives where

| Thing | Channel |
|---|---|
| Rider input that changes the ride, device data and connections, terrain, derived events | simulation bus |
| Settings documents (ADR 0054/0059) | `ctx.settings` |
| App values by key | app state |
| App requests | services |
| Values both use (the garage's bicycle, the athlete profile) | settings or app state, handed to the ride as an input |

## A package download across page lifetimes

The native worker owns the transfer and its media path. On a reload the package downloader matches live transfers against the catalog and takes over progress and cancellation. The source publishes the route's availability again. `route-download-jobs` derives the same `job.entry` key from that offer. No background job is written into the simulation or replay. [ADR 0260](../decisions/0260-native-downloads-after-reload.md) describes the lifetime and the [Mac check](../testing/manual-checks/package-download-reload.md) covers the webview.

## Settings at a ride boundary

[Source selection](../../plugins/ui-settings/source-selection.ts) tracks the available providers. The [profile handover](../../plugins/ui-settings/ride-profile.ts) compares only provider, FTP and weight. Finishing a ride restores the current profile even after continuing a ride with recorded values.

[Trainer settings](../../plugins/ui-settings/trainer-choices.ts) hand the choices to the host on startup and to the simulation whenever a ride enters the running state. When ridrs shifts, settings keep the saved freewheel choice and send an inactive value to the ride. Choosing trainer-side shifting restores that choice. The freewheel takes effect once the trainer actually shifts. Changing the shifting mode sends another freewheel input only if the effective choice changes. See [ADR 0262](../decisions/0262-connection-scoped-device-inputs.md).

## Saving rides across account changes

[ADR 0270](../decisions/0270-ride-save-and-account-lifetimes.md) describes the boundaries. The [Intervals.icu entry point](../../plugins/planner-intervals-icu/index.ts) wires services to the current account. The [sign-in](../../plugins/planner-intervals-icu/account.ts), [mailbox](../../plugins/planner-intervals-icu/mailbox.ts), [read queue](../../plugins/planner-intervals-icu/work-queue.ts), [resource reads](../../plugins/planner-intervals-icu/load.ts), [calendar changes](../../plugins/planner-intervals-icu/calendar.ts), [cache](../../plugins/planner-intervals-icu/cache.ts) and [uploads](../../plugins/planner-intervals-icu/upload.ts) share that lifetime. Strava uses the same account boundary. [Delayed reply scenarios](../../tests/features/training/late-provider-replies.feature) hold an old response across disconnect and sign-in.
