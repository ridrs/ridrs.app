<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# video2gpx: A Track for a Video Without GPS

## What Riders Get

In Export, “Straße und Film prüfen” previews the complete road across camera cuts. “Scenic-Auftrag zuordnen” attaches a matching job to an existing local project. Review every transition and complete the Scenic checklist to save the [new ZIP](../decisions/0226-video2gpx-continuous-road.md). Upload it in Scenic admin and download the [video route](video-routes.md) in ridrs. The same upload still takes the separate JSON for a classic ride. See the [manual check](../testing/manual-checks/video2gpx-continuous.md).

Most ride videos have no GPS: a YouTube ride, a helmet camera, a motorcycle tour. Without a track there is no gradient, no map and no distance, so the trainer cannot follow the road.

**video2gpx** is a desktop app (beta, macOS, also runs on Linux). It turns such a video into a **GPX file whose timestamps are the video's time**, with an elevation profile. It can also export an Incyclist package that ridrs rides as a [video route](video-routes.md) ([ADR 0090](../decisions/0090-own-video-packages-picked-in-rust.md)).

Its interface is in German. It runs locally and offline. Only the map tiles, the place search and the optional map download use the network, and each only on the user's click.

## Why It Is Hard

Only two things are available:
- the motion in the picture;
- the OpenStreetMap road network.

Neither is easy to use:
- **The scale is unknown.** For a random video the camera's focal length and its height above the road are unknown. Motion alone gives turning angles and distances only up to a factor.
- **Many roads look alike.** A curve–straight–curve pattern fits many roads. Matching such signatures against OSM was the first idea, and it failed: the proof of concept was negative.
- **Videos are messy.** Scene cuts, darkness, standstills, traffic ahead, a sun flash taken for a cut, a motorcycle leaning into a bend.
- **No AI.** The method has to be classical, and it has to run on a laptop.

## How It Works

The pipeline (`rsm.pipeline`, Python, bundled into the app) works in steps ([HISTORY.md](../../apps/video2gpx/docs/HISTORY.md)):

1. **Motion from the picture.** Frame-pair Lucas–Kanade optical flow on a trapezoid of road, with a ground-plane flow model, gives the turning rate and the relative speed per frame pair. Points near the horizon move almost only by rotation; a rotation-only fit on them gives a cleaner heading, especially for motorcycles.
2. **Tracks.** The motion becomes continuous pieces of heading over distance, on a 4 m grid. Cuts, darkness and standstills split them.
3. **Scanning the unknown scale.** The pipeline scans the focal scale and the distance scale in two dimensions and keeps the calibration that explains the motion best.
4. **A dense hidden Markov model over the road network.** Each step of the track is matched to OSM road edges. Heading, curvature and distance drive the costs, with priors for road class, hints and U-turns. This was the breakthrough of the research: fed with the video's own motion, it found the correct edges for 99.9 % of one route and 99.5 % of another.
5. **Refinement.** Anchors at curves set per-segment scale factors, and an RTS smoother aligns the timing. A local pass adds the residential streets that the coarse search map lacks.
6. **Decoys.** The same track is matched against deliberately wrong regions. A route that wins against its decoys is reported as *confident*; otherwise as *uncertain* or *no route*.
7. **Elevation.** The heights come from regional elevation models (for example IGN RGE ALTI in France) with a robust road-height estimator, and from the laser scanned road terrace where one is available. They do not come from the noisy track.

The user can help where a video is hard:
- a search frame;
- start and end frames;
- a route hint as a corridor.

The **Analyse** stage shows why a weak stretch is weak:
- tracked points over the video;
- the video's curvature against the map's;
- rotation, speed, quality.

## Exporting to ridrs Scenic

For new runs the GPX and **Für ridrs Scenic speichern** use ten positions per second. The card displays the saved rate. Older runs retain their original samples until you rerun refinement and the following steps. Scenic accepts up to 144,001 points and 8 MB. The optional height profile supplies one height per position. The coverage check measures gaps in seconds.

## Checking the coast

Open an existing landscape in **3D Welt** and fly along the shore in **Freiflug**. The [coastal preview](../decisions/0245-video2gpx-coast.md) reduces height jumps where laser coverage ends. Flat low ground fades into wet gravel, steep banks show rock and shallow water lightens near shore. Beach width and water colour are visual estimates. The saved elevations and GPX are unchanged.

## Checking the distant landscape

For the [prepared five-minute preview](../testing/manual-checks/video2gpx-camera.md#distant-landscape), select **Fernlandschaft** in the LiDAR view. Compare the bare terrain, land cover, vegetation, buildings and windows from the same viewpoint. The [source map and building inspector](../decisions/0247-video2gpx-distant-landscape.md) in the local comparison distinguish mapped geometry, satellite colour support and estimates. Buildings and vegetation extend to the road. Use **Höhen** and **Dachformen** to inspect [survey evidence](../decisions/0248-video2gpx-roof-survey.md), modelled surfaces and held-out points. A level cap can mean the roof form is unresolved. The [roof comparison](../decisions/0249-video2gpx-roof-facets.md) links **Dachstufe**, **First** and **Flügel** to plan views of individual faces. Yellow points are reserved for testing. The regional spot heights and Microsoft estimates are comparison data only.

## Checking nearby streets

Build the landscape in **3D Welt**. Nearby OSM roads appear automatically wherever the LiDAR profiles support them. Rebuild an older landscape once to include side roads. Bridges, tunnels and unsupported sections can be absent.

## Checking the camera against the video

In **Einrichten**, enable **Genaue Kamerabahn berechnen** before starting. This optional [seventh step](../decisions/0278-video2gpx-camera-step.md) analyses the full recording. It uses local elevation data when available. It can take much longer than matching the road. The default is off.

Open **Werkzeuge → Genaue Kamerabahn** to check the pipeline startup and local elevation tiles. The camera step uses FFmpeg, ffprobe and the pipeline’s own OpenCV, NumPy and SciPy libraries. It needs no trained weights or extra program. Tile counts describe local storage. If coverage is incomplete, the solver uses relative heights.

Expand **Speicherorte anzeigen** to copy the bundled executable or external Python and pipeline paths. The view also shows the running project or the last one opened. Keep its original video, road map, project directory and runtime in place throughout a run. Long videos can use several GB for temporary tracks in `out/camera.pending`. After a disk space error, free space and resume from step 7. The camera step rebuilds those tracks from the beginning. In developer mode the virtual environment may depend on a Python installation outside the project.

In **Berechnung**, check **Genaue Kamerabahn** after **Verfeinerung**. Step 8 writes the result and GPX from the same fitted line. The modelled road supplies positions outside the matched camera intervals. After a manual route change, rerun from step 7 to fit the new route.

In **3D Welt**, choose **Route**, **Freiflug** or **Mit Video**. The first-five-minutes option controls the extent of the landscape. It leaves the calculation and GPX unchanged. Use **Fahrlinie aus Video** in free flight to inspect the fitted path against the mapped road.

See the [camera setup](../../apps/video2gpx/research/route-shape-matching/PIPELINE_CLI.md#refined-camera-path) and the [projection checks](../testing/manual-checks/video2gpx-camera.md).

## Checking elevation

Where laser terrain is available, the profile follows the [terrace the road lies on](../decisions/0279-video2gpx-terrace-profile.md). Bridges, tunnels and gaps in the laser data take their grade from the 3D road axis or the regular terrain model and join the measured heights without a step. The elevation view names the method at each position and shows the share of the terrace. Spanish routes keep the earlier method.

Where [local Campania road axes](../../apps/video2gpx/docs/ELEVATION_STRATEGY.md#local-road-axes-in-campania) are installed, the elevation view shows where the calculation used them and marks short interpolations. The calculated grades and exported heights include this source. The 3D road axis supplies the grade where the laser terrain has a gap, and the heights where there is no laser terrain. Video2GPX ignores road elevations on segments steeper than 20% in either direction and checks grades above 10% against the surrounding road. Where LiDAR supports a continuous correction, the tooltip shows “LiDAR · unplausible Achsensteigung”. GPX heights are for comparison only.

When [local terrain and structure data](../../apps/video2gpx/docs/ELEVATION_STRATEGY.md#checking-the-road-level) are available, Video2GPX checks the height of a connected road against nearby LiDAR samples. Toggle the road, terrain and anchor curves to compare them. Use “Jetzt prüfen” for the most consequential outstanding uncertainty. The tool highlights the conflict, zooms the charts and seeks the video. The confidence strip shows low, medium and high support. Where rotation data are available, “Videorotation” compares the expected grade change with two camera estimates. A disagreement can be flagged even when the original height is retained.

Video2GPX applies supported corrections during calculation and export. You can ride the result without opening the [conflict editor](../../apps/video2gpx/docs/ELEVATION_STRATEGY.md#resolving-disagreements). Only decisions below 75 points appear in **Zu prüfen**, starting with the lowest confidence. This index describes the choice between profiles. The strip below the chart describes local measurement support.

Where road and terrain data are available, Video2GPX checks unresolved grades again with [LiDAR cross sections](../../apps/video2gpx/docs/ELEVATION_STRATEGY.md#second-pass-road-cross-sections). It can follow the grade between more reliable endpoints or confirm a nearly level road beside the mapped route. A supported correction appears as **LiDAR-Querprofile** under **Alle Stellen anzeigen**. It needs no confirmation.

Choose **Jetzt prüfen** to compare the existing line with the alternative. Keep the original, accept the alternative or use manual anchors. The next uncertain case opens after a decision. A preview is temporary. To inspect or override an automatic choice, open **Messdaten und Vergleich** and enable **Alle Stellen anzeigen**. Resetting an edit restores the current calculated profile.

Under **Ergebnis → Höhe**, the elevation and grade charts share a distance axis. The comparison GPX and the confidence strip are visible by default when available. Use the controls above the profile to compare the uncorrected 3D road axis or the LiDAR anchor line on both charts. Hover to see the local method and confidence. Open **Messdaten und Vergleich** for raw samples and source weights. Zoom or point at either chart to compare the same stretch. Click to seek the video. The grade is the change in height over 50 m as a percentage, positive uphill and negative downhill.

At a short mapped bridge the calculator can keep the approach level and start a climb at the exit, or preserve an incline across the deck. It needs regional terrain data near both ends. Where the ground is too uncertain, the regular profile stays in place. Open **Ergebnis → Höhe** to refresh an older profile before exporting again ([ADR 0188](../decisions/0188-video2gpx-bridge-grades.md)).

On steep banks the calculator checks whether a sudden ramp is supported by the available terrain data. It can give more weight to the surface profile (P13) if the regional grid appears to follow the hillside. Hover over the chart to see the mix of the two models under **Verfahren**. The grade chart still shows the 50 m grade ([ADR 0189](../decisions/0189-video2gpx-adaptive-elevation.md)).

When the GPX route hint has elevations, **Vergleichs-GPX** adds a dashed purple line to both charts and to the overview timeline. Each chart's tooltip gives the heights and grades at the selected position. The comparison can appear before local terrain data are available. Where the hint has no usable height or lies more than 50 m away, the comparison has a gap. The comparison leaves the exported heights unchanged ([ADR 0187](../decisions/0187-video2gpx-reference-elevation.md)).

## Measured

Results as of 2026-11-12. The research notebook has every number.

| Video | Kind | Result |
|---|---|---|
| Pontaix–Chamaloc, blind test | bike | confident, 100 % correct road, along-track 9.6–13.9 m, cross-track 2.5 m |
| Roanne (Van Gestel, with GPS) | bike | 100 % correct road, along-track median 3.6 m, p90 8.6 m |
| Amalfi (YouTube, no GPS) | motorcycle | the right coast road, first against its decoys; 20–40 m along-track on straights, checked in Street View |
| Madone (YouTube, 4K HDR, 51 min) | motorcycle | needs a start frame, then confident (0.94) |

**Where the truth comes from.** Videos without GPS were checked against landmarks in the frames, geocoded and compared in Street View. On Menton, a timing study against landmarks brought the mean lateness at turns from 8.8 s to 2.7 s.

**Elevation.** The Incyclist export of Roanne gives 66 m of ascent against 67 m in the reference.

**Faster extraction.** The image extraction went from 341 s to 143 s for 10 minutes of video, with bit-identical data.

Of the Van Gestel tracks, only Pontaix's GPS is verified; the others are coarse and are not used for tuning.

**Open:** Madone still fails without hints. A roundabout passed straight still lags. On Lahntal the image odometry measures about a third of the real speed.

## Try It

```sh
cd apps/video2gpx
pnpm install
pnpm dev                 # the UI in a browser with a mocked Tauri layer and demo scenarios
pnpm tauri dev           # the real app with the Rust command layer and the pipeline
```

Setup, the Linux steps and the build: [video2gpx README](../../apps/video2gpx/README.md).

## Further

- [The documentation of video2gpx](../../apps/video2gpx/docs/README.md):
  - [DECISIONS.md](../../apps/video2gpx/docs/DECISIONS.md): every decision with its reason;
  - [HISTORY.md](../../apps/video2gpx/docs/HISTORY.md): the research arc;
  - [CONCEPT_test_strategy.md](../../apps/video2gpx/docs/CONCEPT_test_strategy.md);
  - [ELEVATION_STRATEGY.md](../../apps/video2gpx/docs/ELEVATION_STRATEGY.md).
- The research package and the pipeline contract: [route-shape-matching](../../apps/video2gpx/research/route-shape-matching/README.md), [PIPELINE_CLI.md](../../apps/video2gpx/research/route-shape-matching/PIPELINE_CLI.md).
- How ridrs rides the result: [video routes](video-routes.md).
