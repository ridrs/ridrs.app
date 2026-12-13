<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0174: Workout Templates with a Chosen Duration

Status: proposed on 2026-12-12; decisions U1–U9 accepted by the maintainer on 2026-12-12 ("Yes, as recommended"). Builds on [ADR 0081](0081-canonical-workout-format.md), [ADR 0086](0086-built-in-workout-catalogue.md), [ADR 0119](0119-workout-downloads-on-the-website-with-esbuild.md) and [ADR 0173](0173-a-workout-that-is-a-test.md).

## Context

The ridrs Workouts website (`web/workouts`) turns the 16 built-in workouts into templates with a chosen total duration: a resolver that keeps each workout's character over a recommended range, found by the study in [docs/ideas/dynamic-workouts](../ideas/dynamic-workouts/README.md). The app did not use it: it shipped the same 16 workouts a second time, as canonical workout files converted from ZWO, and the two were only checked to give the same power series. Cues, repeat structure, step ids and intensities lived only in the app's files. The FTP ramp test (ADR 0173) added a third idea to the workout file, `test`: what ridrs does beyond the steps.

The maintainer asked for flexible durations in the app without duplicate items in the library, and for one format that holds both the templating and the test.

## Decision

1. **U1: Two layers.** A *template* (format `ridrs-workout-template`, version 2, [the format page](../formats/ridrs-workout-template-v2.md)) says what a workout is: blocks with their ranges and strategy, the recommended duration, its texts and metadata, and its `script`. A *workout* ([ridrs workout v1](../formats/ridrs-workout-v1.md), unchanged) is what is ridden. A template becomes a workout before the ride: `templateWorkout(template, seconds)` in `@ridrs/workout`, then `resolveWorkout` with the athlete as before. The ride, the recording, every importer and exporter and the rider's own workouts stay v1. Ranges were not put onto v1 steps: progressions, sets and counted cues cannot be written onto one concrete list of steps, and v1 is in every recording and codec.
2. **U2: The library holds the template only.** The built-in workouts are `plugins/library-ridrs/resources/workouts/<id>.template.json`, one entry per id as before; `LibraryWorkout.template` carries the file, `workout` its resolution at the usual length. The converted v1 files, their ZWO and text sources and the conversion of built-ins are gone; git keeps them. `packages/workout/test-vectors/templates-nominal.json` freezes the usual-length workouts, so a change to any built-in shows in review.
3. **U3: Exactly as before at the usual length.** At its nominal duration a template gives the v1 file it replaces: the same steps, ids, repeats, intensities, targets, cadences, cues and metadata. Only `source` (now `{ "kind": "builtin", "fileName": "<id>.template.json" }`) and the ZWO layout hints of `extensions.zwo` differ. The test vector was written from the old files, so the test proves it.
4. **U4: The FTP test is a template too.** Its 26 steps are a `ramp` block (`from`, `rise`, `every`, `count`); `script: [{ "kind": "ftp-ramp", "block": "<id>" }]` resolves to v1's `test` with `rampFrom` the block's first step. `startTestRamp` stays in `resolveWorkout` and is the one place that starts a ramp from the FTP. A template without `duration.range`, as the test, has one length.
5. **U5: The duration in the briefing.** Below the workout, the row *Duration* shows the length, a spinbutton whose arrows move the focus like every other control (AGENTS.md rule 12): Enter starts adjusting, shown in volt, and then ↑ and ↓ move the length by the template's step (5 minutes) within its recommended range, the usual length included; Enter, Back or leaving the row end it. − and + do the same by pointer. Arrows that adjusted the length at once would trap the focus in the vertical list of the details, where Down leads to the steps. The chart, the name, the numbers and the ride follow. The choice is remembered with the workout (`durationSeconds` in the briefing's pick and in `RideWorkout.library`); without one the usual length applies. The workout details use the same row (`DurationStepper` of `@ridrs/ui-preview`), and Ride, Ride next and Edit as a copy take its length. The ride menu's change of workout (ADR 0108) has the same control beside Confirm of its selection list (`adjust` of `SelectionView`) while a library template is selected: Confirm loads it at that length, with the length in `RideWorkout.library`, so a replay rides the same steps; a planned workout keeps the length it was planned at.
6. **U6: Planning keeps the duration.** `training.calendar.plan` takes `durationSeconds`; the planner resolves the template at it and plans those steps, and the entry's `library` names the duration, so the next ride rides it at that length. A card dragged onto a day plans the usual length. At another length the workout is planned from its details: *Plan* (the output `plan` of `ui.workout-details`, with the length shown) closes them, and the week asks for a day: each day that takes a workout offers *Plan on <day>*, the first has the focus, and Back or Cancel plan nothing. The calendar of ridrs keeps the length in its entry's link, intervals.icu in the plugin's link of the event (sync.ts): an entry follows a changed library workout at its length (`libraryEntryAtLength` of `@ridrs/workout`).
7. **U7: Edit copies what the rider sees.** Edit on a built-in workout copies the workout at the duration chosen in its details, as a fixed workout of the rider's own.
8. **U8: Template files are not imported** yet; the import refuses them with its usual message.
9. **U9: One resolver.** The template format and resolver are TypeScript in `@ridrs/workout` (`src/template/`), with no runtime imports, so Node runs them as they are. The website imports them: its tests from the source, its pages from an esbuild bundle written by the build, as its exporters (ADR 0119); it reads the templates from `library-ridrs`. Its simulator, classifier and evaluation stay on the website and in the study.

## Format additions over the website's version 1

- The workout's metadata (`description`, `sport`, `focus`, `tags`, `subcategory`), `duration` (`range`, `step`), `script`.
- Per block and step: `intensity` (v1's values; warm-up and cool-down blocks default to theirs) and `cues`. A cue has a place (`at`: `"45s"`, `"end-15s"`, `"50%"`, or `every`: `"20m"`), a `text`, variants `first`, `last`, `final` (the last repetition of the last set) and `nth`, `when` and `otherwise` for a cue about an optional block, and placeholders: `{rep} {reps} {set} {sets} {next} {min}` of where it stands, `{reps:<block>} {sets:<block>} {min:<block>} {setmin:<block>} {total:<block>}` of another block, `|word` and `|Word` for numbers in words. The name takes the same placeholders.
- Watts (`"100w"`) beside percent; the `ramp` block.
- Structure: a set whose repetitions are all the same (with their rests) becomes a v1 `repeat`, other repetitions are written out; step ids are given by position (`1`, `2`, `2.1`).

## Consequences

- One set of 17 workouts in the repository, ridden in the app and offered on the website at the same lengths: a ZWO downloaded there at 45 minutes is the app's 45-minute ride.
- A ride at another length is still an ordinary v1 workout in the ride and its recording; a replay resolves nothing.
- Cue texts are written once with placeholders; one that cannot follow the length (the recovery ride's "Easy hour") stays as it was.
- Adding a built-in workout means writing a template; the [library README](../../plugins/library-ridrs/resources/workouts/README.md) says how.
- The website lists the 16 templates with a range; the FTP test, of one length and in watts, is not among them.

## Open

- Editing and importing templates in the app (U7, U8); the website's link into the app with a duration.
