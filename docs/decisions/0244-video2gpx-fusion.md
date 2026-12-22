<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0244: Preview a continuous road and terrain fusion in Video2GPX

Status: superseded by [ADR 0256](0256-video2gpx-camera-step.md).

## Context

The [reconstruction preview](0237-video2gpx-hybrid.md) captures local pavement, banks and retaining walls. It misses distant terrain and areas hidden by vehicles. Some sections disagree in the overlap. Drawing two road surfaces together would make their visibility depend on the camera.

## Decision

Use the original Godot terrain triangles as the starting point for an offline experiment. Split shared edges near the route and displace the existing road using robust local TSDF observations. Keep the deck and ground beneath bridges separate. Recess banks behind supported wall faces. Include observed near-ground surfaces and locally fitted parapets. Keep the original camera clock for the comparison and leave route export unchanged.

Load the resulting static landscape in the same Godot frame as the [landscape preview](0232-video2gpx-landscape-preview.md). Use a separate project directory under `out/world/fusion`. Its manifest binds a project, start, end and part count to the installed Variant A ride. The reader bounds the number and size of the transfers and checks every index before displaying the result. A V2GF chunk has a 16-byte header with a signature, vertex count, face count and reserved word, followed by float32 positions, slope and surface pairs, then uint32 triangle indices. All fields are little endian.

## Second comparison

Read the optional second mesh from `out/world/fusion-2` under the same project and clock checks. Each revision has a separate manifest and reuses the same binary format. Rust accepts only the two known revision names. The camera and the processing stage are independent selections. Route distance and video time address the same reconstruction intervals. The viewer caches both selections to compare from a frozen frame or a lateral position. If a revision is missing or invalid the other remains available.

The second reconstruction uses triangulated image correspondences to correct local occlusions. It fits one low wall through overlapping measurements and grades the shoulder toward its base. This reduces duplicate surfaces but an inferred wall can still cover a real opening.

## Consequences

The complete mesh stays fixed through interval boundaries and free flight. Switching to the fusion incurs an initial load. The snapshot includes the side roads present at generation time. The ordinary terrain controls still apply to the live landscape. A smoother road profile and joined wall feet are estimates. Check them against the [video and lateral views](../testing/manual-checks/video2gpx-camera.md) before considering any elevation export.
