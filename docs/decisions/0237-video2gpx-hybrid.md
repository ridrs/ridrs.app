<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0237: Inspect time-indexed reconstruction meshes in Video2GPX

Status: superseded by [ADR 0256](0256-video2gpx-camera-step.md).

## Context

The [frame camera](0236-video2gpx-visual-odometry.md) registers nearby surfaces reconstructed from several video frames. Overlapping reconstruction intervals can place two versions of a wall at slightly different positions. Displaying both would confound a check for duplicate surfaces. The full five-centimetre meshes also exceed a practical WebAssembly preview budget.

## Decision

Let the [Godot preview](0232-video2gpx-landscape-preview.md) read one optional, project-local Variant A result. Keep the saved terrain, camera binding and GPX intact. The experimental producer runs outside the app. It combines MoGe 3 depth, tracked SAM 3 instances and volumetric fusion. It publishes the camera and a display mesh per interval. Each interval owns its left boundary and the last one also owns the end time. Use the same camera and clock for the comparison with the saved landscape. A free flight keeps its starting interval.

The desktop command reads only the index and numbered parts in the project's `out/world/hybrid-a`. The index contains the project ID, start time, interval duration, count and a continuous comparison track. A part begins with V2GA and three little-endian 32-bit counts for vertices, preview triangles and source triangles. Float32 positions in project coordinates, RGBA bytes and uint32 triangle indices follow. The preview loads at most two parts concurrently, discards late results after a seek and reuses the Godot object mesh attributes for video colour.

## Consequences

The original view works without a reconstruction. A 15-second boundary may still show a change of geometry. Unobserved regions remain empty. Clustering vertices for display can change small holes and thin objects. Check measurements against the full mesh as well. The [manual check](../testing/manual-checks/video2gpx-camera.md) covers switching and lateral inspection.
