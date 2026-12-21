<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Amalfi Fusion 2

Offline producer for the [second landscape preview](../../../../docs/decisions/0244-video2gpx-fusion.md) in Video2GPX. This experiment targets the 20 intervals between 00:29 and 05:29. It assumes the original Amalfi lab layout on macOS and the route matching Python environment with NumPy, SciPy and OpenCV. Use only trusted inputs, including the native ray, rendering and classification libraries in the previous experiments.

## Inputs

- The existing local `hybrid-f5` experiment supplies the camera track, TSDF meshes, semantic masks, triangulated features, MoGe controls, ray and rendering libraries.
- The sibling `fusion-f5` supplies the refined terrain, measured ground, labels, original heights, classification library and first preview. The corresponding first fusion must also be installed in the same project in Video2GPX.
- Use the camera-path frame directory containing the matching `index.json` and triangulated point pairs. Keep the existing frame and mask paths accessible. The derived data, cached models and project files stay local.

## Run

From `apps/video2gpx`, set `LAB` to the absolute path of the existing Amalfi `szenenlabor/moge3-fusion` directory and `FRAMES` to the matching camera-path frame directory. Choose a fresh output name. The script refuses an existing directory.

```bash
scripts/heavy.sh bash research/fusion-2/rebuild.sh "$LAB/fusion-2-replay" "$FRAMES"
```

The first pass projects triangulated features into the earlier fusion and estimates a local displacement. A second visibility check uses the intermediate mesh in `initial/`. The final pass fits continuous low walls, attaches fence bottoms and slopes to the new boundaries and aligns material edges sharing a ground contact. The assumed wall thickness is 21.5 cm. Interpolated spans can close real gaps.

Inspect the `export` tables for road height, seam height errors, contradictory rays, all side surfaces and masonry alone. The wall check uses the fitted strips, so also review the separate two-view and held-out depth checks. The `parts` folder contains the new preview. To install into a project without an existing Fusion 2, run the following from the same app directory.

```bash
app=$PWD
(cd "$LAB/fusion-2-replay" && "$app/research/route-shape-matching/.venv/bin/python" -B "$app/research/fusion-2/install.py")
```

Follow the [manual camera checks](../../../../docs/testing/manual-checks/video2gpx-camera.md#continuous-fusion) to compare both revisions at identical poses. The original terrain, camera track and GPX stay unchanged.
