<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0247: Inspect distant terrain, vegetation and buildings in Video2GPX

Status: proposed on 2026-12-21.

## Context

The [horizon](0231-video2gpx-landscape.md) supplies relief beyond the video corridor. The first five minutes around Vietri sul Mare need a way to inspect how much mapped land use, buildings and inferred detail contribute at riding distance. Source dates, resolution and semantics differ. The Z values on the regional building footprint follow the ground. The surveyed roof elements in the Vietri archive have code 07 (canopies).

## Decision

Run the [offline converter](../../apps/video2gpx/research/route-shape-matching/tools/scenery.py) separately. It reads a saved five-minute landscape and uses the same geographic origin and metre frame. The project-specific preview cache can include one extra file alongside the camera variants. Refresh checks both origin and complete route before attaching scenery in memory. Keep the GPX, saved landscapes and other reconstruction stages independent. Store derived data and screenshots only in ignored local work directories.

Use the existing Pyosmium area assembler, Shapely constrained triangulation, NumPy, SciPy, OpenCV, PyProj and the [regional importer's](../../apps/video2gpx/research/route-shape-matching/tools/import_campania.py) conversion stack. Pyogrio 0.13.0 (MIT), Rasterio 1.5.2 (BSD-3-Clause) and Affine 3.0.1 (BSD-3-Clause) provide survey geometry, pixel windows, rasterisation and grid transforms offline. A normal image decoder loses spatial metadata. The packaged sidecar needs none of these conversion libraries.

1. Use [WorldCover 2021 v200 and the Sentinel-2 median RGBNIR composite](https://esa-worldcover.org/en/data-access) as a common 10 m base. The 6 m display grid is an interpolation and placement choice. Check georeferencing, shape and alignment before combining rasters. Exclude water, steep ground, low NDVI, buildings and buffered roads when placing crowns.
2. Overlay [Campania DBGT](https://sit.regione.campania.it/carta-tecnica-regionale) woodland, then OSM land use, then more specific crop parcels and rows, mapped vineyards and exclusion areas. Keep the winning source per cell (A unknown, B ESA, C DBGT, D OSM). Tree type, position, density and size are procedural. The grid begins 18 m from the route. Keep the first 70 m free of new buildings and trees and stop at 1,450 m.
3. Retain [OSM](https://www.openstreetmap.org/copyright) footprints before filling gaps from DBGT. Discard overlaps above 6% of the smaller area. Inspect candidates of 20 to 4,200 square metres. Prefer a valid height in metres, then levels. For missing levels use a footprint prior of one to four floors at 3.1 m per storey. Respect supported mapped roof shapes. Otherwise vary the shape deterministically for compact, rectangular buildings. Clip roof planes along the oriented rectangle and preserve courtyards. The window layout is a regular inference from wall length and levels.
4. Sample only built-up pixels with at least 80% footprint support and low vegetation signal. Stretch reflectance for display. Blend one or two samples towards the regional median and use an equally weighted regional roof palette when support is absent. Segmented, eroded building interiors from the local video provide one wall swatch per usable second. These are colour priors, with illumination and segmentation errors.
5. The [renderer](../../apps/video2gpx/src/worldScenery.ts) samples the actual lowered horizon seam and the rendered terrain, skips unsupported or excessively steep footprints and batches geometry by layer and location. A switch in the LiDAR view compares five cumulative stages at the same camera pose. The [manual check](../testing/manual-checks/video2gpx-camera.md#distant-landscape) also records rejected footprints.

## Consequences

The [scenarios](../../tests/features/video2gpx-distance.feature) and [conversion tests](../../apps/video2gpx/research/route-shape-matching/tests/test_scenery.py) cover repeatability, missing support, roof geometry, pixel purity, exclusions and route identity. This is a local study with one pair of ESA tiles and Campania archives. It requires prepared video masks and about 1.9 million vegetation triangles for this example. A full-route deployment needs spatial streaming and distance-dependent simplification.

The first run produced 559 OSM and 518 supplementary footprints. Godot retained 1,000 of 1,077 candidates. Five have mapped levels and three have supported roof shapes. The 882 qualifying satellite pixels support 98 buildings with at least three pixels and 166 with one or two. The other 813 use regional colour. With the available tags withheld, the procedural prior recovered one of five level counts (mean absolute error 1.2 storeys) and none of three roof forms. The set includes a railway station and is too small to calibrate a model. Retain the mapped values in the preview and treat generated details as styling. A visual check against Google Earth showed the town and valley in the expected arrangement, with a sparser band along the road and more regular trees and roof lines in the model. Earth is only a visual reference. The next useful check is to compare height estimates against independent roof and terrain elevations on a held-out sample, stratified by slope and footprint area.
