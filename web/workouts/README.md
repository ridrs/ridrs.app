<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ridrs Workouts – website (phase 1)

YouTube workout videos with workout recipes, an interval timeline and synced cues in a panel beside the video. Plan: [PLAN.md](PLAN.md).

```bash
npm run preview   # build + http://localhost:8790/workouts/
npm test
```

| Path | What |
|---|---|
| `scripts/build.mjs` | `tabata-metadata.json` (found walking up as `music/Tabata Songs/YouTube/`, or `WORKOUTS_TABATA_METADATA`) → `dist/workouts/` with `catalog.json` and `v/<youtubeId>.json`; fonts copied from Scenic's build if present |
| `scripts/lib/convert.mjs` | track → catalog entry / timeline; skips tracks below confidence 0.8; never publishes local paths |
| `site/lib/recipes.js` | recipes in % FTP with their evidence (Classic 140/40, Norwegian 125/105), resolver, overlay events |
| `site/app.js` | list (`./`) and video page (`#v=<id>&r=<recipe>`): two-click YouTube player, recipe picker, workout panel right of the video, timeline (click / ←→ to seek); FTP in localStorage |
| `site/yt.js` | trimmed copy of Scenic's `ytPlayer` |

Deploy: `npm run build && ../scenic/node_modules/.bin/wrangler deploy` (Worker `ridrs-workouts`, `src/worker.js`, `wrangler.jsonc`); ridrs.app hands `/workouts/*` to it through the Service Binding `WORKOUTS` (`../src/router.js`), so deploy this Worker before ridrs-app.

Not yet: i18n, exports (phase 2).
