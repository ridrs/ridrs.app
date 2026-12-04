<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Every Ride Replays Identically

## What Riders Get

- **Every ride is recorded** from **Start ride** to **Finish ride**: every event, every diagnostic and the raw bytes of every device, with a minute of pre-roll. Riders do not have to switch anything on.
- **A crash or a power cut does not cost the ride.** The ride can be continued where it stopped, with its session, its distance and its recording.
- **Bugs can be reproduced exactly.** A recording replays through today's code and shows where today's results differ from the ride's.

## Why It Is Hard

A ride is full of things that never happen the same way twice:
- A trainer sends power about four times a second, a heart-rate strap about once, each on its own Bluetooth schedule.
- Timers fire a few milliseconds late, more on a busy laptop.
- Asynchronous work (a file write, a reconnect) finishes whenever it finishes.
- The physics steps at 100 Hz.

In most apps the outcome depends on which of these comes first. A physics step that runs 3 ms late can see a power value that arrived in those 3 ms, and the ride turns out a little different. Replaying the recorded data on fake timers only reproduces the *planned* times, not this race. ridrs' first recordings had exactly this problem ([ADR 0039](../decisions/0039-deterministic-time-and-scheduling.md), context).

## How ridrs Solves It

**One logical time, one queue.** The simulation never reads the wall clock. Its only clock is `ctx.clock`, and all its work runs in **turns** from one queue ([time and scheduling](../architecture/time-and-scheduling.md)):

```text
          tasks (planned)                     external inputs (accepted)
  physics step at t, freshness deadline …     BLE notification, rider input, async result
                     │                                      │ ctx.inputs.accept
                     ▼                                      ▼
            ┌────────────────────────────────────────────────────────┐
            │  turn queue, ordered by (logical time, tasks first, seq) │
            └────────────────────────────────────────────────────────┘
                                   │ one turn at a time, one logical time per turn
                                   ▼
                  event bus (run to completion) ─► recording tap
```

- **A turn has one time.** A turn is a scheduled task or an accepted external input. It runs synchronously with everything it publishes, and its time does not move while it computes.
- **Tasks observe their planned time,** however late they run. A step planned for `t` sees `t`, even if its timer fired at `t + 4 ms`.
- **Tasks come before inputs of the same time.** When an input arrives at `t`, every task due by `t` runs first, even if its wake-up has not happened yet. So a step at `t` knows exactly the inputs accepted before `t`. Inputs keep the order and the time at which they were accepted; nothing is reordered.
- **Everything from outside enters as an input.** Bluetooth notifications, connection results, rider input and the results of asynchronous work all go through the input queue. Anything else that tries to change the simulation outside a turn fails with `outside-turn`.
- **Ids come from the run, not from chance.** Each host run draws one `runId`. Every id derives from it, the source, the logical time and a counter, so the ids come out the same on replay.

**The rules are enforced, not just written down:**
- In simulation code, Biome forbids `Date`, `performance`, `setTimeout`, `setInterval`, `setImmediate`, `queueMicrotask` and `requestAnimationFrame`.
- At run time, the core rejects any change to the simulation outside a turn (`outside-turn`).

**Recording is one tap.** No plugin writes its own log. The `recording-session` plugin observes the bus through a host permission and writes a journal ([recording and replay](../architecture/recording-and-replay.md)):
- It writes JSON Lines, appended every second and flushed to the disk every 5 s and after every state change.
- At the finish the journal is gzipped, read back and checked.

**Replay runs the same host on a different clock.**
1. The replay composes the recorded plugin set from today's code, minus the plugins that only do I/O (transport, storage, recording, export, UI).
2. It injects every recorded input at its recorded time, with its recorded id.
3. It drives the `ReplayClock` to the end.
4. It compares every derived event, stream by stream: timestamp, payload and id.

**Continuing a ride uses the same machinery.** After a crash, a new host starts on a *held* clock. It re-executes the committed part of the journal like a replay, then lets go of the clock and continues live, appending to the same recording ([ADR 0057](../decisions/0057-continuing-an-interrupted-ride.md)).

**Only the simulation is recorded.** Downloads, uploads, sign-ins and catalogues are app state and services beside the bus. They are never recorded, so continuing a ride never downloads or uploads anything twice ([ADR 0068](../decisions/0068-app-state-and-services-beside-the-bus.md), [ADR 0069](../decisions/0069-recording-devices-and-bridge-beside-the-bus.md)).

## Measured

- **Identical under stress.** `tests/unit/live-replay-determinism.test.ts` stresses a live ride, then replays it identically, ids included, with three random seeds. The stress:
  - wake-ups 0–6 ms late;
  - turns that take time to compute;
  - Bluetooth notifications delivered asynchronously at jittered times;
  - late and out-of-order heart-rate measurements.

  Two replays are deep-equal. A deliberate mutation, letting tasks see their wake time instead of their planned time, makes the test fail.
- **On real timers.** The real app's composition, with real timers, records a ride that the CLI replays as identical (`tests/features/apps/ride-save-and-replay.feature`).
- **Trainer control too.** A ride with a climb, gear shifts and ERG replays identically, including every command written to the trainer (`tests/features/recording/trainer-control-replay.feature`).
- **Little lost on a power cut.** It loses at most about the last 6 s of the journal, and every line on the disk is complete or the torn last one (`tests/features/recording/durable-journal.feature`).
- **No step skipped.** A late wake-up never drops a step: overdue tasks catch up at their planned times, in chunks of 1000 turns.

## Try It

Inspect, replay and export a recording headless ([getting started](../guide/getting-started.md#recordings)):

```bash
pnpm --filter @ridrs/headless start recording inspect <file.ridrs>
```

```bash
pnpm --filter @ridrs/headless start recording replay <file.ridrs> --json
```

The replay reports configuration and version differences, the compared streams, and `identical` or the first difference (exit code 0, 1 or 2). With real hardware: [manual check](../testing/manual-checks/recording-and-replay.md).

## Further

- Architecture: [time and scheduling](../architecture/time-and-scheduling.md), [recording and replay](../architecture/recording-and-replay.md), [FIT export](../architecture/fit-export.md).
- Format: [ridrs recording v1](../formats/ridrs-recording-v1.md).
- Decisions:
  - [ADR 0029](../decisions/0029-recording-format-ridrs-v1.md): the recording format;
  - [ADR 0039](../decisions/0039-deterministic-time-and-scheduling.md): deterministic time;
  - [ADR 0055](../decisions/0055-the-recording-is-the-session-journal.md): the recording is the journal;
  - [ADR 0057](../decisions/0057-continuing-an-interrupted-ride.md): continuing a ride.
- Code: `packages/core/src/clock.ts`, `packages/recording/`, `packages/replay/`, `plugins/recording-session/`.
