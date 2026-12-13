<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ridrs workout template v2

A ridrs workout template is one structured workout at **any length within a range**: blocks that stretch and shrink, repetitions and sets whose count may change, optional parts, the texts the rider reads, and a script for what ridrs does beyond the steps. Before a ride it resolves, at the length the rider chose, into an ordinary [ridrs workout v1](ridrs-workout-v1.md); the ride, the recording and every export only ever see v1.

- Media type: `application/vnd.ridrs.workout-template+json`; file name `<id>.template.json`
- Code: `packages/workout/src/template/` (`compileTemplate`, `resolveTemplate`, `durationChoices`, `templateWorkout`); the ridrs Workouts website runs the same code
- Decision record: [ADR 0174](../decisions/0174-workout-templates-with-a-chosen-duration.md); the study behind the ranges: [dynamic workouts](../ideas/dynamic-workouts/README.md)
- The built-in workouts are templates: [`plugins/library-ridrs/resources/workouts/`](../../plugins/library-ridrs/resources/workouts/README.md)

## Example

```json
{
  "format": "ridrs-workout-template",
  "version": 2,
  "id": "sweet-spot-3x12",
  "name": "Sweet Spot {reps:ss}×{min:ss}",
  "sport": "virtual-ride",
  "author": "ridrs",
  "license": "CC-BY-SA-4.0",
  "focus": "sweet-spot",
  "recovery": 2,
  "duration": { "range": "45m..2h5m", "step": "5m" },
  "strategy": { "core": 0.5, "intensity": 0.5, "prefer": "balanced", "rests": "fixed", "optional": "normal" },
  "blocks": [
    { "type": "warmup", "time": "10m", "power": "50%..75%", "range": "7m..20m",
      "cues": [{ "text": "Roll in." }, { "at": "end-15s", "text": "Next: {reps:ss} × {min:ss} minutes. Hard, but sustainable." }] },
    { "type": "intervals", "id": "ss", "repeat": 3, "repeatRange": "2..5",
      "steps": [{ "time": "12m", "power": "90%", "intensity": "interval" }],
      "rest": { "time": "4m", "power": "55%", "intensity": "recovery" }, "stretch": "8m..20m" },
    { "type": "cooldown", "time": "5m", "power": "65%..45%", "range": "3m..15m", "cues": [{ "text": "Spin down." }] }
  ]
}
```

At its usual length, 63 minutes, this is the workout "Sweet Spot 3×12" as it always was; at 45 minutes it is "Sweet Spot 2×13".

## Units

- **Time:** `"45s"`, `"12m"`, `"1h30m"`, or seconds as a number.
- **Power:** percent of FTP, `"90%"`, or a ramp `"50%..75%"`. Watts, `"100w"`, in a ramp block.
- **Range:** `"<low>..<high>"` of times or counts, `"7m..20m"`, `"2..5"`.

## The File

| Field | Meaning |
|---|---|
| `format`, `version` | `"ridrs-workout-template"`, `2`. A file of version 1 (the website's) is read; what only version 2 knows is ignored there with a warning. |
| `id`, `name` | The id stays the library id. The name may hold placeholders (below), filled in at the length: "Sweet Spot {reps:ss}×{min:ss}". |
| `description`, `author`, `license`, `category`, `subcategory`, `tags`, `focus`, `sport` | As in [workout v1](ridrs-workout-v1.md); copied onto the resolved workout. `sport` defaults to `virtual-ride`. |
| `recovery` | Recovery it needs: 1 about 24 h, 2 24–48 h (default), 3 48 h or more. |
| `duration` | `range`: the lengths offered to the rider; it must contain the usual length. `step`: their grid, default `"5m"`. Without `duration` the template has one length. |
| `strategy` | How the template changes with the length: `core`, `intensity`, `prefer`, `rests`, `optional` (the website's format page explains each). |
| `script` | What ridrs does beyond the steps, below. |
| `blocks` | The blocks in order. Required. |

Readers ignore fields they do not know and say so; names starting with `x-` are ignored silently.

## Blocks

| `type` | What it is |
|---|---|
| `warmup`, `cooldown`, `easy`, `endurance`, `finish` | One step (`time`, `power`, `cadence`) whose time moves within `range`. Warm-up and cool-down have the intensity `warm-up` and `cool-down` unless they name another. |
| `fixed` | Steps that never change (`steps`, `repeat`), such as primers or a sprint. |
| `intervals` | The core: `steps` repeated `repeat` times (`repeatRange`), with a `rest` after each repetition (`restRange`, `restAfterLast`), in `sets` (`setsRange`) with a `setRest` between; `stretch` lets the repetitions grow and shrink, `progression` and `adjust` change their power. |
| `ramp` | Steps that rise by the same amount: `from` (`"100w"` or `"60%"`), `rise`, `every` (the length of a step) and `count`. The FTP ramp test is one. |

Any block may have an `id` (for placeholders, cues and the script) and `optional: true` (it may be left out at a shorter length). A step may have `intensity` (one of v1's) and `cues`.

## Cues

A cue is a text on a step, shown at an offset:

- **Where:** `at`: `"45s"` after the start, `"end-15s"` before the end, or `"50%"` of the step; or `every: "20m"`, once each 20 minutes while the step lasts. Without either, at its start.
- **Which text:** `text`, and for a repeated step the variant of its place: `first` (the first repetition), `last` (the last of its set), `final` (the last of the last set), `nth: { "2": "…" }`. The most particular one that applies wins: final, last, nth, first, text. A rest between sets counts its sets.
- **When:** `when: "<block id>"` says the text only while that optional block is in the workout; `otherwise` says what to show when it is left out.
- **Placeholders:** `{rep}`, `{reps}`, `{set}`, `{sets}`, `{next}` and `{min}` (this step's minutes); of another block, `{reps:<id>}`, `{sets:<id>}`, `{min:<id>}` (one repetition), `{setmin:<id>}` (one set) and `{total:<id>}`. Add `|word` or `|Word` for a word: "four", "Four".

## Script

`script: [{ "kind": "ftp-ramp", "block": "<ramp block id>" }]` makes the workout an FTP ramp test ([ADR 0173](../decisions/0173-a-workout-that-is-a-test.md)): it resolves to v1's `test: { "kind": "ftp-ramp", "rampFrom": "<first step of the block>" }`. The block must be a `ramp`.

## Resolving

`templateWorkout(template, seconds)` gives the ridrs workout v1 at a length that `durationChoices` offers (each step of the grid within the range, and the usual length):

- **The usual length** gives every block as written: the workout of before, step for step, cue for cue.
- **Another length** tries every allowed number of repetitions and sets, every stretched length and every way of leaving out optional blocks; the stretching blocks take up the rest within their ranges. The combination closest to the original wins.
- **Structure:** a set whose repetitions (each with its rest) are all the same becomes a v1 `repeat`; other repetitions are written out. Ids are given by position: `1`, `2`, `2.1`.
- The source of a built-in workout is `{ "kind": "builtin", "fileName": "<id>.template.json" }`.
