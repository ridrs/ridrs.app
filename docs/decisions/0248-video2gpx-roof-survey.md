<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0248: Estimate roof levels in absolute coordinates

Status: proposed on 2026-12-21.

## Context

The [first landscape](0247-video2gpx-distant-landscape.md) used a footprint prior for height, varied roof shapes procedurally and reserved the video corridor. The ride now needs continuous cover and a distinction between observations, estimates and unresolved geometry. A horizontal roof over a sloped DTM has a sloped height difference. Fitting that difference directly would invent a pitch.

## Decision

Use the [MASE PST-A](https://sim.mase.gov.it/pst/) DTM and both DSM returns in the optional [offline survey](../../apps/video2gpx/research/route-shape-matching/tools/roof_survey.py). Match all tiles by full key and native grid. Treat missing pixels as gaps. The Campania contract 140 files have a spacing of 0.00002 degrees, about 1.69 × 2.22 m here. The download reported missing supplementary metadata. Preserve the request manifests locally and avoid assuming an acquisition date from the product name.

Erode footprints by 1.25 m. Hold out every fifth 4 m block before fitting. Require at least eight stable training cells and 62% training coverage. Discard cells with more than 0.8 m difference between first and last returns. Check clearance, scatter and slope support. Retain the median absolute roof level for unresolved roofs with stable observations. Only declare a flat roof with low residuals. Use robust regression on simple rectangular footprints for both ridge directions and hips. Require a plausible rise, observations on opposing faces, an improvement over a level plane and separation from competitors. Clip the chosen surface using the same oriented axes in the roof mesh.

Subtract the training median ground level once. Use that relative height above the median of rendered ground corners. Reject measured buildings incompatible with the hill. Keep mapped heights, levels and supported forms in preference to inferences. Use the existing floor prior only when heights are missing. Unresolved forms get neutral level caps and separate provenance. Remove both inner distance cutoffs. Test the actual rendered surface at corners and at intervals of at most 1.5 m along walls. Exclude pavement, unsupported ground and water. Keep the 1,450 m outer limit.

## Verification and limits

The [audit](../../apps/video2gpx/research/route-shape-matching/tools/roof_check.py) and [manual check](../testing/manual-checks/video2gpx-camera.md#distant-landscape) keep comparisons outside model fitting. The [tests](../../apps/video2gpx/research/route-shape-matching/tests/test_roof_survey.py) include known roofs on a hillside, held-out perturbations, vegetation, seams and ambiguous reference matches.

- Vietri has 1,180 candidate footprints, 374 usable height observations, 371 applied heights and 65 inferred roof forms. Three usable heights have mapped levels. The viewer retained 1,065 houses including 324 LiDAR heights, 60 LiDAR forms and 78 houses in the previous 70 m exclusion. The closest footprint is 4.19 m from the route line.
- Measure mean absolute error per building, then weight buildings equally. On 3,005 reserved cells from 361 buildings, predicted roof Z has mean error 0.697 m and 90th percentile 1.521 m. The floor prior times 3.1 m above the same training ground gives 3.092 m mean error. All 14 pitched predictions improve on the median plane, averaging 0.600 m versus 0.889 m. These cells share the survey and can be spatially correlated. This tests surface fit only.
- Compare bilinear DTM elevations to unused [Campania CTR](https://sit.regione.campania.it/carta-tecnica-regionale) points within 1,450 m. Of 617 ground points, 565 have coverage. Median absolute difference is 0.643 m and the 90th percentile is 3.428 m. Only three of five building foot points have coverage, with median absolute difference 2.941 m. The regional 3D footprint edges have variable elevations and supply no independent ridge heights.
- In the [Microsoft Global ML Building Footprints](https://github.com/microsoft/GlobalMLBuildingFootprints/) Italy tile 122010100, match uniquely at intersection over union of at least 0.60, using geometry alone. Of 325 matches, 322 have positive height estimates and 159 also have LiDAR support. LiDAR minus Microsoft has signed median +3.604 m. Mean absolute differences are 3.930 m for LiDAR and 3.786 m for the prior. These are external predictions with different observation dates and uncertain vertical conventions. This comparison does not establish improved absolute height accuracy. Do not apply a blanket offset.
- For each of three comparable OSM level counts the LiDAR estimate divided by 3.1 m rounds one floor high. None of the four tagged forms have a comparable inferred form. The slope/area groups, profiles and per-building errors are local inspection aids. Independent survey observations of eaves and ridges are still needed.
- Visual inspection from the sea in [Google Earth](https://earth.google.com/web/@40.6695,14.723,55a,1250d,35y,0h,60t,0r) showed similar placement of the valley, switchbacks and hillside settlement. The beach frontage is sparse and neutral roofs look too uniform. No Earth imagery or measurements enter the model.
