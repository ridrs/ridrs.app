<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Smooth GPX routes: kinks at the road's edge, a camera that jerks

An investigation. Steps A–C are decided in [ADR 0160](../decisions/0160-the-road-view-draws-a-smoothed-line.md); D (the videos' cadence) is open. The complaint: in the route world (ADR 0154, 0158) the road's edges show kinks, and the guidance is not smooth: an artificial, periodic jerk instead of a real road video. Measured on the Ötztaler route (`route-source-local/oetztaler-5m`, 228.9 km, 45 837 points every 5 m, written by video2gpx `route-elevation`). The scripts are [`analyse.mjs`](smooth-gpx-routes/analyse.mjs) (metrics as `cameraAt` computes the view) and [`smooth.mjs`](smooth-gpx-routes/smooth.mjs) (prototype smoothing).

```bash
node docs/research/smooth-gpx-routes/analyse.mjs <route.gpx> <m/s>
node docs/research/smooth-gpx-routes/smooth.mjs <route.gpx> <out.gpx>
```

## Causes, in order of how much they are seen

### 1. The elevation is a staircase of 0.1 m: the eye bobs every few metres

`route-elevation` writes `<ele>{z:.1f}</ele>` (`rsm/pipeline/routeele.py`, line 76). On a 1 % climb the steps between 5 m points go +0.1, 0, +0.1, 0 …: the gradient flips between 0 % and 2 %. `placeAt` interpolates linearly, the eye (`cameraAt`) follows it at 1.6 m, so its vertical speed jumps at every second or third point.

- 2nd difference of the elevation: p90 **0.10 m per 5 m**, a gradient jump of 2 % at 10 % of the points.
- At 8 m/s, 60 fps: **2.8 %** of the frames have a jump of the eye's vertical speed above 0.01 m/s (p99 0.11 m/s); at 14 m/s 4.8 % (p99 0.22 m/s).
- The period is the point spacing over the speed: **every 0.6 s at 29 km/h, every 0.36 s at 50 km/h**. That is the regular, artificial jerk.

The physics is not hurt (its gradient is taken over 20 m, `GRADIENT_BASE`); the view is.

### 2. The line is OSM's polygon: straight pieces with corners

The route's line is OSM's way, resampled every 5 m, so OSM's nodes stay corners. A gentle curve (point 5015) turns per 5 m: `0.0 0.1 … 2.2 … 2.6 … 2.7 … 5.7 … 10.3 … 5.2` with nearly 0 between: straight 10–30 m, then a corner of 2–10°.

- Vertex turns (above 0.05°): p50 0.26°, p90 **7.1°**, p99 **23°**; 41 corners above 45°.
- Three reversals near km 81.5–82.3 (104°, 180°, 126°): the route rides 300 m out and back the same way there, a real turn, not a fault of the line.
- `sections()` takes the road's right vector from the chord between the neighbouring 2 m sections: at each corner the edges (3 m beside the centre) break by the corner's angle. That is the kink seen at the road's edge.
- The camera's look target is the mean of four points 20–65 m ahead, each linear on the polygon: its yaw rate steps at every corner that one of them crosses. Yaw acceleration p99 **10 °/s² at 8 m/s, 30 °/s² at 14 m/s**, as short spikes.

### 3. The road is built anew every 300 m

`RoadWindow` rebuilds the mesh from `distance − 60 m` on, in 2 m sections counted from there: the sections' phase differs from window to window, so in a curve the chords and the edges move by a few cm at the rebuild (a pop). The rebuild takes 1.8 ms (p50) to 12.9 ms (max) in Node, on the frame that crosses the 300 m, plus the GPU upload of 30 720 vertices: in WebKit, with the video's work in the same frame, it can drop a frame once every 300 m.

### 4. The video: frames held 4 or 5 display frames

The time mapping is smooth: the video's track is smoothed with σ 4 s (ADR 0062), the physics runs at a fixed 10 ms with exact times, the timetable merges within 2 ms. What jerks is the picture's cadence. The layer (`AVSampleBufferDisplayLayer`, ADR 0144) shows each frame when the timebase reaches it and holds it until the next one.

- Ötztaler's first stretch: 30 552 m in 1 946.8 s of video, the camera at **56 km/h**. A rider at 25 km/h plays it at rate **0.44**: a 30 fps video gives 13 new pictures a second, each held 4 or 5 refreshes at 60 Hz (9 at 120 Hz), in an uneven pattern: a regular stutter, even with a perfect time line.
- The Van Gestel bike videos (camera 19–21 km/h, 30 fps) play near rate 1 and stutter less; driving videos (Amalfi 29 km/h at 59.94 fps is the exception) are the worst case.
- In Low Power Mode WebKit's frames run at 30 Hz ([debugging](../agents/debugging.md)): check before judging any smoothness.

## What a smoothed line gives (prototype)

`smooth.mjs`: the GPX resampled every 1 m over its own arc length, x and y smoothed with a Gaussian of σ 6 m, the elevation with σ 25 m, written at full precision. Then the same camera:

| | GPX as it is | smoothed |
|---|---|---|
| Eye vertical speed jump > 0.01 m/s, 8 m/s | 2.8 % of frames | **0.0 %** |
| same, 14 m/s | 4.8 % | **0.1 %** |
| Elevation 2nd difference p90 | 0.10 m | **0.00 m** |
| Yaw acceleration p99, 8 m/s | 10.4 °/s² | **4.2 °/s²** |
| Yaw acceleration p99, 14 m/s | 29.7 °/s² | **8.8 °/s²** |
| Offset from the GPX | – | p99 0.99 m, max 4.6 m (hairpins, the out-and-back at km 81.5) |

What remains of the yaw acceleration is the real curvature of hairpins, without spikes.

## Proposals

Each is its own step, to be decided by the maintainer. Rule 4 (headless first): A, B and C are pure functions of the track and can be tested without a GUI.

**A. A smooth centre line for the view, in `@ridrs/road-view` (or `@ridrs/ride`).** Built once per route: resampled every 1 m, x/y smoothed over the raw arc length (σ ≈ 5–8 m, kept as a function of the raw distance, so physics, recording and FIT keep their distance), the elevation smoothed (σ ≈ 20–30 m). The tangent and the right vector come from the smoothed line, not from chords. A curve library (for example a centripetal Catmull-Rom) is an alternative to the Gaussian; under rule 2 either needs an ADR. Open question for the maintainer: should the physics' gradient come from the same smoothed elevation, so what one sees and what one feels agree? It changes physics results, so replay must take the track it was ridden on.

**B. A camera that drives, not samples.** Eye on the smoothed line; heading from the smoothed tangent a little ahead, filtered in the distance domain (frame-rate independent, rule 10); pitch from the smoothed elevation over ~30 m; optional slight roll with curvature. Goal metric: yaw acceleration without spikes, eye jump 0 %.

**C. Sections on the route's grid, built ahead.** Sections at multiples of 1–2 m from the route's start (no pop at a rebuild), denser in tight curves; the next window built before it is needed (idle time, or in pieces over frames), so no frame pays for it.

**D. Video cadence.** In order of effort:
1. Elevation precision in video2gpx: `route-elevation` writes `.2f` or more (cheap, helps every consumer, but A is still needed for imported GPX).
2. Frame blending: show the mix of the two frames around the video time, weighted by its fraction. Removes the 4/5 pattern, costs some sharpness (a motion-blur look); needs presenting by Metal instead of `AVSampleBufferDisplayLayer` (the fallback ADR 0144 names).
3. Motion-compensated interpolation: VideoToolbox's frame processing (frame-rate conversion / low-latency frame interpolation, macOS 15.4+/26) turns 30 fps at rate 0.44 into real in-between pictures. That is what makes it look like a real road video, and the step the video-streaming plan left for last.
4. Adaptive Sync (`feat/adaptive-sync`) helps only where the rate is near 1; it does not fix rate 0.44.

## Not checked

- Nothing was looked at on the Mac: the maintainer starts `tauri dev`. The video stutter is derived from the layer's design and the stretch's numbers, not filmed or measured with the layer's frame counter (which counts frames, not intervals).
- The Ötztaler stretches' videos are not on this machine; their frame rate (30 fps) is assumed.
- Only one route was measured; every `route-elevation` GPX shares causes 1 and 2.
