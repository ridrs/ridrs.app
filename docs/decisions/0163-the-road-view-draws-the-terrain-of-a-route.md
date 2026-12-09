<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ADR 0163: The Road View Draws the Terrain of a Route

Status: proposed on 2026-12-10, on the maintainer's request (brief 20, T1–T10 accepted as recommended, the licence questions of T9 included).

## Context

The road view (ADR 0154, ADR 0160) draws the road of a GPX route on a plain. video2gpx has the best elevation models of a route's region (Copernicus GLO-30 everywhere, regional terrain models such as BEV ALS DTM 1 m or the South Tyrol DTM 2.5 m). On the Ötztaler, LiDAR terrain lies within ±1 m of the road's heights (median −0.03 m); GLO-30 lies more than 5 m above the road at 30 % of its points, so the road must be burned in.

## Decision

1. **A terrain file per route**, `terrain.pmtiles` beside `route.gpx` ([format](../formats/ridrs-route-terrain-v1.md)): Terrain-RGB tiles of Web Mercator in a corridor per zoom (z10 ±40 km, z12 ±10 km, z13 ±5 km, z15 ±1 km), written by video2gpx `route-terrain` (`rsm/pipeline/routeterrain.py`). On z15, within about 1 km of the road, the finest verified regional model with data, else GLO-30 (until 2026-12-09 from z13 on: farther out the fine models showed nothing the coarse one does not).
2. **The road burned in** along the road view's line (ADR 0160): flat 0.1 m under it within 5 m, a smoothstep over 20 m; not on bridges, and in tunnels only their first and last 25 m, so a tunnel's mouth lies in the open at the end of its cut. The line is sampled every whole metre of the GPX's haversine distance, as ridrs' track measures it; route-elevation's tunnels and bridges (km on its UTM grid, up to 0.1 % apart) are moved to that distance.
3. **Drawn in levels of detail** (`packages/road-view/src/terrain*.ts`): pieces on the tile grid down to z18, split while the eye is nearer than twice their size, 32 × 32 cells each, skirts along their edges; heights from the finest loaded tile, read by byte range. Coloured by height and slope, the earth's curvature applied, fog at 8 km, seen 30 km. With terrain no plain and no banks are drawn; without a terrain file the view is as before.
4. **Tunnels and bridges** (`Structures`, from the file's metadata, in m of the route): a tunnel is a tube over the road (walls 4.6 m, a vault rising 1.6 m more, 9 m wide) with a concrete portal of 2.5 m around each mouth; a bridge has a deck 1.2 m deep, railings either side (rails at 0.5 and 1.0 m, posts every 2.5 m) and piers every 40 m of the route reaching 80 m down, none within 10 m of its ends. Without a terrain file the road knows neither.
5. **Credits** of the sources are shown in the route world.
6. **View only**: physics, recording and FIT keep the GPX.
7. **From Scenic with the route** (stage 4, T7): the route editor uploads `terrain.pmtiles` in parts of 50 MB (a request to a worker carries at most 100 MB); Scenic keeps it in R2 only when it is a terrain of this format made for a line as long as the route's GPX, drops it when the GPX is replaced, and serves it also from a byte on. The catalog lists it as the route's `download.terrain` (`url`, `size`, `sha256`, `zooms`, `attribution`). `download-route-gpx` downloads it after the GPX into the route's folder; the route is kept only when both match their hashes. The offer's size is the GPX's and the terrain's, its credits name the terrain's sources after the GPX's. A route without terrain downloads as before.

**Libraries:** `pmtiles` 4.5.0 (BSD-3-Clause, pure ESM, reads PMTiles v3 by range) and `fast-png` 8.0.0 (MIT, pure ESM, decodes PNG in Node and the WebView alike, no colour management that would change Terrain-RGB values) in `@ridrs/road-view`; in video2gpx the Python `pmtiles` 3.8.1 (BSD-3-Clause) writes the file. Not chosen: decoding by `createImageBitmap` (colour conversion in WebKit, not headless), MBTiles (SQLite, no range reads), an own container.

## Consequences

- Ötztaler with the cached blocks only: 1264 tiles (z10 33, z12 107, z13 234, z15 890), 114 MB, 4 min, 390 MB peak. A full corridor fetch needs about 1 GB of regional blocks more (BEV 835 MB). Done on 2026-12-09: 889 MB fetched (5365 blocks), then 1264 tiles from GLO-30, BEV ALS DTM (706), the South Tyrol DTM (314) and TINITALY (213), 122 MB, 40 min, 740 MB peak. `pnpm check:route-terrain` on it: the terrain within 0.045 m of 0.1 m under the road at 95 % of 847 places (max 0.33 m); 10 of 26 tunnels longer than 60 m have no terrain above their middle (galleries, or the terrain model following the road through the mountain).
- Piers reach 80 m down whatever the valley's depth; the terrain hides what lies below it. A deeper valley shows their foot in the air.
- A route downloaded before its terrain was uploaded has none until it is downloaded again: the downloader does not fetch a terrain into a route already on the device.
- Open: frame time on the Mac; the Ötztaler terrain with the elevation report and a full fetch, uploaded to Scenic.
