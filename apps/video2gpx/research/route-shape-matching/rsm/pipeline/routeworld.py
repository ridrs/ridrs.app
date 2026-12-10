# SPDX-License-Identifier: AGPL-3.0-or-later
"""python -m rsm.pipeline route-world: the world along a route for ridrs' route scene (brief 21 stage 2, ADR 0168).

From a route GPX (as route-elevation writes it), a local OpenStreetMap extract and a surface model over the terrain model (nDSM):
  1. the road view's line (ADR 0160, routeterrain.smoothed_line) and corridors around it: BUILDINGS_M for buildings, TREES_M for trees;
  2. buildings: OSM's closed ways tagged building in the corridor, their height the nDSM's 90th percentile inside the footprint (else
     from building:levels, else DEFAULT_HEIGHT_M), their roof OSM's roof:shape (gabled, hipped, flat), else gable;
  3. trees: peaks of the nDSM above TREE_MIN_M on a 1 m grid, at least PEAK_M apart, not within BUILDING_CLEAR_M of a building; their
     height the nDSM at the peak, their crown CROWN_SHARE of it within CROWN_M;
  4. Mapbox vector tiles in one PMTiles v3 file, buildings at BUILDINGS_ZOOM and trees at TREES_ZOOM, each feature whole in the tile of
     its centre, with the layers, sources, their attributions and licences and the ODbL in its metadata
     (docs/formats/ridrs-route-world-v1.md). The world file is a database derived from OpenStreetMap: ODbL.
"""
from __future__ import annotations

import gzip
import json
import math
import tempfile
from pathlib import Path

import numpy as np

from . import VERSION
from .routeterrain import M_PER_DEG, smoothed_line, to_metres

BUILDINGS_M = 2000.0      # corridor of buildings: seen across a valley
TREES_M = 300.0           # corridor of single trees (stage 0: ~1 900 a km within it)
BUILDINGS_ZOOM = 14
TREES_ZOOM = 16
BUILDINGS_EXTENT = 8192   # 0.2 m a unit at z14 in the Alps: footprints to a few cm
TREES_EXTENT = 4096       # 0.1 m a unit at z16
DEFAULT_HEIGHT_M = 6.0    # a building without nDSM and without levels
LEVEL_M = 3.0
TREE_MIN_M = 3.0
PEAK_M = 5                # window of a peak (m): neighbouring crowns
BUILDING_CLEAR_M = 2.0    # no tree this close to a building's walls: its eaves and the nDSM's edge
CROWN_SHARE = 0.25
CROWN_M = (1.0, 6.0)
CHUNK_M = 500.0           # the nDSM is read in boxes of this size along the line
ROOFS = {"gabled": "gable", "hipped": "hip", "flat": "flat"}
OSM = {"name": "osm", "attribution": "© OpenStreetMap contributors", "licence": "ODbL-1.0"}


# ------------------------------------------------------------------ geometry
class Frame:
    """metres east and north of the line's start (equirectangular, as routeterrain), and back"""

    def __init__(self, lat0: float, lon0: float):
        self.lat0, self.lon0 = lat0, lon0
        self.k = math.cos(math.radians(lat0))

    def xy(self, lat, lon):
        return to_metres(lat, lon, self.lat0, self.lon0)

    def ll(self, x, y):
        return self.lat0 + np.asarray(y, float) / M_PER_DEG, self.lon0 + np.asarray(x, float) / (M_PER_DEG * self.k)


def corridor(line: dict, frame: Frame, radius: float):
    from shapely.geometry import LineString
    x, y = frame.xy(line["lat"], line["lon"])
    return LineString(np.column_stack([x[::5], y[::5]])).buffer(radius, 16)


# ------------------------------------------------------------------ OSM
def osm_buildings(pbf: Path, frame: Frame, area) -> list[dict]:
    """closed ways tagged building whose centre lies in `area` (metres of `frame`): id, ring (metres), tags; read in place"""
    import osmium
    from shapely.geometry import Polygon
    from shapely import prepared
    minx, miny, maxx, maxy = area.bounds
    lat_lo, lon_lo = frame.ll(minx, miny)
    lat_hi, lon_hi = frame.ll(maxx, maxy)
    inside = prepared.prep(area)
    out = []
    with tempfile.TemporaryDirectory(prefix="rsm_world_") as td:
        large = Path(pbf).stat().st_size > 64 * 1024 * 1024
        storage = f"sparse_file_array,{td}/nodes" if large else "flex_mem"
        fp = (osmium.FileProcessor(str(pbf), osmium.osm.NODE | osmium.osm.WAY).with_locations(storage)
              .with_filter(osmium.filter.KeyFilter("building")))
        for o in fp:
            if not o.is_way() or len(o.nodes) < 4 or o.nodes[0].ref != o.nodes[-1].ref:
                continue
            try:
                lat = np.array([n.lat for n in o.nodes]); lon = np.array([n.lon for n in o.nodes])
            except osmium.InvalidLocationError:
                continue
            if lat.max() < lat_lo or lat.min() > lat_hi or lon.max() < lon_lo or lon.min() > lon_hi:
                continue
            x, y = frame.xy(lat, lon)
            poly = Polygon(np.column_stack([x, y]))
            if not poly.is_valid or poly.area < 4.0 or not inside.contains(poly.centroid):
                continue
            out.append({"id": int(o.id), "poly": poly, "tags": {t.k: t.v for t in o.tags}})
    out.sort(key=lambda b: b["id"])
    return out


def levels_height(tags: dict) -> float | None:
    try:
        return float(tags["height"].split()[0])
    except (KeyError, ValueError, IndexError):
        pass
    try:
        return float(tags["building:levels"]) * LEVEL_M + LEVEL_M / 2
    except (KeyError, ValueError):
        return None


# ------------------------------------------------------------------ nDSM
def sample_grid(ndsm, frame: Frame, x0: float, y0: float, w: int, h: int) -> np.ndarray:
    """the nDSM on the 1 m grid of the frame (cell centres at whole metres + 0.5), rows from the north; NaN where unknown"""
    X, Y = np.meshgrid(x0 + 0.5 + np.arange(w), y0 + h - 0.5 - np.arange(h))
    lat, lon = frame.ll(X.ravel(), Y.ravel())
    return np.asarray(ndsm(lat, lon), float).reshape(h, w)


def building_heights(buildings, ndsm, frame: Frame) -> None:
    """per building: its height (the nDSM's 90th percentile inside its footprint) and its roof"""
    import shapely
    for b in buildings:
        minx, miny, maxx, maxy = b["poly"].bounds
        x0, y0 = math.floor(minx), math.floor(miny)
        w, h = int(math.ceil(maxx)) - x0 + 1, int(math.ceil(maxy)) - y0 + 1
        z = sample_grid(ndsm, frame, x0, y0, w, h)
        X, Y = np.meshgrid(x0 + 0.5 + np.arange(w), y0 + h - 0.5 - np.arange(h))
        m = shapely.contains_xy(b["poly"], X, Y) & np.isfinite(z)
        height = float(np.percentile(z[m], 90)) if m.sum() >= 4 else None
        if height is None or height < 2.0:
            height = levels_height(b["tags"]) or DEFAULT_HEIGHT_M
        b["height"] = round(height, 1)
        b["roof"] = ROOFS.get(b["tags"].get("roof:shape", ""), "gable")


def trees(line: dict, ndsm, frame: Frame, area, buildings) -> list[dict]:
    """the nDSM's peaks above TREE_MIN_M in `area`, clear of buildings; place (metres), height, crown"""
    import shapely
    from scipy import ndimage
    clear = shapely.unary_union([b["poly"] for b in buildings]).buffer(BUILDING_CLEAR_M) if buildings else None
    x, y = frame.xy(line["lat"], line["lon"])
    pad = PEAK_M + 3
    found: dict[tuple[int, int], tuple[float, float, float]] = {}
    for s0 in np.arange(0.0, len(x), CHUNK_M):
        i0, i1 = int(s0), min(len(x), int(s0 + CHUNK_M) + 1)
        r = TREES_M
        bx0 = math.floor(x[i0:i1].min() - r); by0 = math.floor(y[i0:i1].min() - r)
        bx1 = math.ceil(x[i0:i1].max() + r); by1 = math.ceil(y[i0:i1].max() + r)
        X0, Y0 = bx0 - pad, by0 - pad
        w, h = bx1 - bx0 + 2 * pad, by1 - by0 + 2 * pad
        z = sample_grid(ndsm, frame, X0, Y0, w, h)
        zf = np.nan_to_num(z, nan=0.0)
        sm = ndimage.gaussian_filter(zf, 1.0)
        top = ndimage.maximum_filter(zf, size=3)
        peaks = (sm > TREE_MIN_M) & (sm == ndimage.maximum_filter(sm, size=PEAK_M))
        peaks[:pad] = peaks[-pad:] = False
        peaks[:, :pad] = peaks[:, -pad:] = False
        # a peak may be a plateau of cells: one tree, at its cells' centre, as high as the highest cell around it
        lab, n = ndimage.label(peaks, structure=np.ones((3, 3)))
        if n == 0:
            continue
        idx = np.arange(1, n + 1)
        centres = np.asarray(ndimage.center_of_mass(peaks, lab, idx), float).reshape(-1, 2)
        tops = np.asarray(ndimage.maximum(top, lab, idx), float)
        px = X0 + 0.5 + centres[:, 1]
        py = Y0 + h - 0.5 - centres[:, 0]
        for cx, cy, ht in zip(px.tolist(), py.tolist(), tops.tolist()):
            key = (int(math.floor(cx)), int(math.floor(cy)))
            if key in found:
                continue
            found[key] = (cx, cy, ht)
    pts = np.array([v for _, v in sorted(found.items())], float).reshape(-1, 3)
    keep = shapely.contains_xy(area, pts[:, 0], pts[:, 1]) if len(pts) else np.zeros(0, bool)
    if clear is not None and len(pts):
        keep &= ~shapely.contains_xy(clear, pts[:, 0], pts[:, 1])
    out = []
    for cx, cy, ht in pts[keep]:
        out.append({"x": cx, "y": cy, "height": round(float(ht), 1),
                    "crown": round(float(np.clip(CROWN_SHARE * ht, *CROWN_M)), 1)})
    for i, t in enumerate(out):
        t["id"] = i + 1
    return out


class SurfaceModel:
    """the nDSM (surface model minus terrain model) at 1 m, cached in the DEM directory: per place the first pair that has data,
    BEV's ALS models in Austria (CC BY 4.0, by demsrc's COG reader), then South Tyrol's LiDAR models (0.5 m by WCS, averaged to
    1 m, CC0); NaN elsewhere. Blocks are fetched where `prepare` is asked for: the trees' corridor and the buildings."""

    def __init__(self, dem_dir: Path, fetch: bool = True):
        import dataclasses
        from . import demsrc as S
        at = S.SOURCES["at_als_dtm"]
        bz = S.SOURCES["it_bz_dtm"]
        bz_params = bz.extra["params"]
        self.pairs = [
            (dataclasses.replace(
                at, name="at_als_dsm_1m", res_m=1.0, kind="dsm", dsm=True, title="ALS DSM Austria 1 m (BEV)",
                attribution="ALS DSM (c) BEV - Bundesamt fuer Eich- und Vermessungswesen, CC BY 4.0",
                extra=dict(file=at.extra["file"], url=lambda fid: f"https://data.bev.gv.at/download/ALS/DSM/20250915/ALS_DSM_CRS3035RES50000m{fid}.tif")),
             dataclasses.replace(at, name="at_als_dtm_1m", res_m=1.0)),
            (dataclasses.replace(
                bz, name="it_bz_dsm_1m", res_m=1.0, kind="dsm", dsm=True, block_m=500.0, est_block_bytes=900_000,
                title="DSM 0.5 m South Tyrol (LiDAR, Autonomous Province of Bolzano), at 1 m",
                attribution="DSM 0.5 m (c) Autonome Provinz Bozen - Suedtirol, CC0 1.0",
                extra=dict(coverage="p_bz-Elevation__DigitalElevationModel-0.5m", params=bz_params)),
             dataclasses.replace(
                bz, name="it_bz_dtm_1m", res_m=1.0, block_m=500.0, est_block_bytes=900_000,
                title="DTM 0.5 m South Tyrol (LiDAR, Autonomous Province of Bolzano), at 1 m",
                attribution="DTM 0.5 m (c) Autonome Provinz Bozen - Suedtirol, CC0 1.0",
                extra=dict(coverage="p_bz-Elevation__DigitalTerrainModel-0.5m", params=bz_params))),
        ]
        self.dir, self.fetch = Path(dem_dir), fetch
        self._open = None
        self._gave = [0] * len(self.pairs)
        self.fetched = {}

    def prepare(self, lat, lon, progress=lambda _k, _n: None) -> None:
        """fetches the missing blocks of each pair, the next pair only where the ones before have no data"""
        if not self.fetch:
            return
        lat, lon = np.asarray(lat, float), np.asarray(lon, float)
        todo = np.ones(len(lat), bool)
        for dsm, dtm in self.pairs:
            inside = todo & dsm.covers(lon, lat)
            for src in (dtm, dsm):
                keys = src.blocks(lon[inside], lat[inside]) if inside.any() else []
                missing = [k for k in keys if src.state(self.dir, k) == "missing"]
                got = 0
                for i, k in enumerate(missing):
                    progress(i, len(missing))
                    got += src.fetch(self.dir, k)
                self.fetched[src.name] = dict(blocks=len(keys), fetched=len(missing), bytes=got)
            if inside.any():
                self._open = None
                todo[inside] &= ~np.isfinite(self._pair(self.pairs.index((dsm, dtm)), lat[inside], lon[inside]))

    def _pair(self, i, lat, lon):
        if self._open is None:
            self._open = [None] * len(self.pairs)
        if self._open[i] is None:
            dsm, dtm = self.pairs[i]
            self._open[i] = (dsm.open(self.dir), dtm.open(self.dir))
        dsm, dtm = self._open[i]
        return dsm.sample(lat, lon) - dtm.sample(lat, lon)

    def __call__(self, lat, lon):
        lat, lon = np.asarray(lat, float), np.asarray(lon, float)
        z = np.full(len(lat), np.nan)
        for i, (dsm, _dtm) in enumerate(self.pairs):
            todo = ~np.isfinite(z) & dsm.covers(lon, lat)
            if not todo.any():
                continue
            got = self._pair(i, lat[todo], lon[todo])
            self._gave[i] += int(np.isfinite(got).sum())
            z[todo] = got
        return z

    def sources(self) -> list[dict]:
        """the sources of the pairs that gave heights so far, for the credits"""
        return [{"name": s.name, "attribution": s.attribution, "licence": s.licence}
                for i, pair in enumerate(self.pairs) if self._gave[i] for s in pair]


def corridor_points(line: dict, frame: Frame, radius: float, every: float = 100.0):
    """points every `every` m within `radius` of the line (lat, lon): where the nDSM's blocks are fetched"""
    from .routeterrain import corridor_points as along
    return along(line, radius, every)


# ------------------------------------------------------------------ tiles
def tile_frac(lat, lon, z: int):
    n = 2 ** z
    phi = np.radians(np.asarray(lat, float))
    return (np.asarray(lon, float) + 180.0) / 360.0 * n, (1 - np.log(np.tan(phi) + 1 / np.cos(phi)) / math.pi) / 2 * n


def encode_tiles(features: list[dict], name: str, zoom: int, extent: int, frame: Frame) -> dict[tuple[int, int], bytes]:
    """per tile of its centre: the features (geometry in metres of `frame`) as one gzipped MVT layer"""
    import mapbox_vector_tile
    from shapely.geometry import Point, Polygon
    by: dict[tuple[int, int], list] = {}
    for f in features:
        g = f["geom"]
        c = g.centroid if g.geom_type != "Point" else g
        clat, clon = frame.ll(c.x, c.y)
        fx, fy = tile_frac(clat, clon, zoom)
        tx, ty = int(math.floor(fx)), int(math.floor(fy))

        def to_tile(xs, ys):
            la, lo = frame.ll(np.asarray(xs), np.asarray(ys))
            ux, uy = tile_frac(la, lo, zoom)
            return np.column_stack([(ux - tx) * extent, (uy - ty) * extent])

        if g.geom_type == "Point":
            p = to_tile([g.x], [g.y])[0]
            geom = Point(p[0], p[1])
        else:
            ex = np.asarray(g.exterior.coords)
            geom = Polygon(to_tile(ex[:, 0], ex[:, 1]))
        by.setdefault((tx, ty), []).append({"geometry": geom, "properties": f["properties"], "id": f["id"]})
    out = {}
    for (tx, ty), feats in sorted(by.items()):
        data = mapbox_vector_tile.encode([{"name": name, "features": feats}],
                                         default_options={"extents": extent, "y_coord_down": True, "quantize_bounds": None})
        out[(tx, ty)] = gzip.compress(data, mtime=0)
    return out


# ------------------------------------------------------------------ the file
def route_world(gpx: Path, dest: Path, pbf: Path, ndsm, surface_sources, report: Path | None = None, emit=None) -> dict:
    """writes dest (PMTiles v3, MVT) for the route GPX; returns a report. `ndsm(lat, lon) -> heights over the terrain (m, NaN unknown)`;
    `surface_sources` are its sources ({name, attribution, licence}) for the credits, or a function giving them once the
    nDSM was read (only the sources that gave heights)."""
    from pmtiles.tile import Compression, TileType, zxy_to_tileid
    from pmtiles.writer import Writer
    from shapely.geometry import Point
    from .routeele import read_gpx
    say = emit or (lambda _o: None)
    prog = lambda pct, phase: say({"type": "step", "id": "route-world", "index": 1, "of": 1, "state": "running", "pct": round(float(pct), 1), "phase": phase})

    R = read_gpx(Path(gpx))
    if not np.isfinite(R["ele"]).all():
        raise ValueError("the route GPX needs a height at every point (run route-elevation first)")
    line = smoothed_line(R["lat"], R["lon"], R["ele"])
    frame = Frame(line["lat0"], line["lon0"])
    prog(2, "osm buildings")
    near = corridor(line, frame, BUILDINGS_M)
    buildings = osm_buildings(Path(pbf), frame, near)
    if hasattr(ndsm, "prepare"):
        plat, plon = corridor_points(line, frame, TREES_M + 50.0, every=50.0)
        if buildings:
            c = np.array([[b["poly"].centroid.x, b["poly"].centroid.y] for b in buildings])
            blat, blon = frame.ll(c[:, 0], c[:, 1])
            plat, plon = np.concatenate([plat, blat]), np.concatenate([plon, blon])
        ndsm.prepare(plat, plon, lambda k, n: prog(10 + 30 * k / max(n, 1), "download surface model"))
    prog(40, "building heights")
    building_heights(buildings, ndsm, frame)
    prog(50, "trees")
    found = trees(line, ndsm, frame, corridor(line, frame, TREES_M), buildings)

    layers = [
        ("buildings", BUILDINGS_ZOOM, BUILDINGS_EXTENT, BUILDINGS_M,
         [{"geom": b["poly"], "id": b["id"], "properties": {"height": b["height"], "roof": b["roof"]}} for b in buildings]),
        ("trees", TREES_ZOOM, TREES_EXTENT, TREES_M,
         [{"geom": Point(t["x"], t["y"]), "id": t["id"], "properties": {"height": t["height"], "crown": t["crown"]}} for t in found]),
    ]
    prog(80, "tiles")
    dest = Path(dest)
    part = dest.with_name(dest.name + ".part")
    written = bytes_ = 0
    try:
        with open(part, "wb") as f:
            w = Writer(f)
            tiles = {}
            for name, zoom, extent, _r, feats in layers:
                for (tx, ty), data in encode_tiles(feats, name, zoom, extent, frame).items():
                    tiles[zxy_to_tileid(zoom, tx, ty)] = data
            for tid in sorted(tiles):
                w.write_tile(tid, tiles[tid])
                written += 1
                bytes_ += len(tiles[tid])
            pad = BUILDINGS_M
            dlat = pad / M_PER_DEG
            dlon = pad / (M_PER_DEG * frame.k)
            lat_all, lon_all = line["lat"], line["lon"]
            header = {
                "tile_type": TileType.MVT, "tile_compression": Compression.GZIP,
                "min_lon_e7": int((lon_all.min() - dlon) * 1e7), "min_lat_e7": int((lat_all.min() - dlat) * 1e7),
                "max_lon_e7": int((lon_all.max() + dlon) * 1e7), "max_lat_e7": int((lat_all.max() + dlat) * 1e7),
                "center_zoom": TREES_ZOOM, "center_lon_e7": int(lon_all[0] * 1e7), "center_lat_e7": int(lat_all[0] * 1e7),
            }
            meta = {
                "format": "ridrs-route-world", "version": 1, "licence": "ODbL-1.0",
                "layers": [{"name": n, "zoom": z, "corridor_m": r, "features": len(fs)} for n, z, _e, r, fs in layers],
                "vector_layers": [{"id": n, "minzoom": z, "maxzoom": z,
                                   "fields": {"height": "Number", "roof": "String"} if n == "buildings" else {"height": "Number", "crown": "Number"}}
                                  for n, z, _e, _r, _f in layers],
                "sources": [OSM, *(surface_sources() if callable(surface_sources) else surface_sources)],
                "length_m": round(line["length"], 1), "generator": f"video2gpx route-world {VERSION}",
            }
            w.finalize(header, meta)
        part.replace(dest)
    finally:
        if part.exists():
            part.unlink()
    rep = dict(input=str(gpx), dest=str(dest), length_m=round(line["length"], 1), buildings=len(buildings), trees=len(found),
               tiles=written, bytes=bytes_, size=dest.stat().st_size, sources=meta["sources"],
               roofs={k: sum(1 for b in buildings if b["roof"] == k) for k in ("gable", "hip", "flat")})
    if report is not None:
        Path(report).write_text(json.dumps(rep, indent=1, ensure_ascii=False, default=float), encoding="utf-8")
    prog(100, "done")
    return rep

