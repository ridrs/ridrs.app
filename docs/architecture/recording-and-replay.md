<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Recording and Replay

How it grew: [phase 9](../history.md#phase-9-recording-replay-and-fit-export). What it gives riders: [every ride replays identically](../features/deterministic-replay.md).

The event bus is the ride's complete, ordered history, and the raw device bytes are its root. Recording is one host-level tap, not code in every plugin. A replay feeds the **same bytes** through the **current** device, metric, temporal and physics code and compares every derived event with the recording.

```text
 BLE bytes ─► @ridrs/ble-peripheral link ─► device.raw-notification ─┐
               device plugins ─► measurement.* ─► metric.* ─► physics.* ┤ event bus ─► ctx.host.observe
 UI input ─► ui-bridge ─► activity.start-/finish-requested ────────────┘          (permission observe-host)
                                                                                   │
           recording-session ─ storage.app-files ─► recordings/<ride>.ridrs.jsonl ─► .ridrs ─► recording.ride (app state)
           export-fit ─ reads .ridrs ─ @ridrs/fit ─► recordings/<ride>.fit ─► export.fit (app state)
 CLI:      ridrs-headless recording inspect | replay | export-fit <file>
```

## Packages and plugins

| Part | License | Role |
|---|---|---|
| `@ridrs/contracts` | Apache-2.0 | manifest `permissions`, `ctx.host`, events `device.raw-notification`, app state `recording.ride`, `recording.recoverable`, `export.fit` and services `recording.result` ([ADR 0270](../decisions/0270-ride-save-and-account-lifetimes.md)), `export.fit.ensure` ([ADR 0269](../decisions/0269-fit-export-before-upload.md)), `recording.continue`, `.finish`, `.delete` (ADR 0069), capabilities `storage.app-files`, `config.snapshot`, record schemas, hex codec |
| `@ridrs/recording` | AGPL-3.0-or-later (until the legal review) | file names, `RecordingWriter`, reader, recovery, snapshot builder, gzip (Web streams); imports contracts only |
| `@ridrs/fit` | AGPL-3.0-or-later (until the legal review) | `buildActivity`, `encodeActivity` ([fit-export.md](fit-export.md)) |
| `@ridrs/replay` | AGPL-3.0-or-later | headless replay and comparison on the host's `ReplayClock`; core, recording, microdiff |
| `recording-session` | AGPL-3.0-or-later | records every ride; requires `storage.app-files`, `config.snapshot`; permission `observe-host` |
| `export-fit` | AGPL-3.0-or-later | FIT export of every saved ride (reconciles `recording.ride`) |
| `storage-files-node` / `storage-files-tauri` | AGPL-3.0-or-later | `storage.app-files` in Node (env-paths, `RIDRS_DATA_DIR`) and in the Tauri app container |

## Recording lifecycle

1. From [`beforeStart`](core.md#restarting-in-the-same-host), `recording-session` observes every event and diagnostic and keeps a rolling 60 s pre-roll (plus the latest connection state per device, the latest bicycle, ADR 0060, and the latest athlete, ADR 0075).
2. On `activity.state-changed` `running` it creates `<name>.ridrs.jsonl` with header, snapshot and pre-roll, then records live. Lines are queued in order and appended every 1000 ms; the bus is never blocked. The open file is the ride's journal ([ADR 0055](../decisions/0055-the-recording-is-the-session-journal.md)): it is flushed to the disk (`AppFiles.sync`) every 5 s and right after every `activity.state-changed`, in the write chain, so a power loss loses at most the last ~6 s and every line on the disk is complete or torn last. `durable-journal.feature` covers it.
3. On `finished` it records the rest of that cascade, flushes, writes the footer, gzips to `.ridrs`, reads it back and checks header, footer and line count, removes the `.jsonl` and sets the ride `saved` in the app state `recording.ride` (`distance` from the last `physics.state`).
4. A storage error reports `recording-failed` once and sets the ride `failed`; recording stops for that ride, the ride goes on.
5. At host start, the newest orphaned `.ridrs.jsonl` whose ride can go on (a running ride in its committed part, a run id, every recorded simulation plugin present in its recorded version) is offered in the app state `recording.recoverable` ([ADR 0057](../decisions/0057-continuing-an-interrupted-ride.md)); every other one is recovered (`recording-recovered`, `notContinued` names why) and set `saved` in `recording.ride`, so `export-fit` exports it too. The service `recording.finish` recovers the offered one the same way.
6. **Continuing** (the service `recording.continue`, which the native composition root provides itself with `PluginHost.provideService`, ADR 0069; headless on its own): `continueRecording` (`@ridrs/replay`) composes a host with `continueFrom` on a held clock with the recorded run id, starts every plugin, injects the committed inputs (`committedJournal`: complete lines without the last event time), advances to the last committed time, injects `activity.interrupted` there and goes live. The ride is paused with its session; `recording-session` sees `describe().continuing`, ignores the rebuilt past, cuts the file to its committed part at the interruption and appends on with `RecordingWriter.continuing`. `continue-a-ride.feature` and `continue-a-ride-in-native-app.feature` cover it, the replay of a continued ride included.

Without a ride nothing is written. Recording is always on (no settings, no retention policy yet). The ride start tile on the main screen shows "Ride saved" with distance (km), duration (`m:ss`) and the file names (`ride-saved*` test ids), or "Ride could not be saved".

**Since ADR 0068 and ADR 0069** the recorder still writes every event, but no app state and no app command is an event any more: continuing a ride re-executes rider input and device data only. `continue-without-app-commands.feature` proves it for downloads, uploads, a forgotten device, a pairing and a FIT export.

## What the journal holds (ADR 0068)

The journal holds the simulation; app state and services never enter it ([ADR 0068](../decisions/0068-app-state-and-services-beside-the-bus.md), [app-state-and-services.md](app-state-and-services.md)). The recorder observes the bus and nothing else, so a value of `ctx.state` or a call of `ctx.services` is neither recorded, replayed nor done again when a ride continues. The route offers and their downloads (`route.offer`, `route.fetch`, `route.remove`) and the training plan and its uploads (`training.*`) left the bus that way; `continue-without-app-commands.feature` proves that a continued ride downloads and uploads nothing again and that the journal holds no app state.

Since [ADR 0069](../decisions/0069-recording-devices-and-bridge-beside-the-bus.md) no app event is left on the bus: recording, devices and the BLE bridge moved too (`recording.ride`, `device.status`, `bridge.*` and their services). Device plugins run in a replay, so `replay(…, { states, services })` gets the same definitions as the live host; they own their keys there as live, and nothing of it is compared. Older recordings still hold the removed events: a replay injects them as opaque inputs nobody handles, and lists derived ones such as `device.status-changed` as not compared. `packages/contracts/src/app-events.test.ts` fails when a new `*-requested` or `*-changed` event appears that is not simulation.

## Replay

`replay(recording, { sources, capabilities, events, replace? })` runs the recording through the **same host and turn queue** as live, on a `ReplayClock` ([time-and-scheduling.md](time-and-scheduling.md)):

1. Composes a host from the current plugin sources with the **recorded plugin set** (plugins `started` in the snapshot), minus plugins whose manifest type is `transport`, `storage`, `recording`, `export` or `ui`, plus the in-memory plugin `replay-ble-central`: a `ble.central` that finds nothing. `replace` swaps a recorded plugin for another (e.g. a probe). The host gets the recorded `runId`, so ids reproduce.
2. Starts it at the first recorded record's time.
3. Injects every recorded **input** (`input: true`: BLE notifications and connection states, rider input, results of asynchronous work) with its recorded time, id, source and payload, in recorded order; unknown types are injected opaquely. Inputs from the replay host's own plugins (their I/O) are dropped. Recordings from before the input queue carry no flag: there, anything from outside the recorded plugins (and not `core.*`) counts as an input.
4. Advances the replay clock to `endedAt`, observing through the same tap as the recorder. Tasks and inputs run in the same order as live.

**Comparison:** events with `startedAt ≤ timestamp ≤ endedAt`, per `(type, source)` stream in order, exact equality of timestamp, payload and, when the recording carries its `runId`, envelope id. Not compared: inputs, `device.connection-changed`, `core.*`, `seq` (the replay host runs fewer plugins), streams of excluded plugins, and event types that occur nowhere in the recording: a recording made before a type existed (e.g. `world.terrain-preview`, [ADR 0043](../decisions/0043-terrain-preview-by-event.md)) cannot say what it should have been. Those are listed in `notCompared` (`reason: 'not-in-recording'`, replayed count; the CLI prints `uncompared`). A type the recording contains is compared from every source. The result has `identical` (every compared stream equal), per-stream counts, `notCompared` and the first difference by timestamp (type, source, index, path: `timestamp`, `id` or a JSON path into the payload, both values).

**Configuration:** the replay reports plugin version changes, missing and added plugins and differing, missing or added `config.snapshot` sections (as JSON paths). Sections of excluded plugins are not compared. Nothing is applied from the sections.

**The bicycle (ADR 0060):** the garage hands the bicycle to the ride as the input `equipment.bicycle-changed`; `activity-session` freezes it for a new session as `activity.equipment`, which `physics-bicycle` (mass) and `control-virtual-gears` (the drivetrain: its teeth, its shifting system and its multi-shift, [ADR 0128](../decisions/0128-choosing-the-drivetrain.md)) use for the whole session. A bicycle handed over before drivetrains named their shifting system carries the Di2 shift map without `system`; the contract reads it as it is, so those recordings replay identically (`tests/fixtures/recordings/before-shifting-systems.ridrs`). Held shift buttons shift on tasks of the logical clock, so their repeats replay at the same times. The pre-roll keeps the latest bicycle input, like the latest connection state per device, so a recording always holds the bicycle its ride froze. A replay leaves the garage out (type `ui`) and injects the recorded input: the ride replays with the recorded bicycle whatever the garage holds now, and `activity.equipment` is compared. A recording without the input replays with the defaults (10 kg, the 24 virtual gears of ADR 0055). Continuing re-enters the recorded bicycle before the start request, so the continued ride keeps it; the garage hands over its current one again when that ride finishes. The `config.snapshot` sections of `physics-bicycle` and `control-virtual-gears` show the frozen values. `equipment/bicycle.feature` covers it.

**The athlete (ADR 0075):** the owner of the data source choice (the host side of `ui-settings`) hands the chosen athlete profile to the ride as the input `athlete.profile-changed` (`provider`, `ftp?`, `weight?`, never the name); `activity-session` freezes it for a new session as `activity.athlete`, right before `running` and beside `activity.equipment`, and `physics-rider` uses its weight with the origin `profile`, else 75 kg. It works exactly like the bicycle: the pre-roll keeps the latest input, a replay leaves the settings plugin out (type `ui`) and injects the recorded one (`activity.athlete` is compared), a recording without it replays with 75 kg, and continuing re-enters the recorded athlete before the start request while the settings plugin hands over the current profile again when that ride finishes. The `config.snapshot` section of `physics-rider` shows the frozen mass. The recorder takes the snapshot once the bus has delivered what the start published (a microtask after `running`), so that the frozen bicycle and athlete are in it. `athlete/athlete-profile-in-the-ride.feature` covers it.

**Terrain (Phase 10):** the terrain enters as the input `world.terrain-preview` (accepted by `world-driver-ui`), so a recording keeps it like every other input and the replay injects it at its recorded time; the driver and the UI landscape are not replayed (types `transport` and `ui`), and the raw `ui.terrain-observed` inputs are injected opaquely, with nobody listening. Every window of a ride arrives during the ride (the landscape publishes its first one when it is mounted for the ride), so the pre-roll needs no rule for it. A window without `surface` replays on asphalt. Because the terrain is an input, a changed landscape model is not detected by a replay, like a changed trainer firmware. `recording/terrain-as-input.feature` covers it.

**Older recordings:** ridrs is in early alpha and keeps no replay compatibility across format changes yet. Since `physics.state.road` has a `surface`, recordings made before it are invalid and the replay rejects them (`invalid-recording`; `replay-older-recording.feature` with `tests/fixtures/recordings/before-terrain-preview.ridrs`). The ADR 0043 rule stays: an event type the recording does not contain is listed in `notCompared`, not compared.

**Guarantees:** replaying twice gives deep-equal results. A live recording, on real timers too, replays to identical derived events when the pre-roll covers the temporal layer's memory (60 s), and when the app ran shorter than that, the recording contains everything since host start (the recorder observes from `initialize`), which also suffices. Otherwise (e.g. a recovery after a crash during the pre-roll) the comparison reports where results diverge. Proven by `tests/unit/live-replay-determinism.test.ts` (late wake-ups, computing time, asynchronous jittered input, late measurements) and the real-timer e2e.

## CLI

```text
ridrs-headless recording inspect <file>                    header, plugins, duration, distance, counts, diagnostics, status   0 | 2
ridrs-headless recording replay <file> [--json] [-p dir]   config differences, streams, "identical" or the first difference   0 | 1 | 2
ridrs-headless recording export-fit <file> [-o out.fit]    the written file and its record count                              0 | 2
```

The CLI's `export-fit` runs the same three calls as the plugin (`readRecording`, `buildActivity`, `encodeActivity`): byte-identical output.

## Trainer Commands

The events ADR 0029 anticipated are real: `device.raw-write` (published by the device plugin's link in the turn that decided the write) and `trainer.command` are derived and compared, like `trainer.control-changed` and `drivetrain.gear-changed`. The inputs that drive trainer control are recorded and injected: the connection (with the optional characteristics subscribed), `device.raw-read` (the Feature and the power range read on connecting), the trainer's answers (`device.raw-notification` on `2ad9`), `device.raw-write-failed`, `controller.buttons-changed` and `trainer.target-power` (from the ERG driver `control-erg`, which a replay leaves out like the world driver). The replay central still connects to nothing: writes need no device on replay, and reads come back as their recorded inputs ([ADR 0056](../decisions/0056-ftms-trainer-control.md)). `trainer-control-replay.feature` replays a ride with a climb, shifts and ERG identically.

## Courses in saved rides

The file listing still supplies local history at startup. A search requests `training.history.routes` when local history contains unindexed rides. The provider acknowledges immediately, then reads missing recordings sequentially and publishes `worlds` on each local `training.history` entry. An empty list means no course. Absence means unknown. The cache in `training/route-history-v1.json` maps sealed file names to distinct landscape and route pairs. Only files still in the live history contribute. The recording format and replay are unchanged. See [ADR 0204](../decisions/0204-search-by-training-time.md).

## Analysis of a completed ride

The calendar resolves a merged entry to a local session by its external id or the shared ride match. The client never supplies a storage path. The file map owned by `history-ridrs` resolves every request, including after a rename or removal. The three services in [ADR 0242](../decisions/0242-calendar-ride-analysis.md) run beside the simulation.

| Service | Result |
| --- | --- |
| `training.history.detail` | Summary, five aligned series including the power target, step boundaries and means, timed positions, first course and recorded workout |
| `training.history.peaks` | Rolling power bests for one session, cached in memory by sealed file name |
| `training.history.fit` | Base64 activity file for `files.save`, regenerated on a missing copy |

A selective JSON Lines reader extracts the needed events after decompression. The power comparison needs only lifecycle and power events. The live and historical computations use the same `RideTally` in `@ridrs/workout`. Its observation callback cuts intervals at the recorded transitions, including those between whole seconds. A gap in a channel stays null. Active seconds with no power break rolling windows. The UI reduces the SVG path to local minima and maxima, keeping the per-second readings for the cursor.

The detail reader takes validated `world.position` inputs only while running. Their timestamps use the active clock. A course change or teleport starts another segment so the map draws no connecting road. The client fits the recorded positions in north-up Web Mercator and uses the same projection for the SVG track and optional MapLibre background. The overlay and cursor work without a network or GPU.

The briefing accepts a `recorded` workout and an explicit `null` world. The fixed choice exists in memory. It keeps the original watt targets and drops the old calendar link. It goes through the normal ride start input after confirmation.
