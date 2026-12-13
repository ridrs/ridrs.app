<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ridrs Workouts – website

The home page is the **dynamic workout generator**: the 16 built-in ridrs workouts as templates with a chosen total duration, their chart and numbers, and what each one trains, when and how often to ride it and how long recovery takes, with sources. Tabata songs (YouTube workout videos with recipes, an interval timeline and synced cues) are a smaller part: a teaser on the home page, the list under `#tabata`. Plan of the Tabata part: [PLAN.md](PLAN.md); the study behind the generator: [docs/ideas/dynamic-workouts](../../docs/ideas/dynamic-workouts/README.md).

```bash
npm install       # once: esbuild for the workout exporters (ADR 0119), the ridrs fonts (@fontsource, as in Scenic)
npm run preview   # build + http://localhost:8790/workouts/
npm test
```

| Path | What |
|---|---|
| `scripts/build.mjs` | `tabata-metadata.json` (found walking up as `music/Tabata Songs/YouTube/`, or `WORKOUTS_TABATA_METADATA`) → `dist/workouts/` with `catalog.json` and `v/<youtubeId>.json`; fonts vendored like Scenic (`../scenic/scripts/lib/fonts.mjs`) |
| `scripts/lib/convert.mjs` | track → catalog entry / timeline; skips tracks below confidence 0.8; never publishes local paths |
| `site/lib/recipes.js` | recipes in % FTP with their evidence (Classic 140/40, Norwegian 125/105), resolver, overlay events |
| `site/app.js` | router: overview (`./`, `#f=<focus>`), workout page (`#w=<workout>&d=<seconds>`), Tabata list (`#tabata`), video page (`#v=<id>&r=<recipe>`): two-click YouTube player, recipe picker, workout panel right of the video, timeline (click / ←→ to seek); FTP in localStorage |
| `scripts/exporters.mjs` | bundles `exportZwo` and `exportFit` of `@ridrs/workout` into `dist/workouts/lib/exporters.js` (ADR 0119), and the templates into `dist/workouts/lib/template.js` (ADR 0174) |
| `site/generator.js` | the generator on the home page (picker, duration, chart, numbers, what it trains, frequency, recovery, sources, `.zwo`/`.fit` download) |
| `site/lib/template.js` | the app's template format and resolver (`packages/workout/src/template/`, [ADR 0174](../../docs/decisions/0174-workout-templates-with-a-chosen-duration.md)) and the built-in templates of `plugins/library-ridrs/resources/workouts/` (CC-BY-SA-4.0); the build replaces it with a bundle (`scripts/exporters.mjs`). Documented on the site under `#format` |
| `site/format-page.js`, `site/chart.js` | the format page (reference, examples that run, editor with downloads) and the shared power chart |
| `site/lib/dynamic/` | `engine.js` (simulator, classifier, evaluation; no texts), `templates.js` (the compiled templates) and `sources.js` (CC-BY-SA-4.0, with the sources per workout), `format.js`, `results.json` (ranges and chosen strategy, written by `node docs/ideas/dynamic-workouts/study.mjs`) |
| `site/i18n.js`, `site/locales/` | the ten languages of Scenic; English and German complete, the other eight translate the interface and fall back to English for the workout descriptions |
| `site/yt.js` | trimmed copy of Scenic's `ytPlayer` |

Deploy: `npm run build && ../scenic/node_modules/.bin/wrangler deploy` (Worker `ridrs-workouts`, `src/worker.js`, `wrangler.jsonc`); ridrs.app hands `/workouts/*` to it through the Service Binding `WORKOUTS` (`../src/router.js`), so deploy this Worker before ridrs-app.

Not yet: exports for the Tabata videos and the app deep link (phase 2).
