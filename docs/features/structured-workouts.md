<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Structured Workouts Without Loss

## What Riders Get

- **Workouts from anywhere.** ridrs imports ZWO, ERG, MRC, FIT, TCX and intervals.icu workouts, by drag and drop or from the intervals.icu plan, and exports them to the same formats.
- **Nothing is lost on the way.** A workout in watts stays in watts, a zone target stays a zone, a range stays a range and a ramp stays a ramp. Exporting to the format it came from gives back what the source held.
- **A built-in catalogue** of 17 workouts, from recovery to VO2max and openers and an FTP ramp test, licensed CC-BY-SA-4.0. Each is a template: in the briefing and in its details the rider chooses its **duration** in 5-minute steps within its recommended range (Enter on the row "Duration", then Up and Down), and the name, the chart, the numbers and the cues follow; *Plan* in the details puts it on a day at that length, and the ride menu's change of workout offers the same choice beside Confirm; at its usual length it is the workout it always was ([ADR 0174](../decisions/0174-workout-templates-with-a-chosen-duration.md)). The rider's own workouts live beside them, made in an editor with a live chart: the steps as a compact tree with blocks inside blocks, the selected step or block edited beside it, walked and rearranged by mouse or keyboard ([ADR 0151](../decisions/0151-workout-editor-tree-and-inspector.md)).
- **Workout messages.** Cues, instructions when the workout halts and the restart countdown share a fine frame in the current zone colour. During a ride pause the pause message takes their place. The straight bars beside each step still show its zone.
- **ERG that knows the workout.** The trainer holds each step's target. A ramp ramps, % FTP and zones become watts from the athlete profile of the moment the ride starts.
- **A workout that waits.** A rider who stops pedalling in ERG, to drink or because the interval was too hard, is not left facing a wall of resistance. The workout halts, the trainer lets go, and a countdown eases back into the step.
- **An FTP test that shows its result while you ride.** A workout marked as a ramp test is a workout and a script: the HUD shows the FTP the rider would have if they stopped now, and the moment the rider can no longer hold the step, the cool-down begins ([the FTP test](ftp-test.md)).
- **Tabata to music.** A tabata step can carry a song, and the workout follows the song's beat.

## Why It Is Hard

- **Every format means something else.** In one, two values are a ramp; in another, a range. Some know watts, some only % FTP, some heart-rate zones, some a lap button or "until the heart rate drops below". Converting on import loses information that no export can bring back.
- **Units depend on the rider.** % FTP and zones mean watts only with the rider's FTP and zones, which change over time. Resolve them too early and a workout planned in May rides with May's FTP in September.
- **The FIT format is licensed.** Garmin's FIT SDK may not be distributed with an open-source app ([FIT without Garmin's SDK](fit-files.md)).
- **ERG punishes a stop.** In ERG, torque is power over cadence. A rider who slows down at 350 W must push 80–170 Nm at 20–40 rpm to get going again; a tired rider cannot. The trainer reports cadence 2–3 s late after a stop, and as 0 rpm for 1–4 s after a restart, so a naive rule loops.
- **A replay must recompute every target,** and a continued ride must not replay stale ramp values.

## How ridrs Solves It

**One canonical format with three layers** ([ridrs workout v1](../formats/ridrs-workout-v1.md), [ADR 0081](../decisions/0081-canonical-workout-format.md)):
1. **A typed model:** durations (time, distance, energy, open, until), targets with a `start` range and an optional `end` range (a range is not a ramp), primary and secondary targets, repeats, cues.
2. **Extensions per format** for what the model has no field for. An export to the same format restores them.
3. **The original file,** kept and referenced by its SHA-256, as provenance and for importing again with a better parser.

- **No conversion on import.** Targets keep their unit. % FTP and zones are resolved only when a ride starts, with the athlete profile of that moment, and enter the ride as an input. An export converts only where the target format cannot express a unit, and always says so.
- **Pure codecs.** Every importer and exporter is a pure function in `@ridrs/workout`, headless and without I/O. ZWO and TCX use `fast-xml-parser`; ERG, MRC and the intervals.icu text have own parsers; FIT has an own decoder and encoder.
- **Stable step ids,** by path (`1`, `2.1`) unless the source has its own, so the editor, the player and the calendar sync refer to the same step.
- **One template per workout.** The built-in workouts are [workout templates](../formats/ridrs-workout-template-v2.md), the same files the ridrs Workouts website shows; the app resolves them into the canonical format before a ride, and a test vector holds every one at its usual length ([ADR 0086](../decisions/0086-built-in-workout-catalogue.md), [ADR 0174](../decisions/0174-workout-templates-with-a-chosen-duration.md)).

**The player derives the targets** ([ADR 0088](../decisions/0088-workout-player-derives-the-target-power.md)):
- `workout-player` computes the target power at every whole second of ridden time from the ride's workout and clock. The targets are derived events, not inputs, so a replay recomputes and compares them, and a continued ride computes them again from the same step.
- The rider's own actions ("Next step", ERG on and off) stay inputs.
- During a ride, S, the round button Next step or Z on the controller skips the step the rider is in ([ADR 0175](../decisions/0175-s-skips-the-workout-step.md)).

**The workout halts while the rider cannot hold its target** ([ADR 0113](../decisions/0113-the-workout-halts-while-the-rider-cannot-hold-its-target.md)):
- **When:** no power in two reports in a row, or a spiral: below 45 rpm for 3 s while the power is below 85 % of the target or the cadence keeps falling.
- **Then:** only the workout halts. The step's time stands, the ride goes on, and the trainer gets a zero-brake simulation, so spinning up is effortless even on a steep climb. Virtual shifts are ignored, so no hidden gear waits for the rider.
- **Back:** 2 s of pedalling start a 5 s countdown that ramps the target up from what the rider pedals, never above the step's target. It counts only from 55 rpm and aborts below 30 rpm. The bands do not overlap, and every decision waits longer than the 2–3 s chain from trainer to app to rider, so the load never chases the cadence.
- **A ceiling against a cycle:** a spiral within 60 s of a countdown lowers the step's target by 5 %, down to 80 %.

**Tabata with songs** ([ADR 0115](../decisions/0115-tabata-steps-with-songs.md)): a repeat can skip its last rest, and a tabata step can carry a song from the catalogue of [ridrs Workouts](../../web/workouts/README.md). The song leads: its player reports ahead when the next interval starts, that report enters the ride as an input, and the workout player moves the step to the beat. Exporters write the skipped rest as one round fewer, since no format holds it.

## Measured

- **Round trips:** every format comes back as the same workout after import, export and import, and a canonical file comes back as the same text (`tests/features/workout/workout-export.feature`).
- **Test vectors:** 58 workout files in `packages/workout/test-vectors/`, real ones where their licence allows it and hand-written ones from the public specifications, broken files included. Never files made only by ridrs' own encoder.
- **FIT cross-checks:** the official FIT SDK reads every FIT export, a ramp included, and ridrs reads a workout written by the SDK. Big-endian files, developer fields and broken CRCs are covered (`import-fit.feature`).
- **The halt,** simulated over 4 riders × 3 targets × 3 flywheels × 4 brakes × 2 latency chains: back on the target in 264 of 264 cases the rider can hold, against 114 of 264 without it. A countdown on time alone looped ten times a minute for a rider at 35 rpm. The trainer's behaviour after a stop was measured on a KICKR CORE (`tests/features/activity/workout-halt.feature`).

## Try It

Every codec runs without a GUI; the scenarios in `tests/features/workout/` import and export real files:

```bash
NODE_OPTIONS="--import tsx" npx cucumber-js tests/features/workout
```

In the native app: open a workout from the Workouts section of the Training area and ride it on a simulated or real trainer. Drop a ZWO, ERG, MRC, FIT or TCX file, an intervals.icu text or a ZIP of workouts onto the window to import it ([ADR 0093](../decisions/0093-files-dropped-onto-the-window.md)).

## Further

- Format: [ridrs workout v1](../formats/ridrs-workout-v1.md), with its [JSON Schema](../formats/ridrs-workout-v1.schema.json).
- The plan behind it: [structured workouts](../ideas/structured-workouts.md).
- Decisions:
  - [ADR 0081](../decisions/0081-canonical-workout-format.md): the canonical format;
  - [ADR 0082](../decisions/0082-zones-in-the-athlete-profile.md): zones in the athlete profile;
  - [ADR 0084](../decisions/0084-own-fit-decoder.md): the FIT decoder;
  - [ADR 0086](../decisions/0086-built-in-workout-catalogue.md): the built-in catalogue;
  - [ADR 0174](../decisions/0174-workout-templates-with-a-chosen-duration.md): the built-in workouts as templates with a chosen duration;
  - [ADR 0087](../decisions/0087-calendar-sync-with-content-intervals-icu.md): planned workouts on intervals.icu;
  - [ADR 0088](../decisions/0088-workout-player-derives-the-target-power.md): the player;
  - [ADR 0113](../decisions/0113-the-workout-halts-while-the-rider-cannot-hold-its-target.md): the halt;
  - [ADR 0115](../decisions/0115-tabata-steps-with-songs.md): tabata with songs.
- Code: `packages/workout/`, `plugins/workout-player/`, `plugins/library-ridrs/`, `plugins/ui-workout-*`, `plugins/music-tabata-songs/`.
