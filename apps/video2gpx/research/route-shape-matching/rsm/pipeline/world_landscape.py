# SPDX-License-Identifier: AGPL-3.0-or-later
"""The 3D landscape of a finished route (ADR 0231): terrain corridor, road and horizon.

Coordinates are metres in the preview frame: x east, y up, z south (z = -north), origin at the first route
point. Three parts, all from local caches only, never downloading:

- **Corridor**: tiles of CELLS×CELLS cells (2 m, coarser on long routes) around the route, from local
  laser terrain (MASE LiDAR 2×2 and the laser sources of the catalogue), gaps filled by the regional DTMs
  and finally Copernicus GLO-30.
- **Road**: per route station the profile height, the offset of the driving line from the road axis, the
  half width (laser cross sections, the mapped width, or in Campania the official carriageway polygons),
  the curvature and the structure (bridge 1, tunnel -1).
- **Water**: sea and mapped lakes from the route's OSM extract, meshed against the road, with the
  shore heights (`bank`) of the tiles they touch and coarse far water (`offshore`).
- **Lift**: the road profile (in Campania the regional 3D road axis) and the laser terrain hold the same road
  terrace but up to a couple of metres apart in height. Absolute heights do not matter for the simulator,
  the grade and a coherent landscape do, so the terrain follows the road: it is lifted by the gap between
  both at the driving line, smoothed along the route, in full near the road and faded out away from it and
  near sea level. The tiles carry the lifted heights; `surface()` gives the same landscape with the
  carriageway laid in as a height function.
- **Horizon**: two coarse rasters far beyond the corridor (2 m within NEAR_M, 20 m within FAR_M), so that
  ridges and mountain silhouettes on the horizon exist. Same source priority. Written next to the run
  as an archive; the record holds its frame. Copernicus is a surface model: in the distance it includes
  trees and roofs.
"""
from __future__ import annotations

import logging
import math
from pathlib import Path

import numpy as np
import shapely as sh
from pyproj import Transformer
from scipy.ndimage import gaussian_filter1d, median_filter

from . import camera_path, dem, demsrc, export, lidar, offset, road_axis, world_streets, world_water
from .common import jload
from .routeterrain import M_PER_DEG, haversine_arc, to_metres

CELLS = 32
BUDGET = 900_000  # shared sample budget for the complete route, including tile seams
PAD_M = 240       # corridor on either side of the route
# Only sources identified as LiDAR or airborne laser scanning in the catalogue.
LASER = {"at_als_dtm", "de_by_dgm1", "de_he_dgm1", "de_nw_dgm1", "es_mdt05", "es_mdt05_canarias", "it_bz_dtm"}
# The lift of the terrain onto the road: the gap is smoothed over GAP_SIGMA metres along the route, applied
# in full up to LIFT_FULL metres from the route, faded out by LIFT_FADE, and ground less than LIFT_SHORE
# metres above sea level is lifted less.
GAP_SIGMA, LIFT_FULL, LIFT_FADE, LIFT_SHORE = 100., 40., 150., 3.
NEAR_M, NEAR_STEP = 1600., 2.      # horizon raster around the route box
FAR_M, FAR_STEP = 25000., 20.      # horizon raster around the route centre
PREVIEW_SECONDS = 300


# ---------------------------------------------------------------- terrain corridor

def grid(x, z):
    """Cover the route and its surroundings, sharing tiles even at hairpins."""
    step = 2
    while True:
        span = step * CELLS
        path = set(zip(np.floor(x / span).astype(int).tolist(), np.floor(z / span).astype(int).tolist()))
        pad = math.ceil(PAD_M / span)
        offsets = range(-pad, pad + 1)
        origins = {((i + a) * span, (j + b) * span) for i, j in path for a in offsets for b in offsets}
        if len(origins) * (CELLS + 1)**2 <= BUDGET:
            return step, sorted(origins)
        step += max(1, step // 4)


def sample_lidar(lats, lons, mase, multi, laser, used):
    heights = np.full(lats.shape, np.nan)
    if mase is not None:
        path, ids, bounds, rev = mase
        west, south, east, north, sx, sy = bounds[ids].T
        near = ids[(west-sx <= lons.max()) & (east+sx >= lons.min()) &
                   (south-sy <= lats.max()) & (north+sy >= lats.min())]
        if len(near):
            heights = lidar._sample((path, near, bounds, rev), np.stack((lons, lats), axis=-1), 4326)
            if np.isfinite(heights).any():
                used[lidar.NAME] = lidar.SOURCE["attribution"]
    fill_missing(heights, lats, lons, multi, laser, used)
    return heights


def fill_missing(heights, lats, lons, multi, regional, used, cop=None):
    """Fill in priority order, leaving every valid sample intact."""
    for src in regional:
        missing = ~np.isfinite(heights)
        if not missing.any():
            return
        values = multi.sample(src.name, lats[missing], lons[missing])
        if np.isfinite(values).any():
            heights[missing] = values
            used[src.name] = src.attribution
    if cop is not None:
        missing = ~np.isfinite(heights)
        if missing.any():
            values = cop.sample(lats[missing], lons[missing], missing=np.nan)
            if np.isfinite(values).any():
                heights[missing] = values
                used["copernicus"] = dem.ATTRIB_DEM


def sources(directory, lat, lon):
    mase = lidar.cache(directory, lat, lon)
    multi = demsrc.Multi(directory)
    cached = [src for src in multi.src.values() if src.kind == "dtm" and (directory / src.name).is_dir()]
    cached.sort(key=lambda src: src.res_m)
    laser = [src for src in cached if src.name in LASER]
    fallback = [src for src in cached if src.name not in LASER]
    return mase, multi, laser, fallback


def build(lat, lon, directory):
    s = haversine_arc(lat, lon)
    keep = np.r_[True, np.diff(s) > .01]
    if keep.sum() < 2:
        raise ValueError("Keine fahrbare Route vorhanden.")
    lat0, lon0 = float(lat[0]), float(lon[0])
    x, north = to_metres(lat, lon, lat0, lon0)
    step, origins = grid(x, -north)
    route = np.column_stack((s, x, -north))[keep].round(3).tolist()
    tiles, used = sample_tiles(directory, lat0, lon0, step, origins)
    if not tiles:
        raise ValueError("Für diese Route sind weder LiDAR- noch andere lokale Geländehöhen verfügbar.")
    return dict(cells=CELLS, step=step, route=route, tiles=tiles, sources=list(used.values()))


def sample_tiles(directory, lat0, lon0, step, origins):
    east_scale = M_PER_DEG * math.cos(math.radians(lat0))
    points = np.arange(CELLS + 1) * step
    dx, dz = (a.ravel() for a in np.meshgrid(points, points))
    tiles, used = [], {}
    # The laser cache filters by bounding box. Include the outer tiles, not just the driving line.
    west, z_min = np.min(origins, axis=0)
    east, z_max = np.max(origins, axis=0) + points[-1]
    grid_lat = lat0 - np.array([z_min, z_max]) / M_PER_DEG
    grid_lon = lon0 + np.array([west, east]) / east_scale
    mase, multi, laser, fallback = sources(directory, grid_lat, grid_lon)
    cop = dem.Dem(directory)
    try:
        # Keep the bilinear sampler's working set bounded, even on long routes.
        for start in range(0, len(origins), 48):
            batch = origins[start:start+48]
            ox, oz = np.array(batch).T
            lons = lon0 + (ox[:, None] + dx) / east_scale
            lats = lat0 - (oz[:, None] + dz) / M_PER_DEG
            heights = sample_lidar(lats, lons, mase, multi, laser, used)
            gaps = ~np.isfinite(heights)
            if gaps.any():
                fill_missing(heights, lats, lons, multi, fallback, used, cop)
            for (tx, tz), h, gap in zip(batch, heights, gaps):
                valid = np.isfinite(h)
                if valid.any():
                    tile = dict(x=tx, z=tz, heights=np.where(valid, h.round(2), None).tolist())
                    filled = gap & valid
                    if filled.any():
                        tile["fallback"] = np.where(filled, b"1", b"0").tobytes().decode("ascii")
                    tiles.append(tile)
    finally:
        cop.close()
        multi.close()
    return tiles, used


def extend_banks(data, directory, lat, lon, lakes):
    """Add tiles that complete the opposite shores of nearby lakes, within the sample budget."""
    span = data["step"] * data["cells"]
    origins = [(tile["x"], tile["z"]) for tile in data["tiles"]]
    remaining = BUDGET // (data["cells"]+1)**2 - len(origins)
    extra = world_water.bank_tiles(lakes, origins, span, remaining)
    if extra:
        tiles, used = sample_tiles(directory, lat, lon, data["step"], extra)
        data["tiles"].extend(tiles)
        data["sources"].extend(used.values())


# ---------------------------------------------------------------- road

def cross_sections(directory, lat, lon, normal):
    """Sample the source DTM before reducing the world grid. One metre pitch is interpolation."""
    mase, multi, laser, _ = sources(directory, lat, lon)
    across = np.arange(-5., 6.)
    try:
        lats = lat[:, None] - normal[:, 1, None] * across / M_PER_DEG
        lons = lon[:, None] + normal[:, 0, None] * across / (M_PER_DEG * np.cos(np.radians(lat[:, None])))
        return sample_lidar(lats, lons, mase, multi, laser, {})
    finally:
        multi.close()


def local_laser(directory, lat, lon):
    """Query the native DTM in local east/south coordinates without fallback."""
    east_scale = M_PER_DEG * math.cos(math.radians(lat))

    def laser(x, z):
        lats, lons = lat - z / M_PER_DEG, lon + x / east_scale
        mase, multi, sources_laser, _ = sources(directory, lats.ravel(), lons.ravel())
        try:
            # The tile sampler expects a grid, including for a single row.
            return sample_lidar(np.atleast_2d(lats), np.atleast_2d(lons), mase, multi,
                                sources_laser, {}).reshape(lats.shape)
        finally:
            multi.close()

    return laser


def street_banks(data, directory, lat, lon):
    """Recover relief lost when the corridor grid is coarser than two metres."""
    return world_streets.bank_offsets(data['streets'], local_laser(directory, lat, lon))


def half_width(scans, mapped, structure):
    """Only trust two quiet halves bounded by identifiable banks. Open plazas give no vote."""
    delta = abs(np.diff(scans, axis=1))
    edges = []
    for side in (delta[:, 4::-1], delta[:, 5:]):
        quiet = np.cumprod(side < .22, axis=1).sum(axis=1)
        edges.append(np.where((quiet >= 2) & (quiet < 5) & np.isfinite(side).all(axis=1), quiet, 0))
    left, right = edges
    good = (left > 0) & (right > 0) & (structure == 0)
    # The laser can see a shelf, not the asphalt boundary. Limit its influence to half a metre.
    hint = np.clip((left + right) * .5 - 3.25, -.5, .5)
    width = 3.25 + median_filter(np.where(good, hint, 0.), 5, mode="nearest")
    width = np.where((mapped >= 4) & (mapped <= 10), mapped / 2, width)
    return gaussian_filter1d(width, 1.5, mode="nearest")


def official_widths(polygons, axis, shift, structure):
    """Cut the mapped carriageway perpendicular to the centre line in EPSG:25833."""
    result = np.full(len(axis), np.nan)
    tangent = np.gradient(axis, axis=0)
    length = np.linalg.norm(tangent, axis=1)
    right = np.column_stack((tangent[:, 1], -tangent[:, 0])) / np.maximum(length[:, None], 1e-8)
    points = sh.points(axis)
    station, poly = sh.STRtree(polygons).query(points, predicate="within")
    # Skip overlapping surfaces, bridges, tunnels and disconnected jumps.
    unique = np.bincount(station, minlength=len(axis)) == 1
    ok = unique & (structure == 0) & (length > 0.1) & (length < 2 * dem.SAMPLE_M)
    keep = ok[station]
    station, poly = station[keep], poly[keep]
    if not len(station):
        return result

    delta = right[station] * 15
    cuts = sh.linestrings(np.stack((axis[station] - delta, axis[station] + delta), axis=1))
    parts, rows = sh.get_parts(sh.intersection(cuts, polygons[poly]), return_index=True)
    # A single polygon can contain both legs of a hairpin. Never span the island.
    hit = sh.distance(parts, points[station[rows]]) < 1e-5
    i, parts = station[rows[hit]], parts[hit]
    widths = sh.length(parts)
    left = sh.distance(sh.get_point(parts, 0), points[i])
    right_distance = widths - left
    valid = ((widths >= 4) & (widths <= 12) & (left >= 1) & (right_distance >= 1)
             & (left + shift[i] >= .4) & (right_distance - shift[i] >= .4))
    result[i[valid]] = widths[valid]
    return result


def correct_widths(fallback, measured):
    """Require a similar neighbouring measurement. Taper only on the accepted side of gaps."""
    agree = np.abs(np.diff(measured)) <= 2
    good = np.r_[False, agree] | np.r_[agree, False]
    corrected = fallback.copy()
    weight = np.zeros(len(fallback))
    # Smooth each continuous run separately. Fade in over 20 m after a missing or
    # rejected cross section, keeping the previous estimate at the gap itself.
    for a, b in road_axis._runs(good):
        ramp = np.arange(1, b-a+1) * dem.SAMPLE_M / 20
        weight[a:b] = np.minimum(1, np.minimum(ramp if a else 1, ramp[::-1] if b < len(good) else 1))
        half = gaussian_filter1d(measured[a:b], 1.5) / 2
        corrected[a:b] += weight[a:b] * (half - fallback[a:b])
    return corrected, weight


def preview_samples(grid, cuts):
    """Furthest matched station on the original arc before the video time limit."""
    t, s = grid["t"], grid["s"]
    seen = (t < PREVIEW_SECONDS) & ~grid["extrap"] & (t >= (cuts.get("intro_end") or 0))
    if not seen.any():
        raise ValueError("Keine zugeordnete Fahrt in den ersten fünf Videominuten.")
    # Cuts may jump back along the route. At the boundary, interpolate only
    # within the same continuous shot, never into the following scene.
    end = s[seen].max()
    j = np.searchsorted(t, PREVIEW_SECONDS)
    if j < len(t) and seen[j-1] and not grid["extrap"][j]:
        jumps = np.union1d(cuts.get("times", []), cuts.get("breaks", []))
        if not np.any((t[j-1] < jumps) & (jumps <= t[j])):
            end = max(end, np.interp(PREVIEW_SECONDS, t, s))
    return int(end // dem.SAMPLE_M) + 1


def route_inputs(out, first_five):
    lat, lon = export.path_lonlat(out)
    if first_five:
        with np.load(out / "refine/result.npz") as result:
            grid = export.out_grid(result)
        count = preview_samples(grid, export.cut_plan(out) or {})
        lat, lon = lat[:count], lon[:count]
    return lat, lon


def add_road(data, out, directory, lat, lon, first_five):
    profile = export.current_profile(out, directory)
    if not profile:
        profile = export.elevation_profile(out, None, directory, preview_samples=len(lat) if first_five else None)
    # The profile is indexed on the original centre-line arc. Recomputing that arc
    # from the displaced GPX line would accumulate metres of drift in successive bends.
    arc = np.arange(len(lat)) * dem.SAMPLE_M
    z = np.interp(arc, profile["s0"] + np.arange(len(profile["z"])) * profile["ds"], profile["z"])
    eff = jload(out / "project.json")["effective"]
    polygons = road_axis.carriageways(directory, lat, lon)
    with np.load(out / "refine/result.npz") as result:
        sg, xy = result["sg"], result["xy"]
        idx = np.searchsorted(sg, arc).clip(max=len(sg)-1)
        _, displacement, _ = offset.driving_line(xy, float(eff["offset_m"]), eff["traffic_side"], result["oneway"])
        shift = np.interp(arc, sg, displacement)
        turn = -offset.path_curvature(xy, smooth_m=6.)[idx]  # right-positive in the viewer
        if polygons is not None:
            project_axis = Transformer.from_crs(str(result["crs"]), 25833, always_xy=True)
            axis = np.column_stack(project_axis.transform(*xy[idx].T))
        mapped = result["width"][idx] if "width" in result else np.zeros(len(idx))
        structure = result["bridge"][idx].astype(int) if "bridge" in result else np.zeros(len(idx), int)
    structure[[i for i in profile["tunnel"] if i < len(arc)]] = -1
    x, north = to_metres(lat, lon, lat[0], lon[0])
    normal = np.column_stack((np.gradient(north), np.gradient(x)))
    normal /= np.maximum(1e-8, np.linalg.norm(normal, axis=1, keepdims=True))
    axis_lat = lat + normal[:, 1] * shift / M_PER_DEG
    axis_lon = lon - normal[:, 0] * shift / (M_PER_DEG * np.cos(np.radians(lat)))
    scans = cross_sections(directory, axis_lat, axis_lon, normal)
    width = half_width(scans, mapped, structure)
    keep = np.r_[True, np.diff(haversine_arc(lat, lon)) > .01]
    road = np.column_stack((z, shift, width, turn, structure))
    if polygons is not None:
        measured = official_widths(polygons, axis, shift, structure)
        corrected, weight = correct_widths(width, measured)
        if weight[keep].any():
            road[:, 2] = corrected
            road = np.column_stack((road, weight))
            data["sources"].append("Fahrbahnbreiten aus Regione Campania, DBGT 2020, Ausgabe 2024, "
                                   "AC_VEI (CC BY 4.0, https://sit.regione.campania.it/carta-tecnica-regionale)")
    data["road"] = road[keep].round(5).tolist()
    # A missing or incomplete map must never prevent the landscape.
    try:
        world_water.add(data, out, directory, jload(out / "project.json").get("params", {}).get("pbf"), lat[0], lon[0], extend_banks)
    except (OSError, ValueError, RuntimeError, sh.errors.GEOSException) as error:
        logging.warning("Water geometry unavailable: %s", error)
        for tile in data["tiles"]:
            for key in ("bank", "wet", "shore", "shallows"):
                tile.pop(key, None)
        data.pop("offshore", None)
        data["waterUnavailable"] = True
    credits = [src["attribution"] for src in profile["sources"]] if profile.get("sources") else [profile["attribution"]]
    data["sources"] = list(dict.fromkeys(data["sources"] + credits))
    return road, keep


# ---------------------------------------------------------------- surfaces and lift

class Terrain:
    """Bilinear heights of the corridor tiles (x east, z south); NaN outside."""

    def __init__(self, data):
        cells, step = data["cells"], data["step"]
        tiles = data["tiles"]
        x0, z0 = min(t["x"] for t in tiles), min(t["z"] for t in tiles)
        nx = (max(t["x"] for t in tiles)-x0)//step+cells+1
        nz = (max(t["z"] for t in tiles)-z0)//step+cells+1
        grid_ = np.full((int(nz), int(nx)), np.nan)
        for t in tiles:
            h = np.array([np.nan if v is None else v for v in t["heights"]], float).reshape(cells+1, cells+1)
            i, j = (t["z"]-z0)//step, (t["x"]-x0)//step
            grid_[i:i+cells+1, j:j+cells+1] = np.where(np.isfinite(h), h, grid_[i:i+cells+1, j:j+cells+1])
        self.grid, self.x0, self.z0, self.step = grid_, x0, z0, step

    def __call__(self, x, z):
        u, v = (np.asarray(x, float)-self.x0)/self.step, (np.asarray(z, float)-self.z0)/self.step
        i, j = np.floor(v).astype(int), np.floor(u).astype(int)
        h, w = self.grid.shape
        inside = (i >= 0) & (j >= 0) & (i < h-1) & (j < w-1)
        out = np.full(np.shape(u), np.nan)
        i, j, fu, fv = i[inside], j[inside], (u-np.floor(u))[inside], (v-np.floor(v))[inside]
        g = self.grid
        out[inside] = ((1-fv)*((1-fu)*g[i, j]+fu*g[i, j+1])+fv*((1-fu)*g[i+1, j]+fu*g[i+1, j+1]))
        return out


def road_gap(data, terrain, sigma=GAP_SIGMA):
    """Road profile minus terrain at every route station, bridges and tunnels left out and bridged,
    smoothed over sigma metres along the route."""
    route, road = np.asarray(data["route"], float), np.asarray(data["road"], float)
    gap = road[:, 0]-terrain(route[:, 1], route[:, 2])
    good = np.isfinite(gap) & (road[:, 4] == 0)
    if not good.any():
        return np.zeros(len(route))
    index = np.arange(len(route))
    step = float(np.median(np.diff(route[:, 0]))) if len(route) > 1 else 1.
    return gaussian_filter1d(np.interp(index, index[good], gap[good]), sigma/max(step, 1e-6), mode="nearest")


class Raised:
    """The terrain lifted onto the road: plus the gap of the nearest route station, in full up to
    LIFT_FULL metres from the route, faded out by LIFT_FADE, and less near sea level."""

    def __init__(self, data, terrain, sigma=GAP_SIGMA):
        from scipy.spatial import cKDTree
        self.gap = road_gap(data, terrain, sigma)
        self.tree, self.terrain = cKDTree(np.asarray(data["route"], float)[:, 1:3]), terrain

    def near(self, x, z):
        """The lift before the shore rule: the gap of the nearest station, faded out away from the route."""
        x, z = np.asarray(x, float), np.asarray(z, float)
        dist, j = self.tree.query(np.column_stack((x.ravel(), z.ravel())), distance_upper_bound=LIFT_FADE)
        far = ~np.isfinite(dist)
        j = np.where(far, 0, j)
        t = np.clip((np.where(far, LIFT_FADE, dist)-LIFT_FULL)/(LIFT_FADE-LIFT_FULL), 0, 1)
        return (self.gap[j]*(1-t*t*(3-2*t))).reshape(x.shape)

    def lift(self, x, z, y):
        return self.near(x, z)*np.clip(np.asarray(y, float)/LIFT_SHORE, 0, 1)

    def __call__(self, x, z):
        y = self.terrain(x, z)
        return y+np.nan_to_num(self.lift(x, z, y))


class WithRoad:
    """The terrain with the carriageway laid in, as the preview builds it: per route station the profile
    height, the offset of the driving line from the road axis, the widths to either side, banking in bends
    and the crown. The blend into the terrain beyond the edges and the extra width in tight bends are
    left out."""

    def __init__(self, data, terrain, step=.5):
        from scipy.spatial import cKDTree
        route, road = np.asarray(data["route"], float), np.asarray(data["road"], float)
        s, x, z = route.T
        height, offset_, width, k = road[:, 0], road[:, 1], road[:, 2], road[:, 3]
        n = len(s)
        a = np.r_[0, np.arange(n-1)]
        b = np.r_[np.arange(1, n), n-1]
        a = np.where(np.r_[True, np.diff(s) > 25], np.arange(n), a)   # a cut: the local chord only
        b = np.where(np.r_[np.diff(s) > 25, True], np.arange(n), b)
        dx, dz = x[b]-x[a], z[b]-z[a]
        length = np.maximum(np.hypot(dx, dz), 1e-9)
        nx, nz = -dz/length, dx/length
        ease = lambda t: (lambda c: c*c*(3-2*c))(np.clip(t, 0, 1))
        bend = ease((np.abs(k)-1/240)/(1/45-1/240))
        bank = -np.sign(k)*bend*(.025+.025*ease(np.abs(k)*25))
        crown = .025*(1-bend)
        left, right = np.maximum(width, -offset_+.4), np.maximum(width, offset_+.4)
        rows = []
        for i in range(n-1):
            if s[i+1]-s[i] > 25:
                continue
            t = np.arange(0, 1, step/max(s[i+1]-s[i], step))[:, None]
            mix = lambda v: (1-t[:, 0])*v[i]+t[:, 0]*v[i+1]
            rows.append(np.column_stack([mix(v) for v in (x, z, nx, nz, height, offset_, left, right, bank, crown)]))
        self.sections = np.concatenate(rows)
        norm = np.hypot(self.sections[:, 2], self.sections[:, 3])
        self.sections[:, 2:4] /= norm[:, None]
        self.tree, self.terrain, self.step = cKDTree(self.sections[:, :2]), terrain, step

    def road(self, x, z):
        """Height of the carriageway at (x, z), NaN off it."""
        x, z = np.asarray(x, float), np.asarray(z, float)
        dist, j = self.tree.query(np.column_stack((x.ravel(), z.ravel())))
        px, pz, nx, nz, h, off, left, right, bank, crown = self.sections[j].T
        across = (x.ravel()-px)*nx+(z.ravel()-pz)*nz
        along = dist**2-across**2
        d = off+across
        inside = (d >= -left) & (d <= right) & (along <= (2*self.step)**2)
        y = h+bank*(d-off)-crown*(np.abs(d)-np.abs(off))
        return np.where(inside, y, np.nan).reshape(x.shape)

    def __call__(self, x, z):
        y = self.road(x, z)
        return np.where(np.isfinite(y), y, self.terrain(x, z))


def lift_tiles(data):
    """Write the lifted terrain into the corridor tiles and return a summary of the lift."""
    terrain = Terrain(data)
    raised = Raised(data, terrain)
    cells, step = data["cells"], data["step"]
    points = np.arange(cells+1)*step
    dx, dz = (a.ravel() for a in np.meshgrid(points, points))
    lifted = []
    for tile in data["tiles"]:
        h = np.array([np.nan if v is None else v for v in tile["heights"]], float)
        near = raised.near(tile["x"]+dx, tile["z"]+dz)
        add = near*np.clip(np.nan_to_num(h)/LIFT_SHORE, 0, 1)
        y = h+add
        tile["heights"] = np.where(np.isfinite(y), y.round(2), None).tolist()
        if tile.get("bank"):
            # Shore heights replace single vertices and move along with them.
            at, shore = tile["bank"][0::2], np.asarray(tile["bank"][1::2], float)
            moved = (shore+near[at]*np.clip(shore/LIFT_SHORE, 0, 1)).round(2)
            tile["bank"] = [v for pair in zip(at, moved.tolist()) for v in pair]
        lifted.append(add[np.isfinite(h)])
    lifted = np.concatenate(lifted) if lifted else np.zeros(0)
    # The laser terraces share the same vertical datum correction as the surrounding tiles.
    for street in data.get("streets", []):
        x, y, z, _ = np.asarray(street).T
        correction = world_streets.street_lift(x, y, z, raised.lift(x, z, y))
        for point, height in zip(street, y + correction):
            point[1] = round(float(height), 3)
    gap = raised.gap
    return dict(sigma=GAP_SIGMA, full=LIFT_FULL, fade=LIFT_FADE, shore=LIFT_SHORE,
                gapMedian=round(float(np.median(gap)), 3), gapRange=[round(float(gap.min()), 3), round(float(gap.max()), 3)],
                liftedMax=round(float(np.abs(lifted).max()), 3) if len(lifted) else 0.)


def surface(data):
    """The landscape as a height function: the (already lifted) corridor with the carriageway laid in."""
    return WithRoad(data, Terrain(data))


# ---------------------------------------------------------------- horizon

BLEND_SIGMA, BLEND_FADE = 300., 1500.   # metres: smoothing of the laser offset and its fade beyond the laser


def harmonize(laser, coarse, step):
    """Stitch a laser raster and a coarser model without a step at the laser's edge.

    Where laser heights exist they are kept unchanged. Elsewhere the coarse model (regional DTM or
    Copernicus, a surface model about 4 m above bare ground) is shifted by the local laser-minus-coarse
    offset, smoothed over BLEND_SIGMA and faded out over BLEND_FADE from the laser's edge.
    """
    from scipy.ndimage import distance_transform_edt, gaussian_filter
    has = np.isfinite(laser)
    out = np.where(has, laser, coarse).astype(np.float32)
    both = has & np.isfinite(coarse)
    if not both.any() or has.all():
        return out
    diff = np.where(both, laser-coarse, 0.).astype(np.float32)
    sigma = max(1., BLEND_SIGMA/step)
    weight = gaussian_filter(both.astype(np.float32), sigma, mode="nearest")
    offset = gaussian_filter(diff, sigma, mode="nearest")/np.maximum(weight, 1e-6)
    # Far from any laser cell the smoothed weight vanishes: fall back to the nearest offset.
    reach = weight > 1e-3
    if not reach.all():
        _, (ri, ci) = distance_transform_edt(~reach, return_indices=True)
        offset = offset[ri, ci]
    distance = distance_transform_edt(~has)*step
    fill = ~has & np.isfinite(coarse)
    out[fill] = (coarse+offset*np.exp(-distance/BLEND_FADE))[fill]
    return out


def _raster(lat0, lon0, x0, x1, z0, z1, step, mase, multi, laser, fallback, cop, used):
    east_scale = M_PER_DEG*math.cos(math.radians(lat0))
    xs, zs = np.arange(x0, x1+1e-6, step), np.arange(z0, z1+1e-6, step)
    measured = np.full((len(zs), len(xs)), np.nan, np.float32)
    coarse = np.full((len(zs), len(xs)), np.nan, np.float32)
    rows = max(1, 400_000//len(xs))
    for a in range(0, len(zs), rows):
        lons = np.broadcast_to(lon0+xs/east_scale, (len(zs[a:a+rows]), len(xs)))
        lats = np.broadcast_to((lat0-zs[a:a+rows]/M_PER_DEG)[:, None], lons.shape)
        lats, lons = np.ascontiguousarray(lats), np.ascontiguousarray(lons)
        measured[a:a+rows] = sample_lidar(lats, lons, mase, multi, laser, used)
        # The coarse model everywhere, also under the laser: their difference aligns the two.
        c = np.full(lats.shape, np.nan)
        fill_missing(c, lats, lons, multi, fallback, used, cop)
        coarse[a:a+rows] = c
    heights = harmonize(measured, coarse, step)
    return dict(x0=float(x0), z0=float(z0), step=float(step), heights=heights,
                laser=np.isfinite(measured))


def horizon(data, lat0, lon0, directory, dest, near_m=NEAR_M, far_m=FAR_M):
    """Two rasters beyond the corridor for ridges and silhouettes, written to dest (npz). Returns the
    frame of both rasters and their sources; heights are not lifted (the lift has faded out long before)."""
    route = np.asarray(data["route"], float)
    xmin, xmax, zmin, zmax = route[:, 1].min(), route[:, 1].max(), route[:, 2].min(), route[:, 2].max()
    cx, cz = (xmin+xmax)/2, (zmin+zmax)/2
    east_scale = M_PER_DEG*math.cos(math.radians(lat0))
    lat_box = lat0-np.array([cz-far_m, cz+far_m])/M_PER_DEG
    lon_box = lon0+np.array([cx-far_m, cx+far_m])/east_scale
    mase, multi, laser, fallback = sources(directory, lat_box, lon_box)
    cop = dem.Dem(directory)
    used = {}
    try:
        near = _raster(lat0, lon0, np.floor(xmin-near_m), np.ceil(xmax+near_m), np.floor(zmin-near_m), np.ceil(zmax+near_m),
                       NEAR_STEP, mase, multi, laser, fallback, cop, used)
        far = _raster(lat0, lon0, np.floor(cx-far_m), np.ceil(cx+far_m), np.floor(cz-far_m), np.ceil(cz+far_m),
                      FAR_STEP, mase, multi, laser, fallback, cop, used)
    finally:
        cop.close()
        multi.close()
    dest = Path(dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(".tmp.npz")
    np.savez_compressed(tmp, **{f"near_{k}": v for k, v in near.items()}, **{f"far_{k}": v for k, v in far.items()})
    tmp.replace(dest)
    frame = lambda r: dict(x0=r["x0"], z0=r["z0"], step=r["step"], shape=list(r["heights"].shape),
                           coverage=round(float(np.isfinite(r["heights"]).mean()), 3),
                           laser=round(float(r["laser"].mean()), 3))
    return dict(file=dest.name, near=frame(near), far=frame(far), sources=list(used.values()))


class Horizon:
    """Heights of the horizon rasters: the near raster where it reaches, else the far one; NaN outside."""

    def __init__(self, path):
        with np.load(path) as a:
            self.rasters = [dict(x0=float(a[f"{k}_x0"]), z0=float(a[f"{k}_z0"]), step=float(a[f"{k}_step"]),
                                 h=a[f"{k}_heights"].astype(np.float32)) for k in ("far", "near")]

    def __call__(self, x, z):
        from scipy.ndimage import map_coordinates
        x, z = np.asarray(x, float), np.asarray(z, float)
        out = np.full(x.shape, np.nan, np.float32)
        for r in self.rasters:
            c, w = (x-r["x0"])/r["step"], (z-r["z0"])/r["step"]
            inside = (c >= 0) & (w >= 0) & (c <= r["h"].shape[1]-1) & (w <= r["h"].shape[0]-1)
            if inside.any():
                out[inside] = map_coordinates(r["h"], [w[inside], c[inside]], order=1, mode="nearest", cval=np.nan)
        return out


HORIZON_STEPS = (("near", 20.), ("far", 100.))   # drawn resolution of the two rings in the preview


def horizon_mesh(path):
    """The horizon rings as the preview draws them: block means of the rasters at 20 m and 100 m.

    Heights in decimetres (None without data). The near ring covers the corridor's surroundings,
    the far ring everything out to the raster's edge; the preview leaves out what the finer layer covers.
    """
    rings = []
    with np.load(path) as a:
        for key, step in HORIZON_STEPS:
            h, src = a[f"{key}_heights"].astype(np.float32), float(a[f"{key}_step"])
            k = max(1, int(round(step/src)))
            rows, cols = h.shape[0]//k, h.shape[1]//k
            block = h[:rows*k, :cols*k].reshape(rows, k, cols, k)
            valid = np.isfinite(block).sum(axis=(1, 3))
            mean = np.where(valid > 0, np.nansum(block, axis=(1, 3))/np.maximum(valid, 1), np.nan)
            heights = np.where(np.isfinite(mean), np.round(mean*10), np.nan)
            rings.append(dict(x0=float(a[f"{key}_x0"])+(k*src-src)/2, z0=float(a[f"{key}_z0"])+(k*src-src)/2,
                              step=k*src, cols=int(cols), rows=int(rows),
                              heights=[None if not np.isfinite(v) else int(v) for v in heights.ravel()]))
    return rings


# ---------------------------------------------------------------- step

def align_fallback(data, hz):
    """Corridor cells without laser take the harmonized raster instead of the raw coarse model,
    so the corridor has no step where the laser ends. Returns how many cells changed and by how much."""
    stride = data["cells"]+1
    dz, dx = np.divmod(np.arange(stride**2), stride)
    changes = []
    for tile in data["tiles"]:
        mark = tile.get("fallback")
        if not mark or "1" not in mark:
            continue
        at = np.flatnonzero(np.frombuffer(mark.encode(), np.uint8) == ord("1"))
        y = hz(tile["x"]+dx[at]*data["step"], tile["z"]+dz[at]*data["step"])
        ok = np.isfinite(y)
        heights = tile["heights"]
        for i, v in zip(at[ok], y[ok]):
            if heights[i] is not None:
                changes.append(float(v)-heights[i])
            heights[i] = round(float(v), 2)
    c = np.abs(np.asarray(changes)) if changes else np.zeros(1)
    return dict(cells=len(changes), medianM=round(float(np.median(c)), 2), maxM=round(float(c.max()), 2))


def blend_axes(route, heights, d, axes, weight):
    """Match the fallback camera in worldViewer.sync where a partial track rejoins the route."""
    if weight == 1:
        return axes
    from scipy.spatial.transform import Rotation, Slerp
    dx, dy, dz = [np.diff(np.interp([d-2, d+4], route[:, 0], v))[0] for v in (route[:, 1], heights, route[:, 2])]
    if np.hypot(dx, dz) < 1e-6:
        return axes
    forward = np.array([dx, dy, dz])/np.linalg.norm([dx, dy, dz])
    right = np.array([-dz, 0., dx])/np.hypot(dx, dz)
    base = np.stack((right, np.cross(forward, right), forward))
    return Slerp([0., 1.], Rotation.from_matrix([base, axes]))(weight).as_matrix().tolist()


def video_track(out, data, lat, lon, first_five, *, path=None, project=None):
    """The video clock on the landscape: per matched video time the route distance, road height and grade.

    `shot` changes at every cut, break and unmatched stretch, so the viewer never bridges them.
    Outside reconstructed spans the camera rides the modelled driving line at eye height.
    """
    with np.load(out / "refine/result.npz") as result:
        grid = export.out_grid(result)
    if "t" not in grid:
        return None
    t = np.asarray(grid["t"], float)
    cuts = export.cut_plan(out) or {}
    usable = ~np.asarray(grid["extrap"], bool) & (t >= (cuts.get("intro_end") or 0))
    if first_five:
        usable &= t < PREVIEW_SECONDS
    route = np.asarray(data["route"], float)
    stations = np.flatnonzero(np.r_[True, np.diff(haversine_arc(lat, lon)) > .01])
    arc = stations * dem.SAMPLE_M
    if path is None:
        path = camera_path.load(out, first_five)
    s = np.array(grid["s"], float)
    camera_path.interpolate(path, t, s)
    usable &= (s >= arc[0]) & (s <= arc[-1])
    if not usable.any():
        return None
    boundaries = np.union1d(cuts.get("times", []), cuts.get("breaks", []))
    shot = np.searchsorted(boundaries, t, side="right") + np.cumsum(~usable)
    distance = np.interp(s, arc, route[:, 0])
    heights = np.asarray(data["road"], float)[:, 0]
    y = np.interp(distance, route[:, 0], heights)
    a, b = np.interp(distance-2, route[:, 0], heights), np.interp(distance+4, route[:, 0], heights)
    run = np.minimum(route[-1, 0], distance+4)-np.maximum(0., distance-2)
    grade = np.arctan2(b-a, np.maximum(run, 1e-6))
    samples = np.column_stack((t.round(3), distance.round(3), shot, y.round(3), grade.round(6)))[usable]
    focal = float((project or jload(out / "project.json")).get("steps", {}).get("route_search", {}).get("summary", {}).get("f_eff") or 360)
    track = dict(samples=[[float(v[0]), float(v[1]), int(v[2]), float(v[3]), float(v[4])] for v in samples],
                poses=[], size=[640, 360], height=1.6, lens=[focal, focal, 320., 180.])
    if path:
        for p in path["poses"]:
            if not samples[0, 0] <= p["t"] <= samples[-1, 0] or p["s"] > arc[-1]:
                continue
            d = float(np.interp(p["s"], arc, route[:, 0]))
            # Retain the solver's eye clearance even if the height profile has been edited.
            w = p["weight"]
            eye = float(np.interp(d, route[:, 0], heights)) + w*p["eye"] + (1-w)*track["height"]
            track["poses"].append(dict(t=p["t"], distance=d, block=p["block"], kind=p["kind"],
                                       C=[p["x"], eye, p["z"]], R=blend_axes(route, heights, d, p["R"], w)))
        if track["poses"]:
            track.update(size=path["size"], lens=path["lens"])
            if path.get("frameArchive"):
                track["frameArchive"] = path["frameArchive"]
            if path.get("automatic"):
                track["automatic"] = path["automatic"]
            if np.any(np.diff([p["distance"] for p in track["poses"]]) <= 0):
                # An edit can replay a bend. Only the video clock is unambiguous.
                for pose in track["poses"]:
                    del pose["distance"]
    return track


def refresh_video(out, saved, first_five):
    """Overlay local camera and scenery caches without rewriting the shared landscape."""
    camera = (out/"camera/trajectory.json").is_file() or any(path.is_file() for path in camera_path.variants(out))
    cache = camera_path.cache_file(out, '-scenery')
    scenery = first_five and cache.is_file()
    if not camera and not scenery:
        return None
    data, lat, lon = read_landscape(out, saved, first_five)
    if camera:
        from . import camera_frames
        data["video"] = video_track(out, data, lat, lon, first_five)
        camera_frames.attach(out, data["video"], first_five)
    if scenery:
        try:
            layer = jload(cache)
            if layer['route'] == data['route'] and layer['origin'] == [lon[0], lat[0]]:
                scene = layer['scenery']
                if all(k in scene for k in ('trees', 'houses', 'cover', 'summary', 'credits')):
                    data['sources'] = list(dict.fromkeys(data['sources'] + scene['credits']))
                    data['scenery'] = scene
                    return data
        except (OSError, ValueError, TypeError, KeyError) as error:
            logging.warning('Scenery unavailable: %s', error)
    return data if camera else None


def read_landscape(out, saved, first_five):
    data = jload(saved)
    lat, lon = route_inputs(out, first_five)
    x, north = to_metres(lat, lon, lat[0], lon[0])
    d = haversine_arc(lat, lon)
    expected = np.column_stack((d, x, -north))[np.r_[True, np.diff(d) > .01]]
    if len(expected) != len(data["route"]) or not np.allclose(data["route"], expected, atol=.002, rtol=0):
        raise ValueError("Die gespeicherte Landschaft gehört zu einer anderen Route. Bitte neu aufbauen.")
    return data, lat, lon


def project(out, directory, *, first_five=False, with_horizon=True):
    """The landscape of a finished run: corridor, road, lift and (optionally) horizon."""
    out, directory = Path(out), Path(directory)
    lat, lon = route_inputs(out, first_five)
    data = build(lat, lon, directory)
    hz = None
    if with_horizon:
        name = "horizon-first-five.npz" if first_five else "horizon.npz"
        try:
            data["horizon"] = horizon(data, float(lat[0]), float(lon[0]), directory, out / "world" / name)
            data["sources"] = list(dict.fromkeys(data["sources"] + data["horizon"]["sources"]))
            data["horizon"]["rings"] = horizon_mesh(out / "world" / name)
            hz = Horizon(out / "world" / name)
        except (OSError, ValueError) as error:
            logging.warning("Horizon unavailable: %s", error)
            data["horizon"] = None
    if hz is not None:
        data["blend"] = align_fallback(data, hz)
    add_road(data, out, directory, lat, lon, first_five)
    try:
        data["streets"] = world_streets.profiles(data, out, directory, lat[0], lon[0], cross_sections, PAD_M)
        if data["streets"]:
            data["sources"].append(world_streets.CREDIT)
    except (OSError, KeyError, ValueError, RuntimeError, sh.errors.GEOSException) as error:
        logging.warning("Street geometry unavailable: %s", error)
        data["streets"] = []
    if data["streets"] and data["step"] > 2:
        try:
            data["streetBanks"] = street_banks(data, directory, lat[0], lon[0])
        except (OSError, KeyError, ValueError, RuntimeError) as error:
            logging.warning("Street banks unavailable: %s", error)
    data["lift"] = lift_tiles(data)
    try:
        data["video"] = video_track(out, data, lat, lon, first_five)
    except (OSError, KeyError, ValueError) as error:
        logging.warning("Video clock unavailable: %s", error)
        data["video"] = None
    return data
