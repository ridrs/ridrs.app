<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0234: Fit the Video2GPX camera from the project video

Status: superseded by [ADR 0236](0236-video2gpx-visual-odometry.md).

## Context

The [imported camera](0233-video2gpx-camera-path.md) used a manually corrected time-to-station table and a previous solution as the starting point for the Amalfi F5 experiment. Another recording has neither. The camera can deviate from the mapped line, and the coordinate systems of short monocular reconstructions have independent origins, rotations and scales.

## Decision

Offer a separate, cancellable fit on a saved [landscape](0231-video2gpx-landscape.md). Sample the source at four frames per second using presentation timestamps. Split at edits and overlap adjacent windows. Use SegFormer B2 Cityscapes to mask traffic before matching and measure the road and sky. Use PyCOLMAP 4.2.1 (BSD-3-Clause) for sequential feature matching and incremental reconstruction. Its Python API gives us camera matrices, poses and tracks without parsing a database. Keep it and the existing Torch and Transformers stack in an external interpreter. The application ships no model weights. Run segmentation in a child process to isolate the OpenMP runtimes.

Break a model at a discontinuity in step length. Compare relative camera headings with mapped bends, rejecting ambiguous matches. Use the resulting station corrections to initialise the F5 adjustment and constrain it weakly. Solve for position and orientation per frame, scale per intact model section, vehicle parameters and a smooth road-centre correction. Use SciPy sparse least squares with relative motion, projected road margins, distant terrain against the sky, acceleration, jerk and lean. Update projections three times. The road-centre correction is internal to the fit. Long rides use overlapping, bounded solves.

## Consequences

The [CLI and setup](../../apps/video2gpx/research/route-shape-matching/PIPELINE_CLI.md#refined-camera-path) support automatic calculation and the original import. The cache keeps preview and full results separately. The preview, standard GPX and Incyclist export share the binding. The source GPX remains reproducible. Unsupported intervals use the modelled line or a labelled transition. Replayed sections are indexed only by video time.

This adaptation replaces the manual station corrections and the previous fitted start. A comparison with the research poses measures agreement, not absolute accuracy. The lens estimate, map, terrain, visibility of both road edges and a stable forward-facing camera all affect the result. A job may finish with partial coverage or reject the recording. Test the [camera checks](../testing/manual-checks/video2gpx-camera.md) across multiple routes before treating the estimates as calibrated.
