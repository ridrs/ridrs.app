<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ridrs route terrain, version 1

The terrain around a GPX route, for the road view of the route world (brief 20, ADR 0163). video2gpx's `route-terrain` writes it as `terrain.pmtiles` beside a route's `route.gpx`; Scenic may offer it for download with the route. Without it the road view draws today's plain.

- **Container:** one [PMTiles v3](https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md) file. Tile type PNG, tile compression none, internal compression gzip. A reader reads the header and the directories, then single tiles by byte range.
- **Tiles:** Web Mercator, XYZ numbering, 256 × 256 px. Only tiles that come within a zoom's corridor of the route are in the file; a tile that is missing has no terrain there.
- **Heights:** Terrain-RGB, as Mapbox defines it: `height = -10000 + (R × 65536 + G × 256 + B) × 0.1` metres above sea level, per pixel centre. Voids in the sources are filled from the nearest pixel with a height.

## Zooms

| Zoom | Corridor (either side of the route) | Pixel at 47° N |
|-----:|------------------------------------:|---------------:|
| 10 | 40 km | 104 m |
| 12 | 10 km | 26 m |
| 13 | 5 km | 13 m |
| 15 | 1 km | 3.3 m |

A reader takes, for each place, the finest zoom it has a tile for.

## Heights and the road

- **Sources:** per pixel the finest verified regional terrain model that has data there (for example BEV ALS DTM 1 m in Austria, the South Tyrol DTM 2.5 m) on the finest zoom, within about 1 km of the road; elsewhere and on the coarser zooms Copernicus GLO-30. The metadata lists every source used with its attribution and licence.
- **The road burned in:** from zoom 13 on the terrain is flattened along the road view's line (ADR 0160: the GPX sampled at every whole metre of its haversine distance on a sphere of 6 371 008.8 m, as ridrs' track measures it, place smoothed with σ 6 m, height with σ 25 m). Within `flat_m` (5 m, at least the pixel's half diagonal) of the line the terrain lies `below_m` (0.10 m) under the line's height; over the next `blend_m` (20 m) it is blended into the terrain with a smoothstep. Bridges are not burned: the valley stays below them. In a tunnel only the first and last `portal_m` (25 m) are burned, so the cut runs into the mountain and the tunnel's mouth lies in the open; beyond, the mountain stays.

## Metadata

The PMTiles JSON metadata:

```json
{
  "format": "ridrs-route-terrain",
  "version": 1,
  "encoding": "terrain-rgb",
  "zooms": [{ "zoom": 10, "corridor_m": 40000 }, { "zoom": 12, "corridor_m": 10000 }, { "zoom": 13, "corridor_m": 5000 }, { "zoom": 15, "corridor_m": 1000 }],
  "burn": { "line_sigma_m": 6, "height_sigma_m": 25, "flat_m": 5, "blend_m": 20, "below_m": 0.1, "portal_m": 25, "from_zoom": 13 },
  "tunnels": [[12.345, 12.910]],
  "bridges": [[40.100, 40.180]],
  "sources": [{ "name": "at_als_dtm", "tiles": 612, "attribution": "…", "licence": "CC-BY-4.0" }],
  "length_m": 228912.4,
  "generator": "video2gpx route-terrain …"
}
```

- `tunnels`, `bridges`: stretches of the route as `[km_from, km_to]` of the GPX's haversine distance (as ridrs measures the route), from route-elevation's report (whose km count its UTM grid).
- `sources`: every source used, with the number of tiles it gave heights to. A client shows the attributions wherever it shows the terrain (LICENSING.md).

A reader checks `format` and `version` first and ignores a file of another format or a higher major version. Fields it does not know it ignores.
