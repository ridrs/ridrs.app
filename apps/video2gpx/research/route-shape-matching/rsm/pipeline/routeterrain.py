# SPDX-License-Identifier: AGPL-3.0-or-later
"""python -m rsm.pipeline route-terrain: the terrain around a route for ridrs' road view (brief 20, ADR 0163).

From a route GPX (as route-elevation writes it) and the elevation sources of demsrc:
  1. the road view's line (ADR 0160): the GPX every metre, its place smoothed with sigma 6 m and its height with sigma 25 m, continued
     beyond its ends by point reflection, so the road ridrs draws and the strip burned here lie on the same line;
  2. Web Mercator tiles (XYZ, 256 px) in a corridor around the line per zoom: z10 +-40 km, z12 +-10 km, z13 +-5 km, z15 +-1 km;
  3. per pixel the best height: the finest regional terrain model (kind dtm) that has data there on z15 (+-1 km), else Copernicus GLO-30;
  4. from z13 on the road burned in: flat at the line's height (BELOW_M under it) within FLAT_M, blended into the terrain over BLEND_M;
     not in tunnels and on bridges (their stretches from route-elevation's report);
  5. Terrain-RGB PNG (Mapbox encoding, 0.1 m) in one PMTiles v3 file, with the sources, their attributions and licences, the zooms,
     the burn's numbers and the tunnels and bridges in its metadata (docs/formats/ridrs-route-terrain-v1.md).
"""
from __future__ import annotations

import json
import math
import struct
import zlib
from pathlib import Path

import numpy as np

from . import VERSION

ZOOMS = ((10, 40000.0), (12, 10000.0), (13, 5000.0), (15, 1000.0))
LINE_SIGMA_M = 6.0        # ADR 0160: the road view's line
HEIGHT_SIGMA_M = 25.0
FLAT_M = 5.0              # half width of the flat strip: 3 m of road and room for the smoothed line
BLEND_M = 20.0            # over which the strip is blended into the terrain (cut and fill)
BELOW_M = 0.10            # the strip lies this far below the line: the road is drawn on it
PORTAL_M = 25.0           # the cut runs this far into a tunnel at either end: its mouth (the road view's portal) lies in the open
EARTH_RADIUS_M = 6_371_008.8   # ridrs' track (packages/ride): its distances are haversine on this sphere
BURN_FROM_ZOOM = 13       # coarser tiles lie beyond the road the view draws (1.8 km ahead)
DTM_FROM_ZOOM = 15        # regional terrain models only on the finest zoom (+-1 km of the road); farther out GLO-30 is fine enough
TILE = 256
EARTH_M = 40075016.68557849
M_PER_DEG = 111_195.0     # haversine metres per degree of latitude, as the line's distance


# ------------------------------------------------------------------ the line
def to_metres(lat, lon, lat0, lon0):
    """metres east and north of (lat0, lon0), equirectangular: enough for a corridor of tens of km"""
    k = math.cos(math.radians(lat0))
    return (np.asarray(lon, float) - lon0) * M_PER_DEG * k, (np.asarray(lat, float) - lat0) * M_PER_DEG


def smoothed_line(lat, lon, ele) -> dict:
    """the road view's line (ADR 0160, packages/road-view/src/line.ts): samples at every whole metre of the GPX's distance (haversine,
    as ridrs' track), the GPX continued beyond its ends by point reflection over the distance, place smoothed with LINE_SIGMA_M and
    height with HEIGHT_SIGMA_M (Gaussians truncated at 3 sigma); from 0 to ceil(length) m"""
    lat, lon, ele = (np.asarray(v, float) for v in (lat, lon, ele))
    lat0, lon0 = float(lat[0]), float(lon[0])
    s = haversine_arc(lat, lon)                   # the distance ridrs' track has: the road view's line keeps it
    keep = np.concatenate([[True], np.diff(s) > 1e-9])
    s, lat, lon, ele = s[keep], lat[keep], lon[keep], ele[keep]
    L = float(s[-1])
    reach = int(math.ceil(3 * HEIGHT_SIGMA_M))
    k = np.arange(-reach, int(math.ceil(L)) + reach + 1, dtype=float)

    def raw(v):
        at = lambda d: np.interp(d, s, v)
        out = at(np.clip(k, 0.0, L))
        lo, hi = k < 0, k > L
        out[lo] = 2 * v[0] - at(np.minimum(L, -k[lo]))
        out[hi] = 2 * v[-1] - at(np.maximum(0.0, 2 * L - k[hi]))
        return out

    def smooth(v, sigma):
        r = int(math.ceil(3 * sigma))
        w = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
        w /= w.sum()
        return np.convolve(raw(v), w, mode="valid")[reach - r: len(k) - 2 * r - (reach - r)]

    n = len(k) - 2 * reach
    sl, so, sz = smooth(lat, LINE_SIGMA_M)[:n], smooth(lon, LINE_SIGMA_M)[:n], smooth(ele, HEIGHT_SIGMA_M)[:n]
    return dict(s=k[reach:reach + n], lat=sl, lon=so, z=sz, lat0=lat0, lon0=lon0, length=L)


def haversine_arc(lat, lon) -> np.ndarray:
    """m along the points, haversine on ridrs' sphere, as ridrs' track measures a route"""
    p = np.radians(np.asarray(lat, float))
    dl = np.radians(np.diff(np.asarray(lon, float)))
    h = np.sin(np.diff(p) / 2) ** 2 + np.cos(p[:-1]) * np.cos(p[1:]) * np.sin(dl / 2) ** 2
    return np.concatenate([[0.0], np.cumsum(2 * EARTH_RADIUS_M * np.arcsin(np.sqrt(np.minimum(1.0, h))))])


def utm_arc(lat, lon) -> np.ndarray:
    """m along the points on route-elevation's UTM grid, which its report's km count"""
    from pyproj import Transformer
    from .routeele import arc, utm_crs
    x, y = Transformer.from_crs(4326, utm_crs(lat, lon), always_xy=True).transform(np.asarray(lon, float), np.asarray(lat, float))
    return arc(np.column_stack([x, y]))


def to_line_km(stretches, lat, lon) -> list[list[float]]:
    """route-elevation's [km_from, km_to] (UTM grid) as km of the line (haversine, ridrs' track): up to 0.1 % apart"""
    if not stretches:
        return []
    u, h = utm_arc(lat, lon), haversine_arc(lat, lon)
    return [[round(float(np.interp(a * 1000.0, u, h)) / 1000.0, 4), round(float(np.interp(b * 1000.0, u, h)) / 1000.0, 4)]
            for a, b in stretches]


# ------------------------------------------------------------------ tiles
def tile_of(lat: float, lon: float, z: int) -> tuple[int, int]:
    n = 2 ** z
    x = (lon + 180.0) / 360.0 * n
    y = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n
    return int(math.floor(x)), int(math.floor(y))


def pixel_of(lat: float, lon: float, z: int, tx: int, ty: int) -> tuple[int, int]:
    n = 2 ** z
    x = (lon + 180.0) / 360.0 * n
    y = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n
    return int(min(TILE - 1, max(0, math.floor((x - tx) * TILE)))), int(min(TILE - 1, max(0, math.floor((y - ty) * TILE))))


def tile_pixels(z: int, tx: int, ty: int) -> tuple[np.ndarray, np.ndarray]:
    """latitudes and longitudes of the pixel centres of a tile, TILE x TILE, rows from north"""
    n = 2 ** z
    f = (np.arange(TILE) + 0.5) / TILE
    lon = (tx + f) / n * 360.0 - 180.0
    lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * (ty + f) / n))))
    LO, LA = np.meshgrid(lon, lat)
    return LA, LO


def tiles_along(line: dict, zooms=ZOOMS) -> list[tuple[int, int, int]]:
    """the tiles (z, x, y) of each zoom whose square comes within its corridor of the line, in zoom then tile-id order"""
    out = []
    for z, r in zooms:
        n = 2 ** z
        size = EARTH_M * math.cos(math.radians(float(np.mean(line["lat"])))) / n   # m per tile at the route's latitude
        stride = max(1, int(size / 4))
        found: set[tuple[int, int]] = set()
        for la, lo in zip(line["lat"][::stride], line["lon"][::stride]):
            fx = (lo + 180.0) / 360.0 * n
            fy = (1 - math.log(math.tan(math.radians(la)) + 1 / math.cos(math.radians(la))) / math.pi) / 2 * n
            reach = int(math.ceil(r / size)) + 1
            bx, by = int(math.floor(fx)), int(math.floor(fy))
            for dx in range(-reach, reach + 1):
                for dy in range(-reach, reach + 1):
                    tx, ty = bx + dx, by + dy
                    nx, ny = min(max(fx, tx), tx + 1), min(max(fy, ty), ty + 1)
                    if math.hypot(nx - fx, ny - fy) * size <= r + stride:
                        found.add((tx, ty))
        out += [(z, x, y) for x, y in found]
    from pmtiles.tile import zxy_to_tileid
    return sorted(out, key=lambda t: zxy_to_tileid(*t))


# ------------------------------------------------------------------ the road burned in
class Burner:
    """flattens the terrain along the line: at the line's height within `flat`, blended out over `blend`; not on bridges, nor in tunnels
    beyond PORTAL_M from their ends. Stretches in km of the line."""

    def __init__(self, line: dict, tunnels, bridges):
        from scipy.spatial import cKDTree
        self.line = line
        self.x, self.y = to_metres(line["lat"], line["lon"], line["lat0"], line["lon0"])
        self.tree = cKDTree(np.column_stack([self.x, self.y]))
        skip = np.zeros(len(line["s"]), bool)
        for a, b in tunnels or []:
            skip |= (line["s"] >= a * 1000.0 + PORTAL_M) & (line["s"] <= b * 1000.0 - PORTAL_M)
        for a, b in bridges or []:
            skip |= (line["s"] >= a * 1000.0) & (line["s"] <= b * 1000.0)
        self.skip = skip

    def burn(self, lat, lon, h, flat: float = FLAT_M, blend: float = BLEND_M) -> np.ndarray:
        lat, lon, h = np.asarray(lat, float), np.asarray(lon, float), np.asarray(h, float)
        px, py = to_metres(lat, lon, self.line["lat0"], self.line["lon0"])
        d, i = self.tree.query(np.column_stack([px.ravel(), py.ravel()]), distance_upper_bound=flat + blend)
        near = np.isfinite(d)
        out = h.ravel().copy()
        idx = np.flatnonzero(near)
        if len(idx):
            j = i[idx]
            ok = ~self.skip[j]
            idx, j, dd = idx[ok], j[ok], d[idx][ok]
            road = self.line["z"][j] - BELOW_M
            t = np.clip((dd - flat) / blend, 0.0, 1.0)
            w = t * t * (3 - 2 * t)                                  # smoothstep: no kink where the blend meets the terrain
            out[idx] = road + w * (out[idx] - road)
        return out.reshape(h.shape)


# ------------------------------------------------------------------ Terrain-RGB
def encode_png(h: np.ndarray) -> bytes:
    """Terrain-RGB (Mapbox): h = -10000 + (R * 65536 + G * 256 + B) * 0.1, as an 8-bit RGB PNG"""
    v = np.clip(np.round((np.asarray(h, float) + 10000.0) * 10.0), 0, 2 ** 24 - 1).astype(np.uint32)
    rgb = np.stack([(v >> 16) & 255, (v >> 8) & 255, v & 255], -1).astype(np.uint8)
    rows, w = rgb.shape[0], rgb.shape[1]
    raw = np.concatenate([np.zeros((rows, 1), np.uint8), rgb.reshape(rows, 3 * w)], axis=1).tobytes()

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, rows, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def _fill_voids(h: np.ndarray) -> np.ndarray | None:
    """NaN pixels take the nearest pixel with a height; none where the tile has no height at all"""
    bad = ~np.isfinite(h)
    if not bad.any():
        return h
    if bad.all():
        return None
    from scipy.ndimage import distance_transform_edt
    _, (iy, ix) = distance_transform_edt(bad, return_indices=True)
    return h[iy, ix]


# ------------------------------------------------------------------ heights from the DEM directory
class DemHeights:
    """the best height per point: the finest verified regional terrain model with data (from DTM_FROM_ZOOM on), else GLO-30"""

    def __init__(self, dem_dir: Path, sources=None):
        from . import dem as D, demsrc as S
        self.cop = D.Dem(dem_dir)
        self.multi = S.Multi(dem_dir, sources)
        self.dtms = sorted((s for s in S.enabled_sources(sources) if s.kind == "dtm"), key=lambda s: s.res_m)
        self.attributions = {"glo30": D.ATTRIB_DEM, **{s.name: s.attribution for s in self.dtms}}
        self.licences = {"glo30": "Copernicus DEM licence (free use with attribution)", **{s.name: s.licence for s in self.dtms}}

    def __call__(self, lat, lon, zoom):
        shape = np.shape(lat)
        la, lo = np.ravel(lat), np.ravel(lon)
        h = self.cop.sample(la, lo).astype(float)
        h[h == 0] = np.nan                                           # no tile there (or sea): filled from the neighbours
        used = ["glo30"] if np.isfinite(h).any() else []
        if zoom >= DTM_FROM_ZOOM:
            done = np.zeros(len(la), bool)
            for s in self.dtms:
                if not S_covers(s, lo, la):
                    continue
                try:
                    v = self.multi.sample(s.name, la, lo)
                except Exception:                                    # a block the source cannot read: GLO-30 stays
                    continue
                ok = np.isfinite(v) & ~done
                if ok.any():
                    h[ok] = v[ok]
                    done |= ok
                    used.append(s.name)
        return h.reshape(shape), used

    def close(self):
        self.cop.close()
        self.multi.close()


def S_covers(source, lon, lat) -> bool:
    from . import demsrc as S
    return bool(S.in_boxes(lon, lat, source.coverage).any()) if getattr(source, "coverage", None) else True


def fetch_copernicus(lat, lon, dem_dir: Path, pad_m: float, say=lambda _o: None) -> list[str]:
    """downloads the Copernicus GLO-30 tiles the corridor needs and are not in dem_dir; returns the tiles missing afterwards"""
    from . import dem as D, demsrc as S
    names = D.tiles_for_bbox(*D.expand_bbox(np.asarray(lat), np.asarray(lon), pad_m))
    cop = D.Dem(dem_dir)
    missing = cop.missing(names)
    cop.close()
    for k, n in enumerate(missing):
        say({"type": "step", "id": "route-terrain", "state": "running", "phase": f"download {n}", "pct": round(5 + 10 * k / len(missing), 1)})
        try:
            data = S.http_get(D.URL.format(n=n))
            part = Path(dem_dir) / f"{n}.tif.part"
            part.write_bytes(data)
            part.replace(Path(dem_dir) / f"{n}.tif")
        except S.NoData:
            (Path(dem_dir) / f"{n}.none").write_text("")
    cop = D.Dem(dem_dir)
    left = cop.missing(names)
    cop.close()
    return left


def corridor_points(line: dict, radius: float, every: float = 100.0):
    """points every `every` m within `radius` of the line, for fetching the regional blocks of the finest zoom"""
    x, y = to_metres(line["lat"], line["lon"], line["lat0"], line["lon0"])
    pts = set()
    for i in range(0, len(x), int(every)):
        cx, cy = round(x[i] / every), round(y[i] / every)
        k = int(radius / every)
        for dx in range(-k, k + 1):
            for dy in range(-k, k + 1):
                if dx * dx + dy * dy <= k * k:
                    pts.add((cx + dx, cy + dy))
    a = np.array(sorted(pts), float) * every
    kx = math.cos(math.radians(line["lat0"]))
    return line["lat0"] + a[:, 1] / M_PER_DEG, line["lon0"] + a[:, 0] / (M_PER_DEG * kx)


# ------------------------------------------------------------------ the file
def route_terrain(gpx: Path, dest: Path, dem_dir: Path | None = None, report_in: Path | None = None, zooms=ZOOMS, fetch: bool = True,
                  sources=None, heights=None, attributions=None, licences=None, report: Path | None = None, emit=None) -> dict:
    """writes dest (PMTiles v3, Terrain-RGB) for the route GPX; returns a report. `heights(lat, lon, zoom) -> (h, used source names)`
    stands in for the DEM directory (tests)."""
    from pmtiles.tile import Compression, TileType, zxy_to_tileid
    from pmtiles.writer import Writer
    from .routeele import read_gpx
    say = emit or (lambda _o: None)
    prog = lambda pct, phase: say({"type": "step", "id": "route-terrain", "index": 1, "of": 1, "state": "running", "pct": round(float(pct), 1), "phase": phase})

    R = read_gpx(Path(gpx))
    if not np.isfinite(R["ele"]).all():
        raise ValueError("the route GPX needs a height at every point (run route-elevation first)")
    line = smoothed_line(R["lat"], R["lon"], R["ele"])
    rin = json.loads(Path(report_in).read_text(encoding="utf-8")) if report_in else {}
    tunnels, bridges = (to_line_km(rin.get(k, []), R["lat"], R["lon"]) for k in ("tunnels", "bridges"))
    rep: dict = dict(input=str(gpx), length_m=round(line["length"], 1), tunnels=tunnels, bridges=bridges)

    own = heights is None
    if own:
        if dem_dir is None:
            raise ValueError("need a DEM directory")
        from . import demsrc as S
        if fetch:
            prog(2, "download copernicus")
            left = fetch_copernicus(line["lat"], line["lon"], Path(dem_dir), max(r for _, r in zooms), say)
            rep["copernicus_missing"] = left
            finest = max(zooms)[1]
            prog(15, "download regional")
            plat, plon = corridor_points(line, finest)
            rep["fetch"] = S.fetch(plat, plon, Path(dem_dir), sources,
                                   progress=lambda k, n, b, it: prog(15 + 30 * k / max(n, 1), f"download {it['source']}"))
        heights = DemHeights(Path(dem_dir), sources)
        attributions, licences = heights.attributions, heights.licences
    attributions, licences = attributions or {}, licences or {}

    burner = Burner(line, tunnels, bridges)
    tiles = tiles_along(line, zooms)
    used_all: dict[str, int] = {}
    written = 0
    bytes_ = 0
    dest = Path(dest)
    part = dest.with_name(dest.name + ".part")
    try:
        with open(part, "wb") as f:
            w = Writer(f)
            for k, (z, x, y) in enumerate(tiles):
                if k % 25 == 0:
                    prog(45 + 50 * k / len(tiles), f"tiles z{z}")
                LA, LO = tile_pixels(z, x, y)
                h, used = heights(LA, LO, z)
                h = _fill_voids(np.asarray(h, float))
                if h is None:
                    continue
                if z >= BURN_FROM_ZOOM:
                    px = EARTH_M * math.cos(math.radians(float(LA.mean()))) / 2 ** z / TILE
                    h = burner.burn(LA, LO, h, flat=max(FLAT_M, 0.71 * px), blend=BLEND_M)
                data = encode_png(h)
                w.write_tile(zxy_to_tileid(z, x, y), data)
                written += 1
                bytes_ += len(data)
                for n in used:
                    used_all[n] = used_all.get(n, 0) + 1
            lat_all, lon_all = line["lat"], line["lon"]
            pad = max(r for _, r in zooms)
            dlat = pad / M_PER_DEG
            dlon = pad / (M_PER_DEG * math.cos(math.radians(float(np.mean(lat_all)))))
            header = {
                "tile_type": TileType.PNG, "tile_compression": Compression.NONE,
                "min_lon_e7": int((lon_all.min() - dlon) * 1e7), "min_lat_e7": int((lat_all.min() - dlat) * 1e7),
                "max_lon_e7": int((lon_all.max() + dlon) * 1e7), "max_lat_e7": int((lat_all.max() + dlat) * 1e7),
                "center_zoom": max(zooms)[0], "center_lon_e7": int(lon_all[0] * 1e7), "center_lat_e7": int(lat_all[0] * 1e7),
            }
            meta = {
                "format": "ridrs-route-terrain", "version": 1, "encoding": "terrain-rgb",
                "zooms": [{"zoom": z, "corridor_m": float(r)} for z, r in zooms],
                "burn": {"line_sigma_m": LINE_SIGMA_M, "height_sigma_m": HEIGHT_SIGMA_M, "flat_m": FLAT_M, "blend_m": BLEND_M,
                         "below_m": BELOW_M, "portal_m": PORTAL_M, "from_zoom": BURN_FROM_ZOOM},
                "tunnels": tunnels, "bridges": bridges,
                "sources": [{"name": n, "tiles": c, "attribution": attributions.get(n, n), "licence": licences.get(n, "")}
                            for n, c in sorted(used_all.items())],
                "length_m": rep["length_m"], "generator": f"video2gpx route-terrain {VERSION}",
            }
            w.finalize(header, meta)
        part.replace(dest)
    finally:
        if part.exists():
            part.unlink()
        if own:
            heights.close()
    rep.update(dest=str(dest), tiles=written, bytes=bytes_, size=dest.stat().st_size, sources=meta["sources"],
               per_zoom={str(z): sum(1 for t in tiles if t[0] == z) for z, _ in zooms})
    if report is not None:
        Path(report).write_text(json.dumps(rep, indent=1, ensure_ascii=False, default=float), encoding="utf-8")
    prog(100, "done")
    return rep
