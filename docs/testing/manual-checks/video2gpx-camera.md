<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Video2GPX camera path

Use a development checkout with an [imported trajectory](../../../apps/video2gpx/research/route-shape-matching/PIPELINE_CLI.md#refined-camera-path) and the project video. The [headless scenario](../../../tests/features/video2gpx-camera.feature) checks position and cuts.

1. Open **3D Welt** on a saved landscape. Record the pose count and the time range. In **Freiflug**, toggle **Fahrlinie aus Video** and check the line against the road through a bend. The road and the light centre line must stay in place.
2. In **Mit Video**, compare the outline of the road and skyline with the film. On the Amalfi f5 segment, scrub across 192–196 s and 208–221 s. Record the transition labels, lateral jumps and any frames below the road.
3. Switch to the full landscape and play across 300 s. Check that the view rejoins the route without a sideways step. Compare the same bend in **Route** and in full screen.
4. Open a project without imported poses. Confirm that the comparison uses the route estimate and that a cut shows no position between its two shots.

## Automatic fit

1. Choose another video with a matched route and a saved five-minute landscape. With the [camera environment](../../../apps/video2gpx/research/route-shape-matching/PIPELINE_CLI.md#refined-camera-path) installed, select **F5-Kamerabahn berechnen**. Check progress, cancel during image analysis and verify that the previous view still works.
2. Run again. Check that completed blocks are reused, the label shows **F5 automatisch** and the comparison distinguishes visual support from transitions. Check a bend with oncoming traffic and a standstill.
3. Clear the five-minute checkbox. Build the full landscape and fit again. Compare both exports at the same video times, including after the first five minutes. Confirm that the original project GPX remains unchanged.
4. To compare with the manual Amalfi reference, use a separate copy of the project. Compare the station at 208 s, longitudinal acceleration at 192.75–194.2 s, and lateral alignment in the 209–221 s gap. Record the video, coverage, lens and terrain sources. A reference pose is an estimate.

## Local comparison on 2026-12-20

The original Amalfi video was decoded again for three overlapping windows starting at 173, 189 and 205 s. The fit used the existing matched route and five-minute landscape. The manual F5 poses were used only for the comparison. The fit returned 208 poses, including 192 with direct model support.

| Measure | Automatic | Manual F5 |
|---|---:|---:|
| Station at 208 s, original match 1,481.0 m | 1,507.0 m | 1,503.7 m |
| Peak absolute longitudinal acceleration, 192.75–194.2 s | 0.79 m/s² | 0.83 m/s² |
| Peak absolute longitudinal acceleration, 185–215 s | 0.81 m/s² | 0.89 m/s² |

Use the horizontal distance between consecutive poses divided by their actual time interval for speed. Difference successive speeds at interval midpoints for acceleration. From 180 to 220 s the median absolute displacement perpendicular to the manual trajectory was 0.55 m. The 90th percentile was 1.33 m. These values describe one excerpt, with no independent GPS reference.

A separate 36 s clip of the reverse drive ran through the CLI from video to saved preview. It returned 144 poses, including 101 with direct model support. No reference trajectory was available for that clip.

## Individual source frames

1. After an automatic fit, select **Einzelbilder präzisieren**. Check the original frame count, the separate count with local support only, and the control point comparison at the displayed tracking resolution. Stop once and ensure the previous result is still available.
2. Scrub through a bend in **Mit Video**. Check a moving vehicle, a transition, the last frame and both sides of a cut. Confirm that the distance slider and GPX continue to use F5. Reopen the project and check that the refined playback returns.
3. Inspect the [frame archive](../../../apps/video2gpx/research/route-shape-matching/PIPELINE_CLI.md#individual-source-frames). Check increasing presentation timestamps, proper rotations, NaNs for missing matches and the pinhole matrix at source resolution. End-of-clip poses beyond the last F5 sample need the local status.
4. Compare the same control observations before and after the frame pass. Count observations within one tracking pixel on intervals with valid triangulation, including fallback poses there. Report how many source frames lacked support separately. Check a distant feature and a nearby surface against independently measured geometry before using the output for texturing.

### Frame comparison on 2026-12-20

The baseline interpolates F5 centres linearly and rotations by spherical interpolation. The frame pass uses the same endpoints. The table counts observations on separate control tiles within one tracking pixel, including rejected estimates at their fallback positions on triangulable intervals. These controls also gate acceptance. They measure local agreement with tracked features. They do not establish absolute pose accuracy.

| Clip | Tracking resolution | Control observations | Baseline | Frame pass | Additional wall time |
| --- | --- | ---: | ---: | ---: | ---: |
| Amalfi, first 300 s | 1280 × 720 | 3,543,971 | 62.2% | 95.3% | 133.6 s |
| Reverse drive, 36 s | 854 × 480 | 243,727 | 70.2% | 92.3% | 8.4 s |

Both timings exclude the initial F5 reconstruction. The Amalfi run used an existing fit without cached semantic masks for the frame pass. The reverse clip used a new automatic fit. Different resolutions and scenes preclude a direct comparison between runs.

| Clip | Source frames | F5 anchors | Tracked | Local only | Interpolated | Unmatched |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Amalfi | 17,982 | 1,074 | 14,917 | 153 | 100 | 1,738 |
| Reverse drive | 2,158 | 100 | 1,373 | 361 | 324 | 0 |

All unmatched Amalfi frames preceded the first match at 28.996 s. The archived timestamps agreed with ffprobe packet presentation times to within one microsecond. The headless playback lookup returned the archived centre for all 18,402 available poses, including the first and final frames of each matched segment.
