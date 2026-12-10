<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# ridrs route world, version 1

The world along a GPX route: buildings and single trees, for the route world's scene (brief 21 stage 2, ADR 0168). video2gpx's `route-world` writes it as `world.pmtiles` beside a route's `route.gpx` and `terrain.pmtiles`. It is drawn only on the terrain: without a terrain file a route has no world. It only draws; the ride keeps its GPX.

- **Container:** one [PMTiles v3](https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md) file. Tile type MVT ([Mapbox Vector Tile 2.1](https://github.com/mapbox/vector-tile-spec/tree/master/2.1)), tile compression gzip, internal compression gzip. A reader reads the header and the directories, then single tiles by byte range.
- **Tiles:** Web Mercator, XYZ numbering. Each layer lies on one zoom. **Each feature lies whole in the tile of its centre** (a building's footprint may reach beyond the tile's extent, which MVT allows), so a reader reads each feature once and never joins pieces.
- **Licence:** a database derived from OpenStreetMap: offered under the [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) (`licence` in the metadata), credited "© OpenStreetMap contributors" with the surface model's sources.

## Layers

| Layer | Zoom | Extent | Corridor (either side of the road view's line) | Geometry | Properties |
|-------|-----:|-------:|-----------------------------------------------:|----------|------------|
| `buildings` | 14 | 8192 | 2 km | polygon: the footprint, outer ring only | `height` (m from the ground to the roof's top), `roof` (`gable`, `hip`, `flat`) |
| `trees` | 16 | 4096 | 300 m | point | `height` (m from the foot to the top), `crown` (m of the crown's radius) |

A feature's `id` is stable for the same inputs: a building's is its OpenStreetMap way id, a tree's its number in the order of its place.

- **The surface model:** the nDSM is the surface model minus the terrain model at 1 m, per place from the first source that has data there (in version 1 BEV's ALS models in Austria, then South Tyrol's LiDAR models); a source is credited only where it gave heights.
- **Buildings:** OpenStreetMap's closed ways tagged `building` whose centre lies in the corridor. Height: the 90th percentile of the surface model over the terrain model (nDSM) inside the footprint, on a 1 m grid; else `height` or `building:levels` × 3 m + 1.5 m; else 6 m. Roof: `roof:shape` `gabled`, `hipped` or `flat`; else gable. Relations (multipolygon buildings) are not in version 1.
- **Trees:** the nDSM's peaks over 3 m on a 1 m grid (smoothed with σ 1 m, a peak the highest within 5 m; a plateau of equal cells is one tree at its centre), not within 2 m of a building. Height: the highest nDSM cell around the peak. Crown: a quarter of the height, within 1 to 6 m.

## Metadata

```json
{
  "format": "ridrs-route-world", "version": 1, "licence": "ODbL-1.0",
  "layers": [{ "name": "buildings", "zoom": 14, "corridor_m": 2000, "features": 1336 },
             { "name": "trees", "zoom": 16, "corridor_m": 300, "features": 7331 }],
  "vector_layers": [ ... ],
  "sources": [{ "name": "osm", "attribution": "© OpenStreetMap contributors", "licence": "ODbL-1.0" },
              { "name": "at_als_dsm_1m", "attribution": "ALS DSM (c) BEV ...", "licence": "CC BY 4.0" }, ...],
  "length_m": 2999.6, "generator": "video2gpx route-world ..."
}
```

A reader shows each source's `attribution` once, with the `licence`.

## Readers

- `@ridrs/road-view`'s `World` (`packages/road-view/src/world.ts`): `around(place, radius)` gives the buildings and trees whose centre lies within the radius; `groundOf(terrain, building)` the lowest ground under its walls (its corners and every 2 m along them).
- Godot's route scene (`apps/godot-route/world.gd`), held to the reader by `pnpm check:godot-route`.
