<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Dynamic Workouts (study)

Concept and study: the 16 built-in workouts as templates with a chosen total duration. The results are shown on the public ridrs Workouts site (`web/workouts`, home page): the generator with a duration slider, what each workout trains, when and how often to ride it and its recovery, with sources, in English and German. The page shows results; the method lives here and in the code.

- `web/workouts/site/lib/dynamic/engine.js` – resolver, load simulator (NP/IF/TSS, zones, W′ balance, VO2 kinetics), intent classifier, evaluation, variant grid
- `web/workouts/site/lib/dynamic/templates.js` – the 16 templates (roles, bounds, compensation)
- `web/workouts/site/locales/` – what it trains, when and how often, recovery (`w.<id>.*`)
- `study.mjs` (here) – checks that every template reproduces its library file exactly, searches the strategies, writes the best one into each template file (`strategy`) and the ranges into `web/workouts/site/lib/dynamic/results.json`

```bash
node docs/ideas/dynamic-workouts/study.mjs
```

Status: on the website; the app does not use it yet: an ADR and Cucumber scenarios come first (AGENTS.md rules 1–3).
