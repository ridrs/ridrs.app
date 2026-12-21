<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Video2GPX camera path

Use a development checkout with an [imported trajectory](../../../apps/video2gpx/research/route-shape-matching/PIPELINE_CLI.md#refined-camera-path) and the project video. The [headless scenario](../../../tests/features/video2gpx-camera.feature) checks position and cuts.

1. Open **3D Welt** on a saved landscape. Record the pose count and the time range. In **Freiflug**, toggle **Fahrlinie aus Video** and check the line against the road through a bend. The road and the light centre line must stay in place.
2. In **Mit Video**, compare the outline of the road and skyline with the film. On the Amalfi f5 segment, scrub across 192–196 s and 208–221 s. Record the transition labels, lateral jumps and any frames below the road.
3. Switch to the full landscape and play across 300 s. Check that the view rejoins the route without a sideways step. Compare the same bend in **Route** and in full screen.
4. Open a project without imported poses. Confirm that the comparison uses the route estimate and that a cut shows no position between its two shots.

## Automatic fit

1. Choose a matched video with a saved five-minute landscape and no previous fit. Use the standard pipeline environment with FFmpeg. Select **Kamerabahn berechnen**. Check progress for tracking, world registration and individual frames. Confirm the label shows **Bildspuren**. No second step is needed.
2. Run again, cancel during image analysis and reopen the project. Verify that the previous trajectory and frame archive still load. Compare a bend with oncoming traffic, a stop and an edit.
3. Clear the five-minute checkbox. Build the full landscape and fit again. Compare both exports at the same video times, including after the first five minutes. Confirm that the original project GPX remains unchanged.
4. To compare with the manual Amalfi reference, inspect the station at 208 s and the position and orientation between 180 and 220 s. Record the video, coverage, lens and terrain sources. A reference pose is an estimate.

## Earlier F5 comparison on 2026-12-20

The original Amalfi video was decoded again for three overlapping windows starting at 173, 189 and 205 s. The fit used the existing matched route and five-minute landscape. The manual F5 poses were used only for the comparison. The fit returned 208 poses, including 192 with direct model support.

| Measure | Automatic | Manual F5 |
|---|---:|---:|
| Station at 208 s, original match 1,481.0 m | 1,507.0 m | 1,503.7 m |
| Peak absolute longitudinal acceleration, 192.75–194.2 s | 0.79 m/s² | 0.83 m/s² |
| Peak absolute longitudinal acceleration, 185–215 s | 0.81 m/s² | 0.89 m/s² |

Use the horizontal distance between consecutive poses divided by their actual time interval for speed. Difference successive speeds at interval midpoints for acceleration. From 180 to 220 s the median absolute displacement perpendicular to the manual trajectory was 0.55 m. The 90th percentile was 1.33 m. These values describe one excerpt, with no independent GPS reference.

A separate 36 s clip of the reverse drive ran through the CLI from video to saved preview. It returned 144 poses, including 101 with direct model support. No reference trajectory was available for that clip.

## Individual source frames

1. For imported or older fits, select **Einzelbilder präzisieren**. An automatic run includes this check. Check the original frame count, the separate count with local support only, and the control point comparison at the displayed tracking resolution. Stop once and ensure the previous result is still available.
2. Scrub through a bend in **Mit Video**. Check a moving vehicle, a transition, the last frame and both sides of a cut. Confirm that the distance slider and GPX continue to use the registered path. Reopen the project and check that the refined playback returns.
3. Inspect the [frame archive](../../../apps/video2gpx/research/route-shape-matching/PIPELINE_CLI.md#individual-source-frames). Check increasing presentation timestamps, proper rotations, NaNs for missing matches and the pinhole matrix at source resolution. End-of-clip poses beyond the last anchor need the local status.
4. Compare the same control observations before and after the frame pass. Count observations within one tracking pixel on intervals with valid triangulation, including fallback poses there. Report how many source frames lacked support separately. Check a distant feature and a nearby surface against independently measured geometry before using the output for texturing.

### Earlier F5 frame comparison on 2026-12-20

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

## Visual odometry comparison on 2026-12-20

Start with the same matched project, video and landscape for both algorithms. Retain the old archive before running the [new solver](../../../apps/video2gpx/research/route-shape-matching/PIPELINE_CLI.md#refined-camera-path). From the pipeline directory, run the [paired comparison](../../../apps/video2gpx/research/route-shape-matching/tools/compare_camera_frames.py) with the two directories that contain the archive indexes.

```sh
python -m tools.compare_camera_frames "$VIDEO" "$OLD_DIR" "$NEW_DIR"
```

This replays common control tracks with matching first pixels and endpoints, using each archive's own 3D points and calibration. Exclude the two endpoint images when measuring prediction error. Report the percentage within one tracking pixel on this shared subset, including fallbacks. Coverage of interpolated and unmatched frames is reported separately. Both algorithms use control errors to accept poses, so this is a local consistency check on visible features.

| Common observations | Count | Earlier F5 within 1 px | Visual odometry within 1 px | Median error, old → new | p90 error, old → new |
| --- | ---: | ---: | ---: | ---: | ---: |
| Amalfi, 1280 × 720 | 3,450,204 | 95.37% | 96.13% | 0.196 → 0.147 px | 0.656 → 0.528 px |
| Reverse drive, 854 × 480 | 227,121 | 93.23% | 95.83% | 0.249 → 0.173 px | 0.812 → 0.501 px |

The earlier comparison uses the archived F5 frame runs above. The paired evaluation includes shared tracks in the terminal partial interval. The in-app percentages use each method's own controls between regular anchors and can differ.

To check projection beyond a landmark's two reconstruction views, run the archived three-view check.

```sh
python -m tools.compare_camera_frames --next-view "$OLD_DIR" "$NEW_DIR"
```

For adjacent intervals A–B and B–C, link control tracks at B within 0.75 pixels. Require agreement of the observed endpoints in both archives. Project the 3D point reconstructed from A and B into C using the pose at C. Compare against the observed pixel at C. The third view was excluded from the two-view triangulation. Its pose still uses other features in the video. Nearby features can be confused at B, and points that disappear before C cannot be checked.

| Recording | Linked observations | Median error, old → new | p90 error, old → new | Within 1 px, old → new |
| --- | ---: | ---: | ---: | ---: |
| Amalfi | 26,318 | 1.606 → 0.888 px | 4.443 → 1.996 px | 29.23% → 56.78% |
| Reverse drive | 1,180 | 3.257 → 0.921 px | 7.011 → 2.067 px | 9.07% → 54.92% |

| Recording | Source frames | Direct anchors | Tracked | Local only | Interpolated | Unmatched |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Amalfi, first 300 s | 17,982 | 1,054 | 14,676 | 362 | 152 | 1,738 |
| Reverse drive, 36 s | 2,158 | 117 | 1,566 | 310 | 165 | 0 |

All missing frames preceded the first Amalfi match at 28.996 s. The playback lookup reproduced the archived position and orientation for all 18,402 matched frames. Source timestamps agreed with ffprobe to within one microsecond.

For a separate world check, compare all 1,083 common Amalfi anchor times from 29.012 to 299.516 s against the manually adjusted experimental F5 fit. Interpolate the horizontal centre at each reference time, project the difference onto the normal to the reference trajectory for lateral error and take the rotation angle to the nearest sample for orientation. The reference shares the earlier algorithm's assumptions. This is a development comparison on the same road used to adjust the parameters. It cannot establish absolute accuracy or generalisation to other cameras.

| Difference from manual reference | Earlier automatic F5 median / p90 | Visual odometry median / p90 |
| --- | ---: | ---: |
| Horizontal position | 1.78 / 3.53 m | 1.34 / 2.68 m |
| Station | 1.71 / 3.54 m | 1.14 / 2.34 m |
| Lateral position | 0.29 / 0.92 m | 0.50 / 1.09 m |
| Orientation | 0.89 / 2.00° | 1.35 / 2.75° |

At 208 s, the station was 1,502.99 m against 1,503.72 m in the manual reference and 1,506.80 m in the earlier automatic fit. Check lateral alignment and camera angles against independent geometry before texturing a surface.

On the reverse clip the camera stage including frame localisation took about 160 s for a fresh F5 run and 9.9 s with visual odometry. The respective user plus system CPU times were 288 s and 22 s. No precomputed path or segmentation was used to initialise either run. These are individual local runs with different background load. The 300 s Amalfi pass took 155 s with other tests running. No complete cold F5 time was measured for this longer example.

## Variant A in the 3D world

Use a project with an installed [reconstruction](../../decisions/0237-video2gpx-hybrid.md). The [headless scenarios](../../../tests/features/video2gpx-hybrid.feature) check the index, decoding and out-of-order transfers.

1. Select **Mit Video** and **Variante A** on the Amalfi project. Check 00:29 and 05:29, and play across 00:44 and 04:59. Record missing surfaces, jumps or late transfers.
2. Seek rapidly between 00:50, 00:54.75, 00:57.25 and 04:05. Alternate between **LiDAR mit Straße** and **Variante A**. Record the displayed interval, time and camera alignment for each view.
3. Switch to **Freiflug** and move sideways through a few metres. Look for an extra wall in front of the facade. Verify **Route** keeps **Variante A** and that a project without a reconstruction keeps its original controls.

## Nearby streets

Build the first five minutes of Amalfi. In **Freiflug**, look down at the terraces near the start. Toggle **Weitere OSM-Straßen** in both windowed and full-screen views. Record the same view twice and check that the camera and the light route axis stay put. Check for floating pavement or terrain covering the extra streets. Repeat with a landscape without laser coverage and confirm that the toggle is absent.

### Repeatable comparisons

Use the [Vietri views](../../../apps/video2gpx/scripts/vietri-views.json) on the first five minutes and the [Amalfi views](../../../apps/video2gpx/scripts/amalfi-views.json) on the entire ride. For another project set the camera in its own local frame. Coordinates are metres east, up and south from the route origin. Yaw and pitch are in radians, with zero looking north, positive yaw turning east and negative pitch looking down.

From `apps/video2gpx` with Google Chrome installed, set `OUT` to the finished project's `out` folder. Build the landscape in the app first. Keep both runs on the same JSON snapshot.

```sh
pnpm build:world
node scripts/world-check.mjs "$OUT/world/landscape-first-five.json" /tmp/vietri-off scripts/vietri-views.json --without-streets
node scripts/world-check.mjs "$OUT/world/landscape-first-five.json" /tmp/vietri-on scripts/vietri-views.json
node scripts/world-check.mjs "$OUT/world/landscape.json" /tmp/amalfi-on scripts/amalfi-views.json
```

The [check](../../../apps/video2gpx/scripts/world-check.mjs) renders one 960 × 600 JPEG per pose after Godot finishes loading the scene. Compare matching filenames. Inspect the inner shoulder in `vicolo`, the terrace between parallel roads in `tornante`, the road edge in `ground` and the longitudinal grade in `slope`. The output includes `cameras.json` and `streets.json`. Check that the enabled snapshot contains runs. A missing pavement hit at a street station or a folded footprint fails the check. Grades are ratios. Compare the station grade with `maxStripGrade` on the rendered mesh. `maxStripGradeChange` is the largest absolute difference of successive strip grades within one run. Edge residuals compare nominal edges to the lifted laser grid before the terrain cut. The optional bank error is the 90th percentile of absolute vertical differences in metres between the final terrain triangles and the source rails outside other pavements. Both diagnostics describe consistency with the input and cannot establish survey accuracy.

Inspect `overlapM2` in `streets.json`. The two ride values are projected intersections with the extra roads, first for pavement and then with both shoulders included. `betweenStreets` sums pairwise pavement intersections among the extra roads, including junctions. `largest` identifies the top five pairs by their zero-based indices in that snapshot’s `streets` array. Use the `sp183` pose to check for parallel streets sharing the same terrace. Indices can change between builds.

### Checking the height fit

From `apps/video2gpx/research/route-shape-matching`, point `DEM` to the same local elevation cache used by the app. The [midpoint check](../../../apps/video2gpx/research/route-shape-matching/tools/check_street_profiles.py) rebuilds the street profiles before the common vertical correction. It verifies the plan axes against the saved landscape and samples the original LiDAR raster halfway between successive stations within each run.

```sh
.venv/bin/python -m tools.check_street_profiles --out "$OUT" --dem-dir "$DEM" --first-five
.venv/bin/python -m tools.check_street_profiles --out "$OUT" --dem-dir "$DEM"
```

Compare the number of samples and missing measurements alongside the absolute height errors in metres. The largest error includes its local east/south position for inspection. These samples share the source raster with the profile fit. They cannot validate absolute elevation or prove which road a terrace belongs to.

Run the [profile tests](../../../apps/video2gpx/research/route-shape-matching/tests/test_world_streets.py) in the route matching environment and the [mesh scenarios](../../../tests/features/video2gpx-streets.feature) in the root suite. Keep any external reference photos separate from project data, camera presets and test fixtures.

## Continuous fusion

1. Choose **Mit Video** and **Fusion** in **3D Welt** on the prepared Amalfi project. At 00:54.75 switch between **Variante A**, **Fusion** and **LiDAR mit Straße**. Record any jump in camera or time.
2. Follow the deck and both parapets around 01:14 and inspect the road at 05:00.10. Check the right wall at 04:30.25 in **Freiflug**. Look for an extra pavement, clipping, detached bases and missing road edges.
3. Scrub across the entire 00:29–05:29 range. Play across 00:44 and check that the fusion keeps the same scene. A project with only Variant A must keep the original controls.
4. With both revisions present, alternate between **Fusion** and **Fusion 2** at 02:45 and 03:41. Inspect the low wall on the outside of the bend. Switch to **Freiflug**, move sideways and compare again. The camera must remain still.
5. Check that removing the second preview from a test fixture leaves **Fusion** and **Variante A** usable. A mismatched second manifest must leave the first one readable.
6. In each of **Route**, **Freiflug** and **Mit Video**, cycle through all four choices under **Bearbeitungsstand**. Check the same pose, the same video time when paused and the selected stage after switching views. Repeat in full screen. Move the route slider to the end and check the last interval of **Variante A**.

## Coastline

Use the same two Amalfi JSON snapshots throughout. From `apps/video2gpx` set `OUT` to the project's `out` folder. Capture a baseline before changing the terrain or shader. Repeat the three commands with `RUN=after` following each change.

```sh
RUN=before
pnpm build:world
node scripts/world-check.mjs "$OUT/world/landscape-first-five.json" "build/$RUN-2" scripts/coast-vietri.json
node scripts/world-check.mjs "$OUT/world/landscape.json" "build/$RUN-8" scripts/coast-amalfi.json
```

Generate the [comparison](../../../apps/video2gpx/scripts/coast-check.mjs) and open `build/coast/index.html` in the built-in browser. To use a local URL, serve only that folder with `python3 -m http.server 1473 --bind 127.0.0.1 --directory build/coast` and open `http://127.0.0.1:1473/`.

```sh
node scripts/coast-check.mjs build/before-2 build/after-2 build/before-8 build/after-8 build/coast
```

Slide between the two Godot renders. The script checks the camera poses against the [2 m](../../../apps/video2gpx/scripts/coast-vietri.json) and [8 m](../../../apps/video2gpx/scripts/coast-amalfi.json) presets. Open **Google Earth** for a wider view towards each shore. Compare the order of headlands, coves and beach arcs. The viewpoints are approximate. Record any repeated columns at **Felsbuchten**, any lost offshore rocks at **Bucht**, any abrupt colour change at **Kiesstrand** and the shape of the harbour at **Hafen**. Check [both scenarios](../../../tests/features/video2gpx-coast.feature) and repeat after any correction. Keep renders and project data local.

## Distant landscape

Use the Vietri video project with a saved first-five landscape and matching horizon, the southern Italy OSM PBF, the Vietri and Cetara [DBGT archives](https://sit.regione.campania.it/carta-tecnica-regionale) and the matching 512 × 288 Cityscapes camera mask blocks. The converter reads [land cover](https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N39E012_Map.tif) and [RGBNIR](https://esa-worldcover-s2.s3.eu-central-1.amazonaws.com/rgbnir/2021/N40/ESA_WorldCover_10m_2021_v200_N40E014_S2RGBNIR.tif) locally. Set LAND and RGB to those GeoTIFFs or aligned full-resolution crops covering 14.69–14.75 E and 40.65–40.69 N. Use the pipeline environment with the pinned development dependencies and Pyogrio. Start in apps/video2gpx.

For the [roof survey](../../decisions/0248-video2gpx-roof-survey.md), place the three original [PST-A](https://sim.mase.gov.it/pst/) archives dtm_2x2.zip, dsm_first_2x2.zip and dsm_last_2x2.zip in work/distance/lidar. Select Campania contract 140, tiles C40681470, C40681472, C40681474, C40661468, C40661470, C40661472, C40661474, C40641468 and C40641470 with suffix _0202. Extract the four Vietri CTR 2020 sheets 467091–467094 in separate subdirectories there, including POI.shp and its sidecars. Use the Italy row for 122010100 in the [Microsoft index](https://minedbuildings.z5.web.core.windows.net/global-buildings/dataset-links.csv) for 122010100.gz. The reference run used the 2026-02-03 directory uploaded on 2026-02-23. Use a fresh destination for both runs. The [multiple roof planes](../../decisions/0249-video2gpx-roof-facets.md) use the same local inputs as the baseline.

```sh
pnpm build:world
R=research/route-shape-matching
D="$R/work/distance"
(
  cd "$R" || exit 1
  .venv/bin/python -m pytest -q tests/test_scenery.py tests/test_roof_survey.py tests/test_world*.py
  set -- --project "$PROJECT" --osm "$PBF" --land "$LAND" --rgb "$RGB" --dbgt "$DBGT/65157.zip" "$DBGT/65041.zip" --masks "$MASKS" --lidar work/distance/lidar
  .venv/bin/python -m tools.scenery "$@" --dest work/distance/baseline --single-roof
  .venv/bin/python -m tools.scenery "$@" --dest work/distance/facets --activate
)
node scripts/world-check.mjs "$D/baseline/preview.json" "$D/baseline/review/4" scripts/distance-vietri.json
cp "$D/baseline/review/4/streets.json" "$D/baseline/review/streets.json"
node scripts/world-check.mjs "$D/facets/preview.json" "$D/facets/review" scripts/distance-vietri.json --scenery
(
  cd "$R" || exit 1
  set -- --lidar work/distance/lidar --reference work/distance/lidar/122010100.gz
  .venv/bin/python -m tools.roof_check "$@" --dest work/distance/baseline
  .venv/bin/python -m tools.roof_check "$@" --dest work/distance/facets --previous work/distance/baseline
)
node scripts/scenery-check.mjs "$D/facets" "$D/baseline/review"
```

Open facets/review/index.html locally. Slide across the front wing in **Dachstufe**, the shared ridge in **First** and the sloped wing in **Flügel**. Compare their selected footprint, plane heights and reserved points underneath. Check the three regressions and the differences between previousMAE and meshMAE in buildings.csv. Inspect folds.csv for the other four block rotations. In validation.json compare the fixed 159 matches across grades, area and overlap, then compare the external and surface results under calibration. The experimental offset must stay out of the preview. Compare both riding views, roofs, slopes, town, fields and coast. Drag between stages 0 and 4, then 1 and 2, then 3 and 4. Check for floating houses, missing courtyards, trees in water and windows facing inward. Select the gable, hip, level roof and large disagreement examples. Compare green model ticks with reserved orange points. Open buildings.csv to check assignment, support, estimated rise, distance to route and external differences. Check controls.csv against CTR point elevations. Use validation.json for source hashes, coverage and mean absolute errors by area (below 100, 100 to below 300, at least 300 square metres) and terrain grade (below 15%, 15 to below 35%, at least 35%). Inspect individual roofs on the colour support map. Compare the retained count to the candidate count, the per-source summary in evidence.json and the skipped indices in review/streets.json. Repeat conversion and compare the bytes of scenery-first-five.json. Use Google Earth for visual checks of the overall settlement pattern only.

The optional activation flag puts a project-specific overlay in the worktree camera cache. Reopen **3D Welt** in this worktree with the local Python pipeline, select the first five minutes and switch **Fernlandschaft** in the LiDAR view. Verify that stage changes keep the camera fixed. Check that the full landscape remains independent. Keep all data products local.
