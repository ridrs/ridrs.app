<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0232: Show the video2gpx landscape in a Godot preview

Status: proposed on 2026-12-20.

## Context

The [landscape step](0231-video2gpx-landscape.md) writes terrain, road and water of a route. The author wants to look at it in the app, from the driving line and in free flight, in a window and in full screen. The experimental branch has such a preview with many more steps (video, camera registration, fusion, objects, point clouds). Only the landscape part is settled.

## Decision

The workflow gets a fifth stage, "3D Welt". It has one step: build the landscape (`world-landscape`, optionally the first five minutes only) or load the saved one, and show it. The Tauri command `world_landscape` runs the pipeline step and returns the JSON it wrote to `out/world/landscape[-first-five].json`.

The frontend meshes the tiles, the road and the water (`world.ts`, `worldRoad.ts`, `worldWater.ts`, `worldEdges.ts`) and draws them with the single-threaded Godot 4.7 Web export (MIT) in a local same-origin frame. The Godot project lives in `godot/`; `pnpm build:world` exports the engine, the scene and the notices to `public/godot/runtime/`, which is generated and not checked in. Video2GPX owns the data, the route and free camera controls and ground queries; Godot owns the 3D camera, sky, materials and drawing. The tiles arrive already lifted onto the road, so the preview does not lift them again.

The road is drawn as provisional. Its axis, the mapped centre line, is fairly certain and shown as a solid light line. Its width is an estimate, so the pavement carries a diagonal hatching that is strongest within a metre of the estimated edge.

The preview and the full screen offer the same three views: **Route** (along the driving line), **Freiflug** (free flight) and **Mit Video**, the project video beside the 3D view. The video view follows the video clock that `world-landscape` writes (`video`: route distance, road height and grade per matched video time); the camera rides the driving line at 1.6 m eye height with the route search's focal length. The video is the analysis preview (`preview.mp4`, H.264 at 480p, same clock), because the source may be a format the webview cannot decode, such as 4K VP9 in Matroska; a video that does not load within 20 s is reported as not playable. The camera position is an estimate from the route, not a measured camera pose; cuts and unmatched stretches show no position.

The video steps, measured camera poses, objects and point clouds of the experimental branch are not part of this stage. The terrain beyond the corridor comes from the horizon rasters, drawn as two coarse rings: 20 m around the corridor and 100 m out to 25 km, with sea level as water. Neither ring is drawn under the corridor: a 20 m mean cuts through the terraces the laser shows. To leave no holes, the preview loads corridor tiles within 8 km. The far ring leaves out what the near ring covers. The camera sees 40 km, and the haze keeps distant ridges as faint silhouettes.

## Consequences

- Building the app needs Godot 4.7 with matching Web export templates (`RIDRS_GODOT` or `tools/godot`). The runtime adds about 40 MB before compression.
- The webview needs WebAssembly and WebGL 2. The content security policy allows WebAssembly compilation (`wasm-unsafe-eval`), and the window may switch to full screen.
- The frontend gains the dependency `delaunator` (ISC) for the road banks.
- The GPX export and the ride application are unchanged.
