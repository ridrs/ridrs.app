<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0249: Split roof planes and test height references separately

Status: proposed on 2026-12-21.

## Context

The [single roof survey](0248-video2gpx-roof-survey.md) produced a median difference of +3.604 m to Microsoft estimates. A single level can conceal different wings. An offset fitted to external estimates can also compensate for a different height definition. The experiment separates surface prediction, local ground reference and agreement with an external predictor.

## Decision

Keep the existing mapped values and simple roof models. For unresolved forms with enough stable observations, [partition the footprint](../../apps/video2gpx/research/route-shape-matching/tools/roof_facets.py) along its oriented axes. Use training points alone. Rank possible cuts by robust level and planar residuals. Accept a split only for a clear reduction in capped loss and a change of slope or level. Require at least 14 training points on each side and at most two recursive cuts per path. Reject poorly supported areas, excessive slopes, scatter or extrapolation. For two neighbouring planes differing by at most 0.5 m along their shared edge, fit both slopes with a common line.

Use the original training median roof level as a reference for multiple planes. The legacy eaves field then records this reference. Store signed vertex offsets, separate edge elevations, risers and constrained triangles for each section. Node T junctions, preserve holes, and split risers where their direction changes. The [viewer](../../apps/video2gpx/src/worldScenery.ts) checks clearance for individual wings and limits windows to the lower roof height across the opening. It anchors the relative geometry on its rendered terrain. The [audit](../../apps/video2gpx/research/route-shape-matching/tools/roof_diagnostics.py) checks the stored triangles and walls before viewer grounding.

## Consequences

The [repeatable check](../testing/manual-checks/video2gpx-camera.md#distant-landscape) fixes the route, footprints, raw archives and previous scene by hash or direct equality. Area and outline checks cover every split footprint. Barycentric interpolation reads the actual exported triangles from each version over the same ground datum. Mean absolute errors weight buildings equally.

- The Vietri study splits 35 of 1,180 footprints into 73 planes. The viewer draws 24 with 48 planes. Eleven fail the terrain, water or pavement checks. Overall the viewer draws 1,061 houses, four fewer than before. Of the 35, 18 previously used a floor prior. On 763 reserved cells, 32 improve, with mean error falling from 2.746 to 0.732 m. A level plane at the observed training median scores 1.422 m. On the 17 previously surveyed houses the change is 1.119 to 0.742 m. The regressions are w1474783530, w442128504 and 65157/741912. Keep them in the comparison.
- Rotate the reserved blocks four more times, reselecting models each time. Across 54 distinct buildings and 130 selected building/fold combinations, 116 improve over the median plane (0.662 versus 1.380 m). These are correlated checks on one acquisition. They do not independently verify the true number of planes, pitch or absolute roof elevation.
- For the original 159 [Microsoft footprint](https://github.com/microsoft/GlobalMLBuildingFootprints/) matches, replace the interior terrain median with the 10th, 50th or 90th percentile of exterior DTM samples taken every metre. Median signed differences become +5.483, +3.579 and +2.060 m. Even at grades below 15% the original difference is +3.293 m. At footprint overlap of 80% or above it is +4.194 m. Across 480 CTR ground locations with stable returns, median DSM minus DTM is +0.087 m (mean absolute difference 1.361 m). These diagnostics provide no support for a uniform 3.6 m shift between rasters.
- For each of 38 occupied 300 m squares, estimate the median difference using all other squares. Subtracting that offset reduces mean absolute disagreement with Microsoft from 3.930 to 1.995 m, but raises the error on reserved surface cells for 157 eligible previous LiDAR roofs from 0.618 to 3.576 m. Keep the offset diagnostic only. The new cohort contains eight more matched buildings. The median of +3.56 m on 167 pairs is not evidence of improvement.
- In the internal browser compare [the hillside](https://earth.google.com/web/@40.66885,14.72732,70a,385d,35y,315h,55t,0r) and [the waterfront](https://earth.google.com/web/@40.6695,14.723,55a,1250d,35y,0h,60t,0r) visually. The steps add relief to formerly uniform masses. Small extensions, pitched neighbouring roofs, garden trees and the continuous waterfront remain underrepresented. Camera positions are approximate. Google Earth supplies no data to the model.
