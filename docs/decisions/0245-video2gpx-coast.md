<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0245: Join the Video2GPX coastline to the terrain in the preview

Status: proposed on 2026-12-21.

## Context

On the first five minutes of Amalfi the 2 m grid can switch from a laser return near sea level to a replacement height near 50 m in one step. Cutting this surface at the OSM shoreline produces a row of pillars. Cut triangles also store their own copies of the corners before the road lift. Beyond the corridor a 20 m height average can cover the mapped sea. The [landscape](0231-video2gpx-landscape.md) is already stored on disk.

## Decision

Use the existing sea-level water triangles to derive a 32 m distance band in the [preview](0232-video2gpx-landscape-preview.md). Use zero-distance edges inside the corridor. Outside it remove shared triangle edges and artificial grid cuts. Use the same distances across tile seams and for the near horizon.

On land limit coarse replacement heights to a rise of 1.5 m per metre inland. A neighbouring laser return along a grid axis can tighten this limit over the next 14 m. Release the limit smoothly from 16 to 32 m inland. Leave low banks up to 1.5 m and laser heights in place. Copy the rendered grid heights to the cut triangles. Lower submerged coarse terrain beneath the mapped sea. Split long offshore triangles near shore for the shallow water gradient.

The terrain material uses the spare range above 100 in UV2.x to carry proximity to the sea. Height and slope distinguish a wet gravel beach from pale rock. The shallows and broken foam use the water distance in UV2.y. Google Earth is a separate, manually inspected visual reference in the [comparison](../testing/manual-checks/video2gpx-camera.md#coastline). Only the local renders enter the comparison file.

## Consequences

Saved landscapes work without a rebuild. The input elevations, road profile and GPX stay intact. The sea is inferred from level zero, so a lake exactly at sea level can also receive this treatment. Narrow cliffs without laser support can become softer. The beach colour is an inference from shape. A coarse horizon can still meet the detailed terrain at a visible angle.
