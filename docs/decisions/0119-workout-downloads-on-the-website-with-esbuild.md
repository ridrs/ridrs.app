<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0119: Workout Downloads on the Website, Bundled with esbuild

Status: accepted on 2026-11-28 (by the maintainer).

## Context

The ridrs Workouts website (`web/workouts`) offers each built-in workout at a duration the visitor chooses. Visitors ride these workouts in Zwift, on Garmin and Wahoo head units and in TrainerRoad or Golden Cheetah, so they need the file in the format of their tool (amended 2026-11-28: ZWO and FIT only). `@ridrs/workout` already has tested exporters for ZWO, FIT, ERG, MRC and TCX. The website is a static site outside the pnpm workspace and loads plain ES modules in the browser; it cannot import the TypeScript sources of the workspace packages. A second exporter written for the website would be a parallel implementation (AGENTS.md rule 8).

## Decision

- **The website uses the exporters of `@ridrs/workout`.** Its build bundles `exportZwo` and `exportFit` (with `@ridrs/fit` and `@ridrs/contracts`) into one browser module, `lib/exporters.js` in `dist/`.
- **The bundler is esbuild 0.28.2**, a devDependency of `web/workouts` only, pinned to the version the workspace already has through Vite. It is well maintained, written in Go with a JavaScript API, and does one job here: TypeScript to one ES module, no plugins.
- **Two formats**: ZWO (Zwift, MyWhoosh, import into TrainerRoad) and FIT (Garmin, Wahoo, Hammerhead). MRC was dropped by the maintainer. Both hold power in percent of FTP, so the files fit every rider; the FTP field of the page only labels the chart in watts.
- **The resolved workout becomes a ridrs workout v1** (`lib/dynamic/to-workout.js`) before export, so the exporters see the same model as in the app.

## Consequences

- Fixes and features of the exporters reach the website with its next build.
- The website build needs `npm install` in `web/workouts` once; the bundle is about 550 kB (minified, most of it the workout schema), loaded only when a file is downloaded.
- The website tests bundle the exporters the same way and check both files of every workout at its optimal length.
