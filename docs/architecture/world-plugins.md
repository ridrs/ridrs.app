<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Feeding the World: Sensors and Drivers

The [continuous Video2GPX export](../decisions/0226-video2gpx-continuous-road.md) uses the same metre definition as `buildTrack`. A downloaded Scenic video with a verified road uses the route world. The player follows the clip clock within each filmed interval. During a cut it shows the road with the distance to the next clip. Without Godot a north-up view draws the line from the same GPX.

The route world centres the remaining whole metres (rounded up) over the road. The compact 44 px action shares the glass style of Skip intro and the lower-left row with turn choices. The activity screen makes room for the confirmation by moving the dials sideways on narrow screens. It scales down the route panel while a centred message is visible on short screens. Pausing discards the confirmation. The frame loop sets `data-showing` synchronously, so the first frame of the next clip hides both elements even if React still has a render pending.

The world pins the road revision at the start. Road distance is the entry plus odometer change since joining the world. An accepted skip establishes a new entry at the unchanged odometer. The driver accepts the landing terrain immediately, then accepts observations tagged with the current jump number. The movie decoder never advances the odometer.

The [junction index](../../plugins/route-junctions/junction-index.ts) selects listed video offers in the ready state. Each run uses a sorted snapshot of their IDs and road revisions. For continuous videos it reads the selected untimed road. Otherwise it reads the timed GPX named in the control file. A revision change invalidates the input signature. A renderer change alone leaves the index intact.

[World lookup](../../packages/contracts/src/route-world.ts) matches the saved landscape and route first. For the original video landscape it can also resolve the current video by offer ID or a unique route name. A new ride can use the current offer while an existing recording retains its inputs. See [ADR 0265](../decisions/0265-route-identity-and-renderers.md).

Both video worlds use the junction choice, turn buttons and readiness checks in `@ridrs/ui-selection/turns`. A landing resets the choice so that crossing a junction by skipping footage cannot take a previously selected turn.

What it gives riders: [physics at 100 Hz](../features/physics.md); the reference world: [the video routes](../features/video-routes.md).

A **world** knows the terrain; the **physics** knows how far the rider went. The world is not a host plugin that publishes events to the physics: it is a **sensor** whose observations a **driver** validates and turns into the input `world.terrain-preview`. The writer `spatial-terrain` puts every accepted window into the spatial data layer, where the physics reads it. This page is for developers who add a world: a route, a terrain, a test course. Decision records: [ADR 0044](../decisions/0044-ui-landscape-as-world-sensor-and-spatial-layer.md) (amended 2026-11-04), [ADR 0043](../decisions/0043-terrain-preview-by-event.md); the layer: [spatial.md](spatial.md); the physics side: [physics.md](physics.md).

```text
sensor (e.g. ui-landscape-demo) ──► ui.terrain-observed ──► driver (world-driver-ui) ──► world.terrain-preview (input)
   presented odometer                (raw, via the UI bridge)    validates; odometer from          │
   (physics.state-batch)                                         physics.state-batch               ▼
                                                                                spatial-terrain ──► @ridrs/spatial ──► physics reader
```

The reference sensor is `plugins/ui-landscape-demo` (model, drawing, `TerrainPublisher`); the reference driver is `plugins/world-driver-ui`.

## The contract

`packages/contracts/src/world.ts` (Apache-2.0):

```ts
interface TerrainPreview {
  revision: number;        // integer ≥ 1, counts up with every window a source publishes
  originDistance: number;  // m, the physics odometer reading of samples[0], ≥ 0
  spacing: number;         // m between two samples, > 0
  samples: { gradient: number; surface?: 'asphalt' | 'gravel' }[]; // at least two; no surface = asphalt
}
```

- Sample `i` lies at the odometer reading `originDistance + i · spacing`.
- `gradient` is rise over run along the rider's path, dimensionless: `0.05` is 5 % uphill. Across a hillside, it is the slope along the direction of travel, not the slope of the hill.
- The spatial layer interpolates the gradient **linearly** and holds the surface from one sample to the next; beyond the last sample it holds the last one.
- `ui.terrain-observed` has the same shape but is only shape-checked: the driver decides what is valid.

## The rules

1. **Distances are the physics odometer, not your coordinates.** Every ride starts at 0 m. Convert positions along the path the rider follows into odometer metres; never the other way.
2. **Read the odometer, never integrate it.** A UI sensor takes the presented distance (`@ridrs/presentation`), a host-side sensor the last sample of `physics.state-batch` of the running ride.
3. **The first window from 0 m.** The demo landscape publishes it when it is mounted for the ride. Step 0 comes before it and rides the default (flat asphalt); that gap is expected and reports nothing.
4. **The next window before the current one runs out**: when less than half (10 m) is left ahead of your odometer reading.
5. **Nothing at standstill**, and never on a timer.
6. **Use a fixed grid.** Start each window at the grid point at or before the odometer (`Math.floor(d / spacing) · spacing`), so every distance gets the same terrain whichever window covers it.
7. **Ignore other rides.** A UI subscriber gets the last envelope replayed: the last batch may be the previous ride's.
8. **Through a driver, as an input.** Only a driver (type `transport`) accepts `world.terrain-preview`, with `ctx.inputs.accept`. It validates: origin finite, ≥ 0 and at or before the latest physics odometer (0 between rides); spacing > 0; at least two samples; gradients finite and within ±30 %; known surfaces; revisions strictly ascending per source within a ride (every ride mounts its landscape anew, counting from 1). Invalid windows are dropped with `terrain-preview-rejected`. The driver numbers the windows it accepts on its own, so `world.terrain-preview` revisions ascend across rides, as the spatial layer requires.
9. **Never reach the physics directly.** No plugin publishes terrain to a physics plugin, and physics plugins subscribe to `activity.*` only (AGENTS.md rule 11).
10. **Imports.** A UI sensor imports contracts, `@ridrs/ui-sdk` and `@ridrs/presentation`; a driver only `@ridrs/contracts`. No imports between plugins (dependency-cruiser).

## Where the rider is

A world that knows the real place of its route tells it, as the raw event `ui.position-observed` (`distance`, `latitude`, `longitude`, optional `altitude`: WGS 84 degrees, m above sea level). `world-driver-ui` validates it like a terrain window (distance finite, ≥ 0 and at or before the odometer; latitude within ±90°, longitude within ±180°, a finite altitude) and accepts it as the input `world.position`, or drops it with `position-rejected`. The recording keeps it, and the FIT export writes the latest position at or before each record (`position_lat`, `position_long`, `altitude`, `enhanced_altitude`). A ride without such a world has no position.

## Choosing a world

`activity.start-requested` may name the ride's world: `{ world: { landscape: '<pluginId>/<contributionId>', route?, entry? } }`. The activity state carries it from start to finish, and the activity screen mounts only that landscape; `activity.world-requested` changes it during a ride ([ADR 0108](../decisions/0108-activity-menu-over-the-ride.md)), and `entry`, the metre where the ride joins the route, lets a turn at a junction join another video in its middle: the world anchors the route at the odometer minus `entry` ([ADR 0169](../decisions/0169-turning-onto-another-video-at-a-junction.md)); a free ride mounts every landscape, and a landscape that has no route for it shows and publishes nothing.

The video world reads the exit directions of the current route (`staySide`) and other routes (`options[].side`) from `route.junctions`. The activity screen supplies the width occupied by the right-hand controls and their gap as `--ridrs-ride-controls-right`. A landscape marks its lower left controls with `data-ride-controls="bottom-left"`. While they are present the activity screen supplies `--ridrs-hud-inset-bottom-left` to the HUD so widgets leave the arrows and their one-line tooltip clear. At widths below 1360 px the centre dials also leave that space clear. See [ADR 0205](../decisions/0205-video-junction-directions.md).

The second world is `plugins/ui-world-video`: video rides from downloaded routes (a `route.json` with its video and GPX track). The GPX times are the video's times, so the distance along the track gives the video time. The shell's render clock chooses the frame: every render frame shows the decoded frame at the video time of the presented distance, with no playback rate and no seeks ([ADR 0061](../decisions/0061-video-frames-chosen-by-the-render-clock.md)). That video time comes from the track's distance over time, sampled every 0.5 s and smoothed with a Gaussian kernel of σ = 4 s, so the picture neither surges nor brakes at the GPX points; where the camera stood still, the ride goes on where the video moves again ([ADR 0062](../decisions/0062-smooth-video-time-from-the-gpx-track.md)). Before that the track is made plausible: fixes a bicycle or a camera motorbike couldn't ride (more than 4 m/s² along the path or 5 m/s² across it) are dropped or, for a jump of the GPS, taken out of the distance ([ADR 0063](../decisions/0063-plausible-gpx-track-before-the-video-time.md)). `pnpm check:video-routes [folder]` checks a library's tracks against this pipeline. Terrain is the GPX elevation over 20 m centred on the odometer, within ±25 %; a position goes out every 5 m.

Video2GPX computes the GPX grid at 10 Hz during refinement. The optional camera step supplies frame positions for that grid. The [Scenic transfer](../decisions/0277-video2gpx-scenic-sampling.md) preserves the GPX samples through upload, storage and retrieval. The one-second grid still drives the analysis panel and coverage statistics.

When [Video2GPX](../features/video2gpx.md) prepares a video route, its result view can overlay the GPX hint's elevation and grade for inspection. Both charts share the GPX, road axis and LiDAR visibility settings. Opening the detailed measurement view preserves those choices. These settings belong to the authoring tool. The video world still rides the calculated heights in the exported track ([ADR 0187](../decisions/0187-video2gpx-reference-elevation.md)).

Video2GPX can use cached 3D road geometry from Regione Campania. The elevation pipeline [checks road grades](../decisions/0195-video2gpx-axis-grades.md) before smoothing or joining axes. It selects supported runs and uses terrain estimates for uncovered sections. Profile display and GPX export share the source revision and the same elevation calculation ([ADR 0190](../decisions/0190-video2gpx-road-axes.md)).

The authoring pipeline checks candidate paths against local LiDAR terrain and checks road levels against mapped structures and the video rotation estimates. The elevation diagnostics expose disagreement and provenance on the same distance grid as the GPX export. All corrections happen before playback ([ADR 0191](../decisions/0191-video2gpx-elevation-evidence.md)).

The [elevation solver](../decisions/0192-video2gpx-elevation-decisions.md) ranks alternatives on the route grid and stores local author decisions separately from the profile cache. Saved and direct exports use the same decisions. The browser only previews changes until the author confirms them.

The pipeline evaluates [grade-based alternatives](../decisions/0193-preview-grade-based-elevation-decisions.md) between fixed endpoints. Both the cached profile and direct GPX export apply [confident decisions](../decisions/0194-review-elevation-by-route.md) before any author review. The browser sorts the remaining cases by increasing confidence. Only explicit overrides are persisted as author decisions.

For remaining coverage and height mismatches the solver can [sample LiDAR cross sections](../decisions/0197-video2gpx-cross-sections.md) before returning the review queue. It batches local tile queries for eligible sections and checks the resulting grades against the road geometry and available video. Profile generation and direct export share this second pass. Its wider bounds also define the editable interval.

For short mapped bridges, Video2GPX estimates each approach separately where regional terrain supports it. The correction runs in the elevation pipeline before the grade limit, so playback and export can use the same heights ([ADR 0188](../decisions/0188-video2gpx-bridge-grades.md)).

Where steep banks make the regional grid unreliable, the pipeline can blend the multi-source estimate with the P13 surface profile. Grade continuity and agreement between terrain sources control the weights. This runs before the isolated bridge fit for both the profile and export ([ADR 0189](../decisions/0189-video2gpx-adaptive-elevation.md)).

The third world is `plugins/ui-world-route`: a route ridden by its own GPX ([ADR 0154](../decisions/0154-a-route-world-that-rides-a-gpx-as-a-road.md)), its videos where they cover it and a road in 3D between them, built by `@ridrs/road-view` and drawn by Godot under the page on the Mac ([ADR 0166](../decisions/0166-godot-draws-the-route-scenery-under-the-page.md)). Terrain and position come from the GPX as it is. The road view draws a line smoothed over the GPX's distance (place σ 6 m, height σ 25 m, a Catmull-Rom curve between samples a metre apart), so OSM's corners and heights rounded to 0.1 m neither break the road's edges nor make the eye bob; the line keeps the GPX's distance and only draws. Its cross sections lie on the route's grid (every 2 m, every metre in curves), the next road is built ahead 150 m a frame, and the plain under it follows the rider in the road's shader ([ADR 0160](../decisions/0160-the-road-view-draws-a-smoothed-line.md)). With the route's `terrain.pmtiles` the plain gives way to the real terrain, read by byte range and drawn in levels of detail on the Web Mercator tile grid, the road burned into it; it only draws ([ADR 0163](../decisions/0163-the-road-view-draws-the-terrain-of-a-route.md)). Godot draws all of it: the route world calls `world.godot-view.start` with the route's `route.gpx` and `terrain.pmtiles` (their media URLs) when the ride starts, and Godot's project `apps/godot-route` builds the line, the road, its tunnels and bridges and the terrain from them in GDScript, as `@ridrs/road-view` does, and lights them with a sun, shadows and the sky ([ADR 0167](../decisions/0167-godot-lights-the-route-scenery.md)); `pnpm check:godot-route` runs it headless and compares it with the road view's TypeScript, which stays the tested reference and draws nothing any more. Drawn through a lens (height, offset, turn, tilt, roll, field of view) and in flat class colours by Godot's capture mode, it shows what a video's camera saw; the tool `apps/same-view` fits a video's lens to its skylines and puts frame and road side by side ([ADR 0165](../decisions/0165-the-road-view-seen-through-a-videos-lens.md)). With every physics batch the route world calls `world.godot-view.timetable` with the rider's distance over the display's epoch time and its area in the window, and `world.godot-view.stop` at the ride's end; the app state `world.godot-view` says whether Godot is `unavailable` (with the reason), `idle`, `starting`, `shown` or `failed`. Once Godot is `shown` the route world's area is transparent (`data-godot`) and the native video layer covers Godot's picture where a video plays. `world-godot-tauri` provides it on the Mac (`godot_view.rs`: Godot's editor build with its embedded display driver, its picture by a `CALayerHost` below the web view and the video layer); without Godot the route world shows its videos, says why the road is missing and still rides the GPX (`route-scenery-godot.feature`). G (no modifier, not in a text field) opens the road in a window of its own beside the video: the route world calls `world.road-window.open` with the route's GPX and terrain files, sends `world.road-window.timetable` (the rider's distance over the display's epoch time, as for the native video layer) with every physics batch while it is open, and `world.road-window.close` on G again or at the ride's end; the app state `world.road-window` says whether it is `open`, `closed` or `unavailable`. `world-road-window-tauri` provides it on the Mac with a second Tauri window (`apps/native/road.html`, label `road`) fed by Tauri events, which starts a Godot of its own under its page; the headless app has none, and G changes nothing ([ADR 0162](../decisions/0162-the-road-in-3d-in-a-window-beside-the-video.md), `road-window.feature`).

## Choosing the numbers

The demo landscape uses `TERRAIN_WINDOW = { windowLength: 20, spacing: 1, republishBelow: 10 }`:

- A UI sensor sees the odometer about 80 ms late (presentation delay plus a frame). At 25 m/s that is 2 m; with 10 m left as seen by the UI, at least 8 m are really left: four times the lag ([ADR 0044](../decisions/0044-ui-landscape-as-world-sensor-and-spatial-layer.md)).
- When frames stop for long, no window arrives: the physics holds the last sample and reports one `terrain-preview-missing`. The terrain then depends on input timing, never on the frame rate otherwise.
- A spacing of about 1 m is below a bike length; smooth noisy source data to about one bike length.

## What the physics does with your windows

- It reads `spatial.terrain` once per step at the previous step's distance and validates the gradient (finite, within ±30 %). An invalid gradient fails the ride's physics with `physics-step-failed` naming the window's source.
- Before the ride's first window: flat asphalt, silently. After it, a gap (beyond the window: `held`; behind its origin: `unavailable`) is reported once as `terrain-preview-missing` with `distance`, `at`, `reason` and the road that holds.
- Headless has no sensor: its rides are flat on asphalt.

## Replay

The accepted windows are inputs: a recording keeps them and a replay injects them; the driver and UI sensors do not run on replay. A changed landscape model is therefore not detected by a replay, like a changed trainer firmware ([recording-and-replay.md](recording-and-replay.md)).

## Testing

- **Vitest** for the pure logic: the model at boundaries, the window on the grid, when to publish (`TerrainPublisher`), the driver's validation (`plugins/world-driver-ui/validate.test.ts`).
- **Cucumber**, physics (`@fake-timers`): mock worlds from `tests/steps/terrain.steps.ts` feed windows through the same input path (`a mock world "…" feeds the terrain ahead with a constant gradient of … % when the ride starts`, `… feeds the demo landscape`).
- **Cucumber**, UI (`@ui`): `ui/demo-landscape.feature` with a probe odometer; `apps/ride-on-the-demo-landscape.feature` with the `terrain-observer` fixture, which records what the sensor published in the e2e app.

## Checklist

- [ ] A sensor that knows the terrain and reads the odometer; a driver that validates and accepts inputs.
- [ ] First window from 0 m; next windows below half left; nothing at standstill or from timers.
- [ ] Origins on a fixed grid at or before the odometer; at least two samples; revisions count up.
- [ ] Gradients along the path, smoothed, within ±30 %; surfaces `asphalt` or `gravel`.
- [ ] Unit tests for the model and the publishing rules; a scenario that rides it without `terrain-preview-rejected`.

## Cancellation across route changes

The route card, details and briefing use [one quality selection flow](../decisions/0257-cancellation-and-late-replies.md). The card can transfer a pending lookup to the details dialog. Back invalidates the lookup before it can call `route.fetch`. After a start, only explicit cancellation stops the job. A cancelled offline copy releases its wait on the cache while playback keeps its stream.

[ADR 0267](../decisions/0267-route-sessions-and-native-layers.md) gives each mounted route a [session](../../plugins/ui-world-route/client/route-session.ts). It derives a [frame](../../plugins/ui-world-route/client/route-frame.ts) from presented distance and speed. [Video output](../../plugins/ui-world-route/client/route-video-output.ts) manages readers, decoders and the native feed. The [overlay](../../plugins/ui-world-route/client/route-overlay.ts) updates the HUD. [Rider inputs](../../plugins/ui-world-route/client/route-inputs.ts) recheck the active ride before a skip. The GPX remains the source of terrain and position through every transition.

Both windows use independent instances of the [Godot client](../../packages/godot-view/src/index.ts). The [native registry](../../apps/native/src-tauri/src/window_layers.rs) holds each window's layers in display order on the main thread. Closing the upper layer reveals the lower one. Only the last removal restores an opaque background. The [snapshot worker](../../apps/native/src-tauri/src/web_snapshot.rs) composites the visible road, video and WebKit image in the same order. Godot supplies the road from its own viewport when its project supports the [snapshot protocol](../../apps/native/src-tauri/src/godot_view/snapshot.rs).

The Godot provider and the separate road window ignore replies from earlier starts. Native listeners, readers and queued layer attachments check the generation of their window. A write failure shuts down the connection so a partial message cannot corrupt the next timetable.

## Streamed video and offline copies

[Go opens the briefing immediately](../decisions/0201-background-stream-preparation.md). The route source publishes pending streams while the downloader looks up their formats. A GPX can start with videos still loading. The native stream counts newly fetched bytes during the opening probe. For a fully local sample the WebView supplies a non-finite value to let numeric playback checks proceed. Only finite samples measure network throughput. The video worker prepares the first playable seconds without sending samples to the UI.

The briefing and both video worlds share the range reader in `@ridrs/video-playback`. Scenic passes video start times and the downloader's stream health in `route.offer`. The worlds display the current video's notices. A health update keeps the decoder and terrain publisher alive. A different representation changes the media URL and the route world replaces the corresponding video window. The ride's odometer reference stays fixed.

A save uses `storage.media.saveStream` and reports progress independently of the stream's availability. The media provider can also open a complete cache through `cachedStream` without a network connection. See [ADR 0185](../decisions/0185-stream-quality-and-offline-routes.md).

[ADR 0256](../decisions/0256-verified-video-ranges-and-native-playback.md) defines how the native and Node adapters check each partial response. The native cache records validated intervals in a versioned index. An older index is rebuilt on the next online open of that stream. On the Mac the host checks both renderer and frame access before offering a native layer. The route world's canvas covers missing support.

The [native coordinator](../../crates/ridrs-media/src/stream.rs) serializes opening and closing a cache. [Range planning](../../crates/ridrs-media/src/stream/planning.rs) gives waiting reads priority. [HTTP workers](../../crates/ridrs-media/src/stream/network.rs) validate their right to write each chunk after a URL renewal. [Cache files](../../crates/ridrs-media/src/stream/cache.rs) and [rate measurements](../../crates/ridrs-media/src/stream/measurement.rs) have separate lifetimes. Each reader tracks the requests it needs. Cancelling an offline copy stops its outstanding requests unless another reader still needs them. On quit, the app closes every stream, wakes waiting readers and saves the checked intervals. Saving a stream can finish during a move. Its route remains at the old location until the last reader releases it.

## Native workers and windows

[Granted programs](../../apps/native/src-tauri/src/process_run.rs) and [Swift interpolation](../../apps/native/src-tauri/src/video_interpolate.rs) share [child management](../../apps/native/src-tauri/src/child_process.rs). A page can join a running key. On quit, admission closes and each child is stopped and reaped. [Godot windows](../../apps/native/src-tauri/src/godot_view.rs) also release their sockets and held paths. See [ADR 0261](../decisions/0261-native-workers-and-stream-ownership.md).

The [shared IPC examples](../../tests/fixtures/contracts/native-ipc.json) use epoch milliseconds, metres, metres per second and CSS pixels for a Godot timetable. Tests check the little-endian floating-point encoding and the shown and failed states. The same file provides the download commands, byte counts, absent size and ETag, and the error for a stale attachment.
