<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Dynamic Workouts (study)

Concept and study: the 16 built-in workouts as templates with a chosen total duration. The results are shown on the public ridrs Workouts site (`web/workouts`, home page): the generator with a duration slider, what each workout trains, when and how often to ride it and its recovery, with sources, in English and German. The page shows results; the method lives here and in the code.

- `packages/workout/src/template/` – the format and the resolver, shared with the app ([ADR 0174](../../decisions/0174-workout-templates-with-a-chosen-duration.md))
- `plugins/library-ridrs/resources/workouts/*.template.json` – the templates (the 16 with a range, and the FTP ramp test)
- `web/workouts/site/lib/dynamic/engine.js` – load simulator (NP/IF/TSS, zones, W′ balance, VO2 kinetics), intent classifier, evaluation, variant grid
- `web/workouts/site/locales/` – what it trains, when and how often, recovery (`w.<id>.*`)
- `study.mjs` (here) – checks that every template reproduces its library workout exactly (`packages/workout/test-vectors/templates-nominal.json`), searches the strategies, writes the best one and the recommended range into each template file (`strategy`, `duration`) and the results into `web/workouts/site/lib/dynamic/results.json`

```bash
node docs/ideas/dynamic-workouts/study.mjs
```

Status: on the website and in the app: the built-in workouts are these templates, ridden at the length the rider chooses ([ADR 0174](../../decisions/0174-workout-templates-with-a-chosen-duration.md)).
