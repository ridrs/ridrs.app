<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Built-in workouts

The workouts that ship with ridrs, the library of the provider `ridrs` (plugin `library-ridrs`, [ADR 0086](../../../../docs/decisions/0086-built-in-workout-catalogue.md)). Each one is a **template** ([ADR 0174](../../../../docs/decisions/0174-workout-templates-with-a-chosen-duration.md)): the rider chooses its length within its recommended range, and at its usual length it is the workout it always was.

```
resources/workouts/
  <id>.template.json     ridrs workout template v2, shipped, read only
```

- Format: [ridrs workout template v2](../../../../docs/formats/ridrs-workout-template-v2.md). `catalogue.ts` compiles every template and resolves it at its usual length; the library lists that workout, with the template beside it.
- The ridrs Workouts website shows the same files (all but the FTP ramp test, which has one length).
- "Edit" in the app makes a copy at the chosen length; the built-in files are never changed on a device.
- `packages/workout/test-vectors/templates-nominal.json` holds every workout at its usual length. A change to a template that changes the workout shows there; write it again only on purpose.

## Licence rules

- Every workout is **CC-BY-SA-4.0**, with `author` and `license` in its file.
- **No workouts of Zwift, TrainerRoad, Wahoo SYSTM or any other third party, converted or not** ([LICENSING.md](../../../../LICENSING.md), section 6a). Only workouts the maintainer made, or whose author allows CC-BY-SA-4.0, go in; a review refuses anything else.
- Content whose licence is unclear is not shipped.

## Adding a workout

1. Write `<id>.template.json` in the format: blocks, cues and metadata (`sport`, `author`, `license`, `category`, `focus`). Without `duration.range` it has one length.
2. Add the JSON import to `catalogue.ts` of the plugin, and the workout at its usual length to the test vector.
3. To offer it at other lengths, add it to `web/workouts/site/lib/template.js` and run the study (`node docs/ideas/dynamic-workouts/study.mjs`): it checks the template over its lengths and writes `duration` and `strategy` into the file.

The unit tests fail when a template is missing in `catalogue.ts`, does not compile, gives another workout than the test vector at its usual length, cannot last a length it offers, or lacks author or licence.
