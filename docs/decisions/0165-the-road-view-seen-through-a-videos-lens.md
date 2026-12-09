<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0165: The Road View Seen Through a Video's Lens

Status: proposed on 2026-12-09, on the maintainer's request (brief 21, stage 1; W1–W10 accepted as recommended).

## Context

Brief 21 builds the world along a route from data (OSM, the surface model minus the terrain model, orthophotos) and checks it against the route's videos: a frame of the video beside the road view at the same place, scored by how alike they are. That needs the road view drawn as the video's camera saw it, a camera whose height, offset, direction and field of view nobody knows, and a score that does not depend on what the world does not draw yet. Stage 0 measured that a video's track lies 1.2–2.0 m from the route and that a semantic segmentation of a frame takes 0.6 s on the Mac.

## Decision

1. **A lens** (`packages/road-view/src/lens.ts`): field of view, height over the road, offset to its right, turn, tilt and roll. The pose follows the road's line and climb at a distance (`roadFrameAt`, `poseWith`); pixels and directions convert both ways (`directionOfPixel`, `pixelOfDirection`). `RoadView.draw(distance, { lens, classes, terrainBudget })` draws through it; with `classes` each part is a flat colour of its class (sky, terrain, road, `CLASS_COLOURS`), read back by the nearest colour. Without options the view draws as before.
2. **The lens is found from skylines** (`@ridrs/same-view`, `fitLens`): the road view's skyline at each frame's place, drawn wide, is turned into directions; the frame's skyline comes from its segmentation. Levenberg–Marquardt fits one lens per video and a small turn and tilt per frame (held near zero, σ 1°), comparing column by column with a robust Cauchy loss at shrinking scales (12, 4, 1.5 px) after a coarse search; columns further off than three median deviations are dropped. Column by column, not point by point: a wide lens must not win by letting points fall outside the picture.
3. **A tool** (`apps/same-view`, `pnpm same-view frames|compare|serve`): it reads a route and places a video on it with the route world's own functions (`parseStretches` and `alignStretches` moved from the route world to `@ridrs/ride` for it), takes a frame every 100 m at the second the route world shows there (ffmpeg), fits the lens, draws each pair in a headless Chrome and writes a gallery with a score of 1 to 5 per pair, kept in `scores.json`. The segmentation is video2gpx's `rsm.world.segment` (UperNet ConvNeXt on ADE20K, MIT, read from safetensors; its mountain and hill become `distant`, which the road view draws as terrain) in a venv of its own (`requirements-world.txt`).
4. **The skyline is the first score**: the median distance of the two skylines per pair, where both have one. The threshold is set from the maintainer's scores of 20 pairs (brief 21, stage 1).
5. **Instanced drawing for the world's objects** (W4): one draw call for all trees of a kind, as three.js' `InstancedMesh` does. Whether three.js itself goes under the road view is decided in stage 2, with the first objects.

**Libraries:** `ml-levenberg-marquardt` 5.1.0 (MIT, pure ESM, mljs) in `@ridrs/same-view`; `playwright-core` 1.65.2 (Apache-2.0) as a dev dependency of the tool, with the system's Chrome, as video2gpx already uses it; `vite` 8.3.5 serves the tool's page. Not chosen: an own Gauss–Newton (rule 2), a Node WebGL (`headless-gl` is WebGL 1, the road view needs WebGL 2), Puppeteer (Playwright is already in the repository).

## Consequences

- Sölden, km 0–2 of the Ötztaler (`d7Wd9-VOhpE`, 20 frames at 1280 × 720): lens 41.4° high, turned 1.5°, tilted 4.6°, rolled −2.4°; skyline 3.9 px median over 84 % of 7566 columns, 4.4 s; per pair median 5.0 px. A frame whose top is trees or a house near the road has no skyline and is not compared (1 of 20); a near slope covered by forest lies higher in the video than the terrain (13 px at 1300 m).
- W4 on the Mac's GPU (Apple M3 Pro, ANGLE Metal): 10⁵ trees of 128 triangles, 12.8 million triangles in one instanced draw call, 9.6 ms a frame (p95 10.4 ms) without culling or levels of detail. The route's ~4 × 10⁵ trees (stage 0) need culling to the view and coarser trees far off.
- Frames go to an AI only with the maintainer's yes per video (W10); the skyline fit and the gallery need none.
- Open: the threshold from the maintainer's scores ([manual check](../testing/manual-checks/same-view.md)); calibrating further videos.
