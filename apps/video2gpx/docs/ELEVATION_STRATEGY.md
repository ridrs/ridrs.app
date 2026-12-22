<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Elevation: regional sources and the robust road-height estimator (15 Nov 2026)

Follow-up to [ELEVATION_ANALYSIS.md](ELEVATION_ANALYSIS.md) and [DEM_STUDY.md](DEM_STUDY.md). It covers three things:

1. Detailed national and regional terrain models as on-demand sources: a registry, per-route download, cache, attribution.
2. A new estimator that replaces the pure lower-quantile / median filter (P13) wherever a terrain model has data.
3. Terrain-adaptive stiffness: stiffer in rugged terrain, softer in gentle terrain.

All numbers are **[meas]** on reference tracks, unless marked otherwise. Labels as in DEM_STUDY.

The code:
- `rsm/pipeline/tiff.py`: the GeoTIFF reader.
- `rsm/pipeline/demsrc.py`: the registry, download and cache.
- `rsm/pipeline/dem.py`: `collect_samples`, `robust_road_height` and `profile_multi`.
- `rsm/pipeline/export.py`: `corrected_elevation`, `path_lonlat`.
- The CLI: `dem-plan` and `dem-fetch`.
- The app: `src-tauri/src/incyclist.rs` (`extras_plan`, `fetch_extras`), `src/ridePanel.ts`, `src/incyclist.ts`.

Evaluation scripts and data (git-ignored) are in `research/route-shape-matching/work/elev-strategy/`:
- `code/sample.py`, `code/est.py`, `code/run.py`: the prototype (rasterio, study windows).
- `code/pipe_cases.py`: cases sampled through the pipeline.
- `code/pipe_eval.py`: the tables below.
- `dem/`: the cache.
- `summary.md`, `per_route.md`.

## 1. Result in short

- **Where a terrain model covers the route, the new estimator wins or ties** on 16 hold-out routes. It is compared with today's filter and with the DEM_STUDY fusion (national DTM plus P13 filter):

  | | ascent/descent error | seg. std |
  |---|---|---|
  | new estimator | **2.86 m** | **1.95 m** |
  | DEM_STUDY fusion | 3.01 m | 2.04 m |
  | today (P13 on Copernicus) | 4.09 m | 2.93 m |

  On the gentle Hessian routes the gain is clearest: 2.04 / 1.44 m against 3.11 / 1.60 m (fusion) and 6.40 / 3.70 m (today). On the training routes it is about level with the fusion: 3.84 / 2.72 m against 3.70 / 2.70 m.
- **Where only global surface models exist** (Copernicus and NASADEM), the new estimator does **not** win. There the pipeline uses the DEM_STUDY recipe instead: Copernicus with its void-filled pixels (FLM) replaced by NASADEM, then the unchanged P13 filter. Today's filter therefore stays as the fallback.
- **Terrain-adaptive stiffness beats fixed stiffness overall:**
  - ℓ = 60 m in gentle terrain and 100 m in rugged terrain; it is applied with the plausibility rules in §3.
  - No single fixed value is good on both sets. A fixed ℓ = 60 m ties on the hold-out set but loses badly on Amalfi (5 km asc/desc 7.5 vs 4.8 m; total ascent 1009 vs 917 m, reference 936 m). A fixed ℓ = 80 m is best on the training set but loses on the hold-out set (3.21 vs 2.86 m), mostly on the gentle Hessian routes (3.6 vs 2.0 m).
  - A short real ramp of 4 m (σ 60 m) keeps 58 % of its height on the flat Marburg route, against 40 % with ℓ = 80 m and 35 % with the P13 filter.
- **Sources implemented:**
  - Global: Copernicus fill mask, NASADEM.
  - France: IGN RGE ALTI.
  - Italy: TINITALY, and the South Tyrol DTM 2.5 m.
  - Switzerland: swissALTI3D.
  - Austria: BEV ALS DTM.
  - Germany: DGM1 for Bavaria, Hesse and North Rhine-Westphalia.
  - Spain: IGN MDT05 (mainland, Balearic Islands, Canary Islands; added 24 Nov 2026).

  Validated against a reference: France (16 routes), Italy / TINITALY (Amalfi only), Hesse (3 routes). Fetched and sampled but **without a reference route**: Switzerland, Austria, South Tyrol, NRW, Bavaria and Spain. The one Bavarian track is not a usable reference (§5.3).
- **Campania re-check:** there is still no open LiDAR DTM. The national geoportal lists only a 2 m LiDAR *surface* model (last return), with no open download found. A DNS failure blocked the INSPIRE record itself. TINITALY via its WCS stays the best open source for Amalfi.

## 2. Sources

The registry is `demsrc.SOURCES`. "Status" is whether the licence was checked on the provider's own page or metadata in this session. A source marked unverified is never enabled by default.

All sources below are free of charge, need no login and ask no terms to be accepted. Each one needs the attribution shown, and the export names only the sources it actually used. None has an NC or ND clause, so they are compatible with AGPL distribution: the app downloads them, it does not ship them.

**Global and Italy**

| Name | Coverage, resolution, type | Access, cache block, size [meas] | Licence (checked where) | Attribution | Status | Validated |
|---|---|---|---|---|---|---|
| `cop_flm` | global, 1″, Copernicus fill mask | AWS S3 `…/AUXFILES/*_FLM.tif`, one file per 1° tile, 0.2–1.5 MB | Copernicus DEM licence (as the DEM) | as Copernicus | verified | DEM_STUDY |
| `nasadem` | 60° S – 60° N, 1″, DSM | OpenTopography S3 mirror, one file per 1° tile, **5–22 MB**. Only fetched where the mask shows void-filled pixels on the route | public domain (NASA) | "NASADEM: NASA JPL (2020), public domain" | verified | 7 routes (DEM_STUDY) |
| `aw3d30` | global, 1″, DSM | OpenTopography mirror, 1° tile, about 7–20 MB | JAXA terms: the page is rendered by script and could not be read. **Redistribution and derived-data wording not verified** | "AW3D30 © JAXA" | **unverified, off** | measured useful as a second fill (DEM_STUDY); not used |
| `it_tinitaly` | Italy, 10 m, DTM (TIN from contours, spot heights, some LiDAR) | INGV WCS 2.0.1 (GeoServer), 5 km blocks, DEFLATE, about 0.45–0.85 MB per block. This replaces the 63 MB zip per 50 km tile | CC BY 4.0 (tinitaly.pi.ingv.it) | "TINITALY 1.1, Tarquini et al. (2023), INGV, CC BY 4.0, doi:10.13127/tinitaly/1.1" | verified | Amalfi (Strava) |
| `it_bz_dtm` | South Tyrol, 2.5 m, LiDAR DTM | provincial WCS `geoservices9.civis.bz.it`, 1.25 km blocks, DEFLATE | **CC0 1.0** (geocatalogue record `p_bz:Elevation:DigitalTerrainModel-2.5m`) | "DTM 2.5 m © Autonome Provinz Bozen – Südtirol, CC0 1.0" | verified | **no reference route**; smoke test near Bolzano (255–386 m, plausible) |

**France, Switzerland, Austria**

| Name | Coverage, resolution, type | Access, cache block, size [meas] | Licence (checked where) | Attribution | Status | Validated |
|---|---|---|---|---|---|---|
| `fr_rgealti` | France, served at 5 m, DTM (LiDAR HD where flown) | IGN Géoplateforme WMS-R, raw BIL float32, 2.5 km blocks, 1 MB per block | Licence Ouverte 2.0 | "RGE ALTI © IGN, Licence Ouverte 2.0" | verified (DEM_STUDY) | 16 Drôme routes |
| `ch_swissalti3d` | Switzerland and Liechtenstein, 2 m (0.5 m exists), LiDAR DTM | swisstopo STAC API, 1 km COG tiles, LZW, about 1.1 MB per km² | swisstopo free geodata (OGD): use, distribution and commercial use allowed, a source reference is mandatory (swisstopo terms of use page) | "swissALTI3D © swisstopo" | verified | **no reference route**. Gotthard project fetched and profiled end-to-end (23 tiles, 50 MB with NASADEM); smoke test at Lugano |
| `at_als_dtm` | Austria, 1 m (stored at 2 m), ALS DTM | BEV 50 km BigTIFF COGs (`data.bev.gv.at/download/ALS/DTM/20250915/…`, EPSG:3035), read by **HTTP range requests** per 256 m internal tile, about 0.2 MB per tile | **CC BY 4.0** (BEV metadata) | "ALS DTM © BEV – Bundesamt für Eich- und Vermessungswesen, CC BY 4.0" | verified | **no reference route**; smoke test in the Inn valley near Innsbruck (568–579 m, plausible) |

**Germany**

| Name | Coverage, resolution, type | Access, cache block, size [meas] | Licence (checked where) | Attribution | Status | Validated |
|---|---|---|---|---|---|---|
| `de_by_dgm1` | Bavaria, 1 m (stored at 2 m), LiDAR | `download1.bayernwolke.de/a/dgm/dgm1/<E>_<N>.tif`, 1 km tiles, LZW, about 2.4 MB | **CC BY 4.0**: field `produkt_lizenz` of the LDBV open-data catalogue (`opengeodata_datensaetze.json`) | "DGM1 © Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, CC BY 4.0" | verified | **no usable reference** (§5.3). The Bavaria project was fetched and profiled end-to-end; smoke test in Munich |
| `de_he_dgm1` | Hesse, DGM1 served at 2 m, LiDAR | HVBG INSPIRE WCS `inspire-hessen.de/raster/dgm1/ows`, coverage `he_dgm1_2`, 1 km blocks, uncompressed, 1 MB per block | **dl-de/zero-2-0** (the WCS capabilities `Fees` field; the open-data portal says the same) | "DGM1 © HVBG, dl-de/zero-2-0" | verified | 3 Marburg routes (barometric) |
| `de_nw_dgm1` | NRW, 1 m (stored at 2 m), LiDAR | `opengeodata.nrw.de/…/dgm1_tiff/` with its `index.json` (3.6 MB, once), 1 km tiles, LZW, about 2.4 MB | dl-de/zero-2-0 (open.nrw metadata; Geobasis NRW: "ohne Einschränkungen") | "DGM1 © Geobasis NRW, dl-de/zero-2-0" | verified | **no reference route**; smoke test in the Sauerland |

**Spain**

| Name | Coverage, resolution, type | Access, cache block, size [meas] | Licence (checked where) | Attribution | Status | Validated |
|---|---|---|---|---|---|---|
| `es_mdt05` | mainland Spain and the Balearic Islands, 5 m, DTM from PNOA-LiDAR (first coverage) | IGN INSPIRE WCS 2.0.1 `servicios.idee.es/wcs-inspire/mdt` (MapServer), coverage `Elevacion25830_5` (one ETRS89 / UTM 30N mosaic, also for zones 29 and 31), 2.5 km blocks, Int16 (whole metres), DEFLATE, 70–210 KB per block (Mallorca: 23 blocks, 3.7 MB, 22 s) | **CC BY 4.0**: the IGN licence (`ign.es/resources/licencia/Condiciones_licenciaUso_IGN.pdf`, Orden FOM/2807/2015) says using IGN data means accepting CC BY 4.0; the WCS capabilities give `AccessConstraints` "CC BY 4.0 scne.es" and `Fees` "No se aplican condiciones". Commercial use and derived works allowed; no limit on automated access found | derived work: "Obra derivada de MDT05 CC-BY 4.0 scne.es" (licence §4; the credit must be visible with the data) | verified | **no reference route**; Mallorca (Serra de Tramuntana) fetched and profiled end-to-end |
| `es_mdt05_canarias` | Canary Islands, 5 m, as above | same WCS, coverage `Elevacion4083_5` (REGCAN95 / UTM 28N) | as above | as above | verified | **no reference route**; smoke test on the Tenerife ridge west of Izaña (2 blocks, 0.3 MB, 2159–2286 m, plausible) |

- **0 means no data.** The service answers 0, not a declared nodata value, outside Spain (France, Portugal, measured at Perpignan, Pau and Guarda) and on the sea. `Wcs` takes `extra["nodata"]`, so 0 becomes NaN: a block across the Pyrenees border never pulls the road to 0 m, and an all-sea block becomes a `.none` marker (about 3 KB). A coastal pixel at exactly 0 m is lost too; there the estimator uses Copernicus.
- **Whole metres.** The WCS serves Int16, a quantisation error of ±0.5 m (std 0.29 m) that the bilinear interpolation and the profile filter smooth out. σ is 0.8 m (IGN France 0.7 m), offsets ±3 and ±6 m as for RGE ALTI.
- **MDT02** (2 m, second PNOA-LiDAR coverage) is not in the WCS (it lists MDT05, MDT25, MDT200, MDT500 and MDT1000 only); it is a per-sheet download from the CNIG download centre. Not implemented.
- Andorra answers with data in the same mosaic (980–2103 m at 1.52 E, 42.51 N) and is inside the coverage boxes.
- Datum: heights are orthometric (Alicante). The measured mode against Copernicus on the Mallorca route was +0.6 m.

**Listed, not implemented** (no time in this session; all would need their own fetcher and a reference route):
- **Slovenia:** ARSO LiDAR, 1 km ASCII tiles; licence not checked.
- **Trentino:** PAT LiDAR, ASC/XYZ zips, CC BY 4.0 on the tile index; no WCS found.
- **Lower Saxony:** WCS, CC BY 4.0.
- **Baden-Württemberg:** open WCS `WCS_INSP_BW_Hoehe_Coverage_DGM1`; licence not checked.
- **Saxony-Anhalt:** WCS, dl-de/by-2-0.
- **Others:** Saxony, Thuringia, Brandenburg, Rhineland-Palatinate, Schleswig-Holstein, Mecklenburg-Vorpommern. Open according to third parties, not checked.
- **Federal BKG DGM1:** not usable, because it needs a licence agreement and fees.

**Coverage, cache and reader.**
- *Coverage:* coarse lon/lat boxes per source. A block the provider does not have (404, outside its area, all nodata) gets a `.none` marker. Server errors such as HTTP 5xx or an exception report are **not** marked; they are retried on the next run.
- *Cache layout:* `<dem_dir>/<source>/<block>.npz` (float32, NaN = nodata, plus the pixel-centre origin and resolution). The 1° tiles stay as `<dem_dir>/<source>/<tile>.tif`. Copernicus itself stays at the top level, as before.
- *What is fetched:* only the blocks within 60 m of the route, not the whole bounding box. WCS and WMS blocks carry one pixel of overlap, so the bilinear interpolation never clamps at a block edge. Without the overlap, TINITALY differed from the zip tile by up to 6.7 m; with it the two agree exactly.
- *Reader:* the GeoTIFF reader (`tiff.py`, numpy + zlib, no GDAL) adds BigTIFF, strips, LZW, predictor 2, int16 / uint8 and ModelTransformation. It matches rasterio bit for bit on Bavaria, NRW, Hesse, TINITALY, NASADEM, AW3D30 and the FLM. Decoding one Bavarian 1 km LZW tile takes about 1 s.
- *Download behaviour:* the mask is fetched first; then the plan is made again (a fill is only needed where the mask shows void-filled pixels). The fetcher waits 0.2 s between requests. A source that fails three times is skipped for that run.

**Observed availability risk [meas].**
- The Hessian WCS answered HTTP 502 for every request during the second fetch of this session (about an hour after the first, successful one). The evaluation therefore uses the blocks from the first fetch, which have no overlap pixel.
- The IGN WMS-R once returned errors that the first fetcher version mistook for "no data". That is fixed (see the server-error rule above).
- All endpoints are public services without a service-level agreement.

## 3. Method: the robust road-height estimator (`dem.robust_road_height`)

**1. Corridor samples** (`collect_samples`). Every 5 m along the driving line, each source is sampled across the road:
- Copernicus at ±15 m and its fill mask at the same points;
- TINITALY at ±5 and ±10 m;
- IGN at ±3 and ±6 m;
- the 2 m and 2.5 m LiDAR sources at ±2 and ±4 m.

Each sample is moved to the road axis with the source's own cross slope (smoothed over 50 m). It then estimates the road height on a locally planar cross-section.

**2. Prior weight per sample** is P / σ².
- σ by source: LiDAR 0.5 m, IGN 0.7 m, TINITALY 3.5 m, Copernicus 2 m (10 m on void-filled pixels), NASADEM 5 m.
- σ grows with the local slope times the pixel size, and with the lateral offset times the slope.
- P = exp(−½ (offset / pixel)²).

Global DSM fills are moved to the Copernicus datum by the *mode* of their difference on TanDEM-X pixels, which ignores the canopy tail. Terrain models keep their national datum; the measured modes were +1.9 m (TINITALY), −0.4…+0.1 m (IGN), +0.6 m (Bavaria) and +1.1 m (swissALTI3D).

**3. Plausibility weight** against the current profile, by iteratively reweighted least squares. The weight is Cauchy, 1 / (1 + (r/c)²), with graduated non-convexity:
- the scale c runs over the passes (8, 4, 2, 1, 1) × σ;
- c is at least 1 m × the pass multiplier;
- the start is the per-station weighted median, so a far-off source cannot pull the first fit towards itself.

A DSM sample **below** the profile is tolerated k_up = 4 times more than one above, because trees and roofs only raise a DSM. This replaces the lower quantile. In rugged terrain the asymmetry fades to symmetric, because there the DSM errs both ways (gorges, sea). The final c also tightens there, from 1.5 to 1.0 σ.

**4. Continuity prior.** The profile minimises Σ w (z − f)² + Σ λᵢ (Δ²f)ᵢ. The second term is a penalised spline: λᵢ = W · (ℓᵢ / 5 m)⁴, solved banded (scipy `solveh_banded`). Tunnels and bridges (plus 15 m) get no data weight; they are bridged linearly as before, and the ±18 % clamp is applied at the end.

**5. Terrain-adaptive stiffness.** ℓᵢ = 60 m · (100 / 60)^rᵢ. The ruggedness r ∈ [0, 1] is the soft OR, smoothed over 100 m, of three measures:
- Copernicus cross slope: 0.3 → 0, 0.9 → 1;
- local DEM noise, as in P13: 3 m → 0, 10 m → 1;
- the share of void-filled pixels × 2.

In rugged terrain the spline is stiffer *between* the consensus hits. Samples that pass the plausibility test (high weight) still pin it, so it does not blur everything. In gentle terrain it stays soft, so short real ramps survive.

**6. Policy** (`profile_multi`).
- Where a terrain model has data on more than half of a station's samples, the profile is the robust estimate.
- Elsewhere it is Copernicus with its void-filled pixels replaced by NASADEM (DEM_STUDY §4), followed by the unchanged P13 filter.
- The two are feathered over 100 m.
- With no extra source cached at all, the output is **exactly** today's P13 profile (tested).
- `dem.MULTI_SOURCE = False` switches the whole thing off.

**How the parameters were chosen.**
- The structure and the candidate (ℓ 60 / 100, k_up 4, c 1.5 / 1.0, slope 0.3–0.9) were picked in the prototype on Amalfi and three Drôme routes. That was before the 13 extra hold-out routes were assembled.
- The pipeline sweep (`pipe_eval.py sweep`) on the same four training routes ranks a fixed ℓ = 80 m slightly higher on the training set: 3.42 / 2.81 against 3.84 / 2.72 m.
- The adaptive variant was kept anyway, and this is stated openly: the training set has no gentle route, so it cannot identify the gentle-terrain stiffness.
- On the hold-out set, which includes the gentle Hessian routes, the adaptive variant is clearly better (§4).

**What was tried and not adopted.**
- **Robust estimator with global DSMs only** (Copernicus + NASADEM, prototype): training ascent/descent error 6.6 m at best (most settings 7–10 m), against 6.2 m for fill + P13. Not adopted.
- **"Consensus dispersion" as the ruggedness measure** (how badly the samples agree around a first fit): no better than the terrain measure (prototype, training 6.38 against 6.28). Not adopted.
- **AW3D30 as a second fill:** helps (DEM_STUDY), but its terms are unverified.

## 4. Measurements

**Metrics.** As in DEM_STUDY §3.1:
- per 5 km segment, mean |ascent − ref| and |descent − ref| with 3 m hysteresis ("ad" = their mean);
- seg std = mean over segments of std(profile − ref);
- total ascent error, grade sign flips per km (50 m grade, 1 % dead band) and maximum 50 m grade.

**References.** Amalfi: Strava route, pipeline positions. All others: barometric Van Gestel tracks with their own GPS positions; tunnels and bridges are not flagged on the 13 new routes.

**Split.**
- Training (parameter choice): Amalfi, Col de Grimone 1, Col de Pennes, CdP Aucelon.
- Hold-out: Roanne, Rousset, Pontaix (as in DEM_STUDY), plus 13 routes new in this study:
  - Drôme: Grimone 2, Menée 1/2, Source 1/2/3, Valdrôme 1/2, Barnave, Petit Menglonnais;
  - Hesse: Marburg–Lahntal, Rimberg–Kronenberg, Wetterhöhe–Katzenbach.

Every number below comes from the pipeline code itself (`pipe_eval.py full`), with data fetched through `demsrc`.

**Group means.** Each cell is ad / seg std in m.

| Strategy | Training (4) | Hold-out (16) | Hold-out France (13) | Hold-out Hesse (3) |
|---|---|---|---|---|
| Today (P13 on Copernicus) | 6.34 / 5.21 | 4.09 / 2.93 | 3.55 / 2.76 | 6.40 / 3.70 |
| Fusion: Cop, FLM fill → NASADEM, P13 (no terrain model) | 6.11 / 4.35 | 4.11 / 2.93 | 3.59 / 2.75 | 6.40 / 3.70 |
| Fusion: national DTM + P13 (DEM_STUDY §4, the "source fusion alone") | **3.70** / **2.70** | 3.01 / 2.04 | **2.99** / 2.15 | 3.11 / 1.60 |
| **Robust, terrain-adaptive (adopted)** | 3.84 / 2.72 | **2.86** / **1.95** | 3.05 / **2.07** | 2.04 / 1.44 |
| Robust, fixed ℓ 60 m (k_up 2) | 4.66 / 2.90 | 2.83 / 1.95 | 3.04 / 2.07 | 1.91 / 1.43 |
| Robust, fixed ℓ 80 m (k_up 2) | 3.58 / 2.81 | 3.21 / 2.00 | 3.11 / 2.09 | 3.62 / 1.62 |
| Robust, fixed ℓ 100 m (k_up 2) | 3.74 / 2.79 | 4.06 / 2.11 | 3.52 / 2.15 | 6.43 / 1.96 |

The fixed variants with k_up 4 differ by at most 0.25 m (`summary.md`).

**Shape and Amalfi.** The first three columns are means over the 20 usable routes.

| Strategy | Mean abs. total-ascent error | Flips/km minus reference | Mean max. grade | Amalfi km 20–45: asc err / std | Amalfi total ascent (ref 936 m) |
|---|---|---|---|---|---|
| Today (P13 on Copernicus) | 3.3 % | −0.15 | 11.3 % | 13.8 / 10.1 m | 985 m |
| Fusion: national DTM + P13 | 2.5 % | −0.24 | 9.7 % | **6.2** / 6.4 m | 941 m |
| Robust, terrain-adaptive (adopted) | **1.9 %** | −0.26 | 8.6 % | 7.7 / 6.4 m | 917 m |
| Robust, fixed ℓ 60 m | 2.7 % | −0.22 | 8.9 % | 10.3 / 7.7 m | 1009 m |
| Robust, fixed ℓ 80 m | 2.3 % | −0.32 | 8.2 % | 5.1 / 7.0 m | 953 m |

**Reading.**
- **Against today:** better on every route with a terrain model except four. Those are Grimone 2 (+1.6 m; today's 0.0 m there is suspiciously good), Source 2 (+1.2 m), Menée 2 (+0.5 m) and Pontaix (+0.1 m).
- **Against the source fusion alone:**
  - better on the hold-out mean (2.86 vs 3.01 m; 1.95 vs 2.04 m) and on the Hessian routes (2.0 vs 3.1 m);
  - level on France (3.05 vs 2.99 m ad, 2.07 vs 2.15 m std);
  - slightly worse on the training mean (3.84 vs 3.70 m), because Aucelon (4.7 vs 3.7 m) and Grimone 1 (2.3 vs 1.4 m) are worse;
  - on Amalfi the 5 km ascent/descent error is better (4.8 vs 5.3 m), but the cliff stretch km 20–45 is worse (7.7 vs 6.2 m), and total ascent is 917 against the reference 936 m (fusion 941 m).

  So it **wins or ties overall**, but it is not better everywhere.
- **Against fixed stiffness:**
  - ℓ 60 m: level on the hold-out set, but on Amalfi it adds 92 m of false ascent and its km 20–45 error is 10.3 m;
  - ℓ 80 m: good on the cliffs but flattens the gentle Hessian hills (3.6 vs 2.0 m);
  - ℓ 100 m: worse everywhere.
- **Overfitting guard:** the hold-out routes outnumber the training routes 4 to 1, the training routes did not move, and the main decision (adaptive) is the one that does better on the hold-out set.

**Short real ramps** (`pipe_eval.py ramp60` / `ramp25`). A Gaussian bump (A = 4 m) is added to every source and to the reference, at three places each on Marburg (gentle), Roanne and Rousset. The table gives the share of its height kept at the crest.

| Filter | σ 60 m (≈ 250 m ramp) | σ 25 m (≈ 100 m) |
|---|---|---|
| P13 (lower quantile + Gaussian) | 0.48 (Marburg 0.35) | 0.17 (Marburg 0.06) |
| Robust, fixed ℓ 80 m | 0.45 (Marburg 0.40) | 0.14 (0.11) |
| **Robust, terrain-adaptive** | **0.57 (Marburg 0.58)** | **0.18 (0.17)** |

Bumps of about 100 m are still mostly removed by every variant. The DEMs' own errors live on that scale too (correlation length 125–325 m, ELEVATION_ANALYSIS), so this is a deliberate trade-off.

**Unchanged where no terrain model exists.** "Fusion: Cop, FLM fill → NASADEM" is what the app now does outside the covered countries. It equals today's filter on routes without void-filled pixels. On Amalfi it gives 6.1 / 3.8 m and km 20–45 8.5 m, against 7.4 / 4.8 m and 13.8 m today.

### Short bridges (14 Dec 2026)

A spline can move the start of a climb back onto a level bridge. A coarse terrain grid can also sample a steep bank below the road. Reducing the smoothing everywhere would preserve that false descent. After blending the terrain and P13 estimates, `profile_multi` checks isolated mapped spans up to 60 m long before applying the grade limit.

- Ignore the deck and its 15 m margins. For each end, check the cross slope out to 40 m. A median above 15% leaves that end without a reliable anchor.
- On clear terrain fit a line to the first 100 m of each approach beyond the bridge, excluding the margin. Require residuals within 0.5 m and a deck grade consistent with the two approaches. Keep each line for 50 m and return to the regular profile by 200 m.
- If a bank is steep, use the median height near each end and estimate the outward slope over 600 m per grid. Each grid needs 75% coverage on each side. Exclude void-filled Copernicus samples. Require at least three grids, with two within 1.5 percentage points of the median slope on each side. The two implied midpoint heights must agree within the terrain model's stated uncertainty. Keep the estimated slopes for 100 m and return to the regular profile by 600 m.
- Join heights and slopes with cubic Hermite interpolation and use a straight deck. Reject a fit that contradicts reliable cross sections farther along the road by more than twice the terrain model's uncertainty. Keep adjacent fits separate and avoid tunnel portals.

On the Amalfi route at 4:51 (2.431 km), the saved 50 m grade at 2.430 km changed from 5.0% to 1.0%. The grade at 2.395 km changed from 5.2% to 0.0%, followed by 2.6% at 2.495 km. A separate comparison with the Strava track over 2.35–2.55 km gave a mean absolute difference of 0.52 percentage points, previously 3.37. This is a development example. The reference is never an input to the height calculation.

From `apps/video2gpx`, run the [bridge scenario](../tests/elevation/bridge.feature) with `../../node_modules/.bin/cucumber-js --import tests/elevation/bridge.steps.mjs tests/elevation/bridge.feature`. The export scenario uses Cargo. Set `PYTHON` to an interpreter with the pipeline requirements. The synthetic terrain and fallback cases are in `tests/test_demsrc.py` under the pipeline directory.

### Adaptive weighting on steep banks (14 Dec 2026)

A terrain grid can follow the bank below or above a road for hundreds of metres. On the Amalfi climb, the original multi-source spline put too much of the ascent into one ramp. The correction in `dem.profile_multi` uses only terrain grids and the route's structure masks. It runs in the app profile and the uncached export.

1. Keep the existing coverage blend. On routes shorter than 600 m or where a terrain model with declared uncertainty at most 1 m covers the road, leave that estimate alone.
2. On less certain terrain, measure cross slope and disagreement between the terrain centre and the fused surface over neighbouring approaches (Gaussian σ 200 m). Ignore the masked ground at bridges and tunnels. The cross-slope factor rises from 0 to 1 between 15% and 40%, height disagreement between 3 and 9 m, and ruggedness between 0.4 and 0.8. The factors multiply, so one bad surface pixel alone has little influence.
3. For each profile measure the spread of the 50 and 200 m grades around a shared local mean (Gaussian σ 300 m). Require a difference in the 200 m grades, with the factor rising from 0 to 1 between 0.5 and 1.5 percentage points. A vertical offset alone should leave the grades alone.
4. Give P13 more weight when its grades are steadier. Two surface grids that fit P13 better can increase that weight even at a genuine change of grade. Exclude filled Copernicus samples from this vote. Cap the adaptive share at 85%, then smooth the weights over neighbouring approaches (Gaussian σ 250 m). Limit the additional grade due to the weight change itself to 0.5 percentage points in either direction. Interpolate the correction through gaps and retain the separate short-bridge fit and final grade clamp.

These thresholds are engineering choices tested on a synthetic road and a development route. The existing regional terrain sources with declared uncertainty at most 1 m retain the previous calculation. The chart tooltip shows the blend before any separate bridge fit. The source shares include the actual grids used for filled P13 pixels.

**Amalfi comparison.** The input to the profile command contained the route geometry, driving-line settings, bridge and tunnel masks and cached terrain. The GPX elevations entered only the subsequent chart comparison. The previous profile used the short-bridge correction from ADR 0188. The 50 m comparison uses the app's grade along each path. The longer windows take differences of the two height series on the same aligned 5 m grid. Values below are mean absolute differences in percentage points, omitting missing reference values.

| Stretch | Window | Previous | Adaptive | P13 alone |
|---|---:|---:|---:|---:|
| 62.08 km route | 50 m | 1.80 | 1.68 | 1.94 |
| 62.08 km route | 200 m | 1.44 | 1.29 | 1.46 |
| 62.08 km route | 400 m | 1.09 | 0.93 | 1.02 |
| km 34–38.8 | 50 m | 2.12 | 1.38 | 1.62 |
| km 34–38.8 | 200 m | 1.80 | 0.84 | 1.05 |
| km 34–38.8 | 400 m | 1.53 | 0.55 | 0.72 |

The mean absolute height difference over the whole route fell from 3.83 to 3.27 m. The 50 m grade at km 2.430 stayed at 1.0%. The comparison also shows local losses. From km 30 to 31 the 50 m grade difference increased from 1.36 to 1.59 points. Near km 35 the estimated low point is still about 110 m early. The reference is a comparison, and this one route cannot establish accuracy on other roads.

Run the [adaptive scenarios](../tests/elevation/adaptive.feature) from `apps/video2gpx` with `../../node_modules/.bin/cucumber-js --import tests/elevation/adaptive.steps.mjs tests/elevation/adaptive.feature` and `PYTHON` set as above.

## 5. Validation status per source, honestly

1. **France (IGN):** 16 barometric routes, all in the Drôme. No route in the Alps, the north or Corsica.
2. **Italy (TINITALY):** Amalfi only, against Strava, which is not ground truth. No second Italian route.
3. **Bavaria:** the only track found is `DE_Haustrails.gpx` (RoomSports, 2016). It is an MTB ride on forest trails: the GPS positions lie metres off the trails, and the track sits 10 m above DGM1 with a std of 6.9 m. Every strategy scores 17–25 m on it, so it says nothing about the DEM. It is reported apart (`summary.md`) and left out of all means.
4. **Hesse:** 3 routes around Marburg. The Wetterhöhe and Rimberg routes are partly in forest.
5. **Switzerland, Austria, South Tyrol, NRW, Spain: no reference route.**
   - These are LiDAR terrain models of the same kind as IGN and Hesse, so the same σ was assumed.
   - Only the download, reading, georeferencing and plausible heights were checked: Gotthard and Bavaria end-to-end, plus 2–5 km smoke segments.
   - A video with GPS, or a barometric track, from these regions would close the gap.

## 6. App behaviour

- **The profile under the video** is computed as before, as soon as the Copernicus tiles are there.
- **Offer of more detail:** afterwards the app asks the pipeline offline (`dem-plan`) whether national or regional blocks exist for the route. If so, it shows "Genauere Höhendaten verfügbar: <sources> (ca. X MB)" with a "Laden" button.
- **After that download** (`dem_download` with the project → `dem-fetch`), the profile is recomputed. The stamp `dem/.extras-updated` makes older profiles stale.
- **Incyclist export dialog:** shows the extra sources and their size. With "Fehlende Höhendaten beim Export laden" the export fetches them after the Copernicus tiles. If a source fails, the export still runs, with a note.
- **Attribution** lists only the sources actually used:
  - GPX `<metadata><desc>` and `rsm:attribution`;
  - `rsm:elevation` (for example `copernicus-glo30+fr_rgealti`);
  - the summary `elevation.sources`;
  - `video2gpx.json` `sources`;
  - LIESMICH ("Höhen: …" per source);
  - the Kartendaten page lists every source and its licence; Settings › About has a short line.
- **Settings › Kartendaten › Höhendaten:** one row per source directory, with its size and a "Löschen" button.

### LiDAR terrace

Since 22 December 2026 the heights come from the terrace the road lies on wherever usable laser terrain covers it ([ADR 0279](../../../docs/decisions/0279-video2gpx-terrace-profile.md)). Everything above and the road axis below then supply only the shape inside gaps. The code is `rsm/pipeline/terrace.py`, called from `export.corrected_elevation`.

1. Scan 5 m to either side of the road axis, one sample per metre every 5 m. Take the finest laser model first. Do not cross the middle between two arms of a hairpin.
2. Trace one level strip through the scans with the method of the side roads (`world_streets.terrace_path`).
3. Drop mapped bridges and tunnels with 15 m on both sides, pieces shorter than 25 m, and stations more than 4 m off a stiff fit through their surroundings.
4. Fill the gaps with the shape of the regular profile, shifted to meet the terrace at both ends.
5. Fit a robust spline with a stiffness of 35 m, then apply the 18 % limit.

Mean absolute grade difference in percentage points. The 15 rides are barometric recordings in the Drôme and around Marburg. Amalfi is compared with Strava.

| | Grade over | Before | Terrace |
|---|---:|---:|---:|
| 15 rides | 50 m | 0.62 | 0.52 |
| 15 rides | 200 m | 0.39 | 0.31 |
| Amalfi | 50 m | 0.93 | 0.68 |
| Amalfi | 200 m | 0.35 | 0.25 |
| Amalfi without the 3D road axis | 50 m | 1.54 | 0.77 |
| Amalfi without the 3D road axis | 200 m | 1.17 | 0.34 |

The 50 m grade improves on 14 of the 15 rides. Col de Pennes is slightly worse (0.77 against 0.75), with a terrace on 57 % of the road. The error of the total ascent stays about the same (2.7 against 2.3 %). Between 30 and 45 m the stiffness hardly changes these figures. It was chosen on the same rides. At 35 m a ramp of 4 m height and σ 60 m keeps 85 % of its height.

Repeat the comparison with recorded rides whose laser blocks are cached:

```sh
PYTHONPATH=. python tools/compare_terrace_profile.py --dem-dir "$DEM_DIR" ride.gpx
```

From `apps/video2gpx`, run the [terrace scenarios](../tests/elevation/terrace.feature) with `../../node_modules/.bin/cucumber-js --import tests/elevation/terrace.steps.mjs tests/elevation/terrace.feature` and `PYTHON` set as above.

### Local road axes in Campania

[Regione Campania DBGT](https://sit.regione.campania.it/carta-tecnica-regionale), survey 2020, edition 2024, CC BY 4.0. Use the municipal DBT_5K ZIPs. The converter reads the EL_STR_EL_STR_TRA_SG layer in ETRS89 / UTM 33N. It preserves Z, part boundaries and EL_STR_SED codes for ordinary roads, bridges and tunnels. Conversion uses pyogrio from requirements-osm.txt. The packaged sidecar needs no additional library.

From the route-shape-matching directory, set DEM_DIR to the Video2GPX dem folder and ARCHIVES to the directory containing the ZIPs. Supply the entire desired set of municipalities each time. The converter replaces the regional file atomically.

```sh
python tools/import_campania.py --dem-dir "$DEM_DIR" "$ARCHIVES"/*.zip
```

The cache is optional. Its path is `it_campania_dbgt/roads.npz` below the DEM folder. The offline source plan uses a 48-bit prefix of SHA-256 as its revision. Removing or replacing the cache invalidates affected profiles. An explicit RSM_DEM_SOURCES list must include it_campania_dbgt to use it. Copernicus remains the base requirement.

Every 5 m, the pipeline searches within 6 m of the driving line and 40 degrees of its tangent in either direction. A mapped tunnel requires a tunnel axis. Bridges favour a bridge axis. Ambiguous levels, missing or zero elevations and edges over 60 m interrupt direct support.

[Grade checks](../../../docs/decisions/0195-video2gpx-axis-grades.md) apply in both directions. Exclude road segments above 20% before using their elevations, including in the connected road graph. Check the projected 5 m grid for jumps over 20% and discard the two additional stations on either side of such a jump. For a grid step above 10% through 20%, require two other steps within two positions whose grades agree within four percentage points. An isolated steep step loses support. A steep station needs LiDAR support of at least 0.55 and agreement within four percentage points on both 25 m approaches to qualify for high confidence.

Only interpolate across gaps if the implied absolute grade is at most 10%. First bridge discarded steps over spans up to 50 m. Discard runs shorter than 50 m and runs where more than half of the stations were discarded. Then interpolate remaining gaps of up to 100 m. An 8 m Gaussian standard deviation suppresses vertex noise within each connected section. Long gaps keep the terrain shape with an adjustment for the endpoint offsets. The final grade limit still applies.

The elevation tab shows the axis samples and the fraction of the path supported by the axis including short interpolations. At transitions the source indicator describes the underlying profile before the height adjustment and final grade limit. Validate accuracy with independent measurements. This is a cartographic source and neither its vertices nor its tunnel interiors are guaranteed surveyed pavement heights.

### Checking the road level

The importer above also reads road surfaces, spot elevations, bridge and tunnel footprints and railway bridges when available. It keeps existing source codes and elevations in the road cache. The older two-array cache still works. To add the optional [MASE PST](https://sim.mase.gov.it/pst/) LiDAR-derived DTM 2×2, install Rasterio 1.5.2 in the conversion environment and supply all desired GeoTIFF ZIP deliveries together. Both imports can run in one command, with the municipal archives before the LiDAR flag.

```sh
python tools/import_campania.py --dem-dir "$DEM_DIR" --lidar "$DTM_ARCHIVES"/*.zip
```

The optional file is `it_mase_dtm/tiles.npz` below the DEM folder. As with the road cache, each import replaces that dataset. Supply north-up EPSG:4326 rasters with a common resolution and aligned pixel grid. The app expects the MASE DTM product, with voids marked. This is a terrain raster derived from laser measurements. No raw point cloud is required. The source plan tracks the cache content revision. A source allowlist must include it_mase_dtm for the terrain check.

1. For gaps or disputed axes, search between the two outer anchors along edges joined at three-dimensional nodes rounded to centimetres. Penalise deviations from the route tangent and reverse progress. Require a length within 20 percent of the route and a separation of at most 40 m at equal relative progress. The new XY alignment serves only to query heights.
2. On the route centre line, or the proposed replacement, sample every 5 m at lateral offsets of −4, −2, 0, 2 and 4 m. Interpolate at pixel centres. Each station distributes one vote over those samples. Search for the most strongly supported line across five cells (25 m), 50 m and 100 m. Regularise the height using squared second differences and downweight inconsistent anchors. Break at missing data. The chart shows points within 0.8 m of this line separately from other samples.
3. For a path replacement, require support of at least 0.45 at three quarters of its stations, a median absolute error below 1 m and a 90th percentile below 1.6 m at those stations. Replacing an already supported alignment also requires an improvement exceeding 1 m in median absolute error. In other uncovered sections, use sustained LiDAR support of at least 0.6 with compatible endpoints. Protect known decks and tunnels. The original terrain algorithm remains the fallback.
4. Compare the grade on the next 50 m to that on the previous 50 m. Integrate video pitch with triangular weights on the same interval. Both road flow and distant features need more than 70 percent coverage. Reject uncertain alignment, slow traffic, strong turns and disagreements above 3 percentage points. The signs must agree and the absolute mean must reach 1 percentage point. Video can flag a discrepancy above 5 percentage points. It never sets an absolute height.
5. Correct a suspected underpass only if a mapped railway bridge is within 1.5 m of the profile, the LiDAR line is over 3 m below that deck, the video contradicts the crest nearby and reliable anchors bracket the conflict within 250 m. Retain the endpoint heights, filter the interior over 7.5 m and respect the grade limit. Other conflicts remain visible. Spot heights on road surfaces serve as checks only.

A discarded grade can end a longer drift. Look for direct road and LiDAR heights within 0.35 m of each other at both ends of a 30–250 m stretch. Require a discrepancy of at least 1.5 m at a supported point. At least 80% of stations must have support of 0.45 or more and one of the central three terrain samples within 0.8 m of the fitted line. Reject a gap longer than four stations, missing anchor heights, protected structures, ambiguous roads, crossing levels or a video warning against the proposed line. Fit the LiDAR line to the endpoints and attribute the corrected interior to LiDAR.

The optional evidence section of version 2 diagnostics contains per-station method, conflict flags, ordinal confidence, source curves, samples and quality-filtered pitch changes. Low confidence includes unresolved conflicts. A direct axis over a mapped road surface or an axis corroborated by the DTM can receive high confidence. These classes are qualitative. They are not probabilities of correct elevation. The two pitch estimates come from the same camera.

For the local Amalfi check, compare km 0.71 (warn), 2.43 (preserve the deck), 23.75 (trace the descending road), 35.05 (preserve the low point), 60.975 (pass under the railway) and 61.15 (leave a disputed grade visible). Confirm GPX track segments, times and coordinates are unchanged. The regional data and private video stay outside the repository. Treat these thresholds as provisional until validated on additional routes.

## 7. Open

- Reference routes for CH, AT, South Tyrol, NRW, Bavaria and Spain.
- The `at_als_dtm` coverage boxes are coarse: they plan 243 blocks (all empty) for an Italian Dolomites route south of the border. Each becomes a `.none` marker after one request, but the plan overstates the download. A second Italian route.
- A fetcher for Slovenia, Trentino and the other open German Länder (§2).
- AW3D30: read and check the JAXA terms. If they allow it, enable it as a second fill (DEM_STUDY: Amalfi km 20–45 8.5 → 6.0 m with the mean of the two fills).
- Not yet run in the real app: the "Genauere Höhendaten" note and its download, and the export dialog line. The browser mock does not simulate extras.

## Resolving disagreements

Open a current result, choose Höhe and select an entry in “Zu prüfen”. The original, a curve matching the approach grades, a connected road, a LiDAR line, a video estimate and a combination are compared where available. Scores are agreement points out of 100. The two pitch estimates come from the same camera. Neither pitch alone nor the comparison GPX can authorise an automatic change.

Check that switching lines previews height and grade together. In manual mode double-click inside the highlighted interval, drag the new anchor vertically, compare linear and smooth interpolation, mark a measured sample as trusted or excluded and undo. The two boundary heights stay fixed. Save, reopen and check the same position in a GPX export. Keep the original to record a deliberate rejection, or reset the decision to return to the solver. Check that the open queue skips resolved entries. Recalculate with the same geometry and then change the local route. Only compatible decisions should reapply. Use copies for these tests.

### One proposal per section

The default view shows the comparison GPX and confidence strip when available. Turn on the road axis or LiDAR above the chart and check both elevation and grade. Open and close “Messdaten und Vergleich” and verify that the same comparisons stay selected while the raw samples disappear. In a disputed section, use “Jetzt prüfen” and compare the proposed height and 50 m grade with the saved profile. Close the preview and verify that the export is unchanged. Repeat, confirm the decision, reopen the project and verify the export. Check the original and a manual override under the extra options. Closing the source controls restores the simple view. Video2GPX never sends data to an AI service.

A proposal requires agreement of the end-to-end rise, adequate local sample coverage and a plausible transition to the road at both ends. The road levels remain fixed. A pure LiDAR offset warrants no change. A variable mismatch, gaps, ambiguous structures and contrary video evidence need particular care. The comparison GPX is excluded from all decisions and benchmarks.

### Confidence and review

The [decision index](../../../docs/decisions/0194-review-elevation-by-route.md) is computed on the 5 m grid. A fixed cutoff of 75 applies to every route. Verify that a clean project needs no action. Recompute the profile without opening the UI, compare cached and direct exports, and check that no author decisions have been created.

On the local Amalfi fixture with no saved edits, check the automatic grade at km 61.150 and the four corrections below. For queue navigation, use a project with several unresolved decisions. Use “Jetzt prüfen” and verify that the lowest confidence appears first. Make a choice and verify that the next case opens. Check that the queue disappears after the last choice. In “Messdaten und Vergleich”, enable “Alle Stellen anzeigen”, override a confident correction and reset it. Confirm the original automatic result returns.

### Second pass road cross sections

[ADR 0197](../../../docs/decisions/0197-video2gpx-cross-sections.md) adds a second check for open coverage and mismatch cases. Apply it only when local road axes and LiDAR are both available. Sample up to 8 m either side at 0.5 m intervals. The interpolated points still come from the same 2 m terrain grid. Count one median per station, favouring nearby 2 m strips with a height range up to 0.35 m.

- **Ramps.** Require a LiDAR conflict or a rejected axis grade. Search up to 120 m farther at either end for direct, unambiguous road heights. Keep the interval within 80–250 m and clear of neighbouring decisions. Limit each end offset to 1 m and the difference between offsets to 0.8 m. Prefer matching 25 m approach grades. Fit the anchor line between the two road heights. At least 85% of stations must agree with the anchor line within 0.45 m, with at most four consecutive misses.
- **Displaced road.** Require a connected ground-level axis on mapped road surface for at least 90% of stations where the route covers at most 50%. Require at least 5 m median displacement and at most 16 m maximum displacement. The axis must stay within 1.5 m of the chord between direct endpoints. Accept a chord of at most 2% over 80–300 m only with 80% support within 0.65 m and at most five consecutive misses.
- **Validation.** Exclude protected structures and conflicting road levels. Check the rounded line and its approaches against video direction. For ramps require a change of at least two percentage points somewhere in the 50 m grades. Require median absolute grade error on matching strips at most 0.65 percentage points and improvement of at least 0.5 points (0.5 and 0.25 respectively for chords). Require at least 0.25 points improvement across all measurable strips. Score each option on that same interval, deducting 20 points per percentage point of median absolute error from 100 down to zero. Apply the usual confidence index and 75-point cutoff.

Local Amalfi check using the 5 m grid without author edits. The error columns compare 50 m grades against all measurable strips in percentage points. They measure agreement with the local terrain data.

| Warning km | Corrected km | Matching stations | Before | After | Confidence |
| --- | --- | ---: | ---: | ---: | ---: |
| 24.490 | 24.465–24.740 | 49/56 | 0.68 | 0.11 | 88 |
| 36.270 | 36.155–36.325 | 33/35 | 1.89 | 0.41 | 94 |
| 45.430 | 45.385–45.555 | 35/35 | 2.80 | 0.20 | 98 |
| 47.670 | 47.600–47.755 | 32/32 | 1.54 | 0.22 | 98 |

Compare with the profile before this pass. Verify the other 30 decisions and all heights outside these intervals are identical. In **Alle Stellen anzeigen**, keep the original for each correction, rebuild, then reset each override. Verify that all four automatic profiles return and direct and cached GPX track points agree.
