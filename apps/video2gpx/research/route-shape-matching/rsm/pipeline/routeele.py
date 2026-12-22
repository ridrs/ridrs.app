# SPDX-License-Identifier: AGPL-3.0-or-later
"""python -m rsm.pipeline route-elevation: road heights for a plain route GPX (no video, no run directory).

For a route the user planned (for example the Ötztaler Radmarathon for a ridrs route ride, plans/routen-mit-videos.md) the pipeline's
elevation stage is reused as it is:
  1. read the GPX line (trkpt or rtept; existing heights are only used for the comparison in the report);
  2. with an OSM .pbf: snap the line onto the road network (guide points every GUIDE_M, candidate edges within SNAP_BAND_M, shortest
     path between consecutive guides, dynamic programming over the candidates; the same pieces as the route edit in reroute.py). The
     result is the OSM road geometry, so corners the GPX cuts (30 m chords in hairpins) are back on the road, and the tunnels and bridges
     come from the OSM tags. Without a .pbf the GPX line itself is used (no tunnels, no bridges);
  3. download the missing national / regional elevation blocks along the line (demsrc.fetch, optional);
  4. export.corrected_elevation: corridor samples every 5 m, robust road-height estimator, terrain-adaptive stiffness, tunnel and bridge
     interpolation, grade clamp (ELEVATION_STRATEGY.md);
  5. write a GPX with a point every --step m (default 5 m) on the matched line and a JSON report.

Nothing here changes the profile code; the run pipeline does not import this module.
"""
from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from pathlib import Path
from xml.sax.saxutils import escape

import numpy as np

from . import VERSION, dem as D

GUIDE_M = 40.0          # spacing of the guide points along the input line (a shortcut longer than this cannot bypass a guide)
SNAP_BAND_M = 25.0      # candidate edges: within this distance of the nearest road at the guide point
MAX_CANDS = 6
SNAP_W = 2.0            # cost per metre of a guide point's distance to its snapped edge
DETOUR_FACTOR = 4.0     # a leg between two guides may cost at most this times their distance plus DETOUR_ADD_M (bounds Dijkstra)
DETOUR_ADD_M = 300.0
OFF_ROUTE_M = 25.0      # report stretches where the matched line is further than this from the input line
GRAPH_MARGIN_M = 800.0
GRADE_WIN_M = 50.0
ATTRIB_OSM = "Route geometry, tunnels and bridges: (c) OpenStreetMap contributors (ODbL)"


# ------------------------------------------------------------------ GPX in / out
_PT = re.compile(r"<(?:\w+:)?(trkpt|rtept)\b([^>]*?)(/>|>(.*?)</(?:\w+:)?\1>)", re.S)
_ATTR = re.compile(r"""(lat|lon)\s*=\s*["']([-+0-9.eE]+)["']""")
_ELE = re.compile(r"<(?:\w+:)?ele>\s*([-+0-9.eE]+)\s*</(?:\w+:)?ele>")
_NAME = re.compile(r"<(?:\w+:)?name>(.*?)</(?:\w+:)?name>", re.S)


def read_gpx(path: Path) -> dict:
    """-> {lat, lon, ele (NaN where missing), name}. Track points win over route points when both exist."""
    txt = Path(path).read_text(encoding="utf-8", errors="replace")
    rows = {"trkpt": [], "rtept": []}
    for m in _PT.finditer(txt):
        a = dict(_ATTR.findall(m.group(2)))
        if "lat" not in a or "lon" not in a:
            continue
        e = _ELE.search(m.group(4) or "")
        rows[m.group(1)].append((float(a["lat"]), float(a["lon"]), float(e.group(1)) if e else np.nan))
    pts = rows["trkpt"] or rows["rtept"]
    if len(pts) < 2:
        raise ValueError(f"{path}: fewer than 2 track or route points")
    P = np.asarray(pts, float)
    # drop exact repeats (zero-length steps break the arc length)
    keep = np.concatenate([[True], np.any(np.diff(P[:, :2], axis=0) != 0, axis=1)])
    P = P[keep]
    nm = _NAME.search(txt)
    return dict(lat=P[:, 0], lon=P[:, 1], ele=P[:, 2], name=(nm.group(1).strip() if nm else Path(path).stem))


def write_gpx(path: Path, lat, lon, ele, name: str, desc: str) -> None:
    lines = ['<?xml version="1.0" encoding="UTF-8"?>',
             f'<gpx version="1.1" creator="video2gpx route-elevation {VERSION}" xmlns="http://www.topografix.com/GPX/1/1">',
             f" <metadata><name>{escape(name)}</name><desc>{escape(desc)}</desc>"
             f"<time>{datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')}</time></metadata>",
             f" <trk><name>{escape(name)}</name><trkseg>"]
    lines += [f'  <trkpt lat="{a:.7f}" lon="{b:.7f}"><ele>{z:.1f}</ele></trkpt>' for a, b, z in zip(lat, lon, ele)]
    lines += [" </trkseg></trk>", "</gpx>", ""]
    tmp = Path(str(path) + ".tmp")
    tmp.write_text("\n".join(lines), encoding="utf-8")
    tmp.replace(path)


# ------------------------------------------------------------------ geometry
def utm_crs(lat, lon) -> str:
    lat0, lon0 = float(np.mean(lat)), float(np.mean(lon))
    zone = int((lon0 + 180.0) // 6.0) + 1
    return f"EPSG:{(32600 if lat0 >= 0 else 32700) + zone}"


def arc(xy: np.ndarray) -> np.ndarray:
    return np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(xy, axis=0).T))])


def resample(xy: np.ndarray, step: float) -> tuple[np.ndarray, np.ndarray]:
    s = arc(xy)
    g = np.arange(0.0, s[-1], step)
    g = np.append(g, s[-1]) if s[-1] - g[-1] > 1e-6 else g
    return np.column_stack([np.interp(g, s, xy[:, 0]), np.interp(g, s, xy[:, 1])]), g


# ------------------------------------------------------------------ graph and matching
def load_graph(pbf: Path, lat, lon, cache_dir: Path | None):
    """the road + path graph of the line's bounding box (plus margin), cached as npz under cache_dir"""
    from rsm.network.graph import NetGraph
    from . import osm
    from .common import file_sig, sha
    from .reroute import CLASSES_REROUTE, REROUTE_GRAPH_VERSION, reroute_way_ok
    s, w, n, e = D.expand_bbox(np.asarray(lat), np.asarray(lon), GRAPH_MARGIN_M)
    box = dict(south=s, west=w, north=n, east=e)
    f = None
    if cache_dir is not None:
        key = sha(file_sig(pbf), box, list(CLASSES_REROUTE), REROUTE_GRAPH_VERSION, "route-elevation1")
        f = Path(cache_dir) / f"graph_route_{key}.npz"
        if f.exists():
            return NetGraph.load(f)
    ex = osm.extract(str(pbf), CLASSES_REROUTE, {"route": box}, lambda _f: None, way_filter=reroute_way_ok)
    g = osm.build_graph(*ex["route"], allow_contraflow_bike=True)
    if f is not None:
        f.parent.mkdir(parents=True, exist_ok=True)
        g.save(f)
    return g


def _legs(g, adj, w_scale, ca, cb, max_cost: float) -> dict:
    """shortest edge chains from each candidate of ca to each of cb (as reroute._segment_paths, but Dijkstra bounded by max_cost)"""
    from .reroute import UTURN_PENALTY_M, _dijkstra_targets, _is_reverse
    tgt = {int(g.edge_u[eb]) for eb, _, _ in cb}
    cache = {}
    out = {}
    for i, (ea, off_a, _) in enumerate(ca):
        va = int(g.edge_v[ea])
        if va not in cache:
            cache[va] = _dijkstra_targets(adj, va, tgt, max_cost=max_cost)
        rem_a = max(float(g.edge_len[ea]) - off_a, 0.0) * float(w_scale[ea])
        for j, (eb, off_b, _) in enumerate(cb):
            if ea == eb and off_b >= off_a - 1e-6:
                out[(i, j)] = ((off_b - off_a) * float(w_scale[ea]), [])
                continue
            hit = cache[va].get(int(g.edge_u[eb]))
            if hit is None:
                continue
            mid_cost, mid = hit
            chain = [ea, *mid, eb]
            ut = UTURN_PENALTY_M * (_is_reverse(g, chain[0], chain[1]) + (len(chain) > 2 and _is_reverse(g, chain[-2], chain[-1])))
            out[(i, j)] = (rem_a + mid_cost + off_b * float(w_scale[eb]) + ut, mid)
    return out


def match_line(g, xy: np.ndarray, guide_m: float = GUIDE_M, progress=None):
    """snap the polyline xy (graph CRS) onto g -> (RoutePath, info). Guides that no leg reaches are skipped and counted."""
    from scipy.spatial import cKDTree
    from .reroute import _base_edge_weights, _build_adj, _build_edge_index, _build_trimmed_path, _snap_candidates
    tree, sample_eid = _build_edge_index(g)
    w_scale = _base_edge_weights(g, xy)
    adj = _build_adj(g, w_scale)
    guides, gs = resample(xy, guide_m)
    snaps = []
    no_road = 0
    for k, p in enumerate(guides):
        c = _snap_candidates(g, tree, sample_eid, p, max_cands=MAX_CANDS, band_m=SNAP_BAND_M)
        if not c or c[0][2] > 4 * SNAP_BAND_M:
            no_road += 1
            continue
        snaps.append((k, c))
    if len(snaps) < 2:
        raise ValueError("no road of the OSM extract near the route")
    k0, cands = snaps[0]
    cost = [c[2] * SNAP_W for c in cands]
    chains = [[c[0]] for c in cands]
    start = list(range(len(cands)))
    first = cands
    skipped = 0
    n = len(snaps)
    for t, (k, nxt) in enumerate(snaps[1:], start=1):
        dist = float(gs[k] - gs[k0])
        legs = _legs(g, adj, w_scale, cands, nxt, DETOUR_FACTOR * dist + DETOUR_ADD_M)
        nc, nch, nst = [np.inf] * len(nxt), [None] * len(nxt), [0] * len(nxt)
        for j, (eb, _, db) in enumerate(nxt):
            best, bi = np.inf, -1
            for i in range(len(cands)):
                if (i, j) in legs and np.isfinite(cost[i]):
                    v = cost[i] + legs[(i, j)][0] + db * SNAP_W
                    if v < best:
                        best, bi = v, i
            if bi >= 0:
                mid = legs[(bi, j)][1]
                ch = list(chains[bi])
                if not (cands[bi][0] == eb and not mid):
                    ch.extend(mid)
                    ch.append(eb)
                nc[j], nch[j], nst[j] = best, ch, start[bi]
        if not any(np.isfinite(nc)):
            skipped += 1
            continue
        cands, cost, chains, start, k0 = nxt, nc, nch, nst, k
        if progress and t % 200 == 0:
            progress(t / n)
    j = int(np.argmin(cost))
    path = _build_trimmed_path(g, chains[j], first[start[j]][1], cands[j][1])
    # distance of the matched line to the input line, and back
    t_in = cKDTree(resample(xy, 5.0)[0])
    d_m, _ = t_in.query(path.xy)
    t_m = cKDTree(path.xy)
    d_in, _ = t_m.query(resample(xy, 5.0)[0])
    info = dict(guides=len(guides), guides_no_road=no_road, guides_unreachable=skipped, edges=len(path.occ),
                length_in_m=round(float(arc(xy)[-1]), 1), length_matched_m=round(path.length, 1),
                max_dist_matched_to_input_m=round(float(d_m.max()), 1), max_dist_input_to_matched_m=round(float(d_in.max()), 1),
                mean_dist_input_to_matched_m=round(float(d_in.mean()), 2),
                off_route=_stretches(path.sg, d_m > OFF_ROUTE_M))
    return path, info


def _stretches(s: np.ndarray, mask: np.ndarray, min_len: float = 0.0) -> list[list[float]]:
    """[[km_from, km_to], ...] of the runs where mask is True"""
    out = []
    m = np.concatenate([[False], np.asarray(mask, bool), [False]])
    a = np.flatnonzero(m[1:] & ~m[:-1])
    b = np.flatnonzero(~m[1:] & m[:-1]) - 1
    for i, j in zip(a, b):
        if s[j] - s[i] >= min_len:
            out.append([round(float(s[i]) / 1000, 3), round(float(s[j]) / 1000, 3)])
    return out


# ------------------------------------------------------------------ figures
def max_grade(grid: np.ndarray, z: np.ndarray, win: float = GRADE_WIN_M) -> tuple[float, float]:
    """steepest grade over `win` (percent, signed by direction of travel) and where (km)"""
    k = max(1, int(round(win / (grid[1] - grid[0])))) if len(grid) > 1 else 1
    if len(z) <= k:
        return 0.0, 0.0
    gr = (z[k:] - z[:-k]) / (grid[k:] - grid[:-k]) * 100.0
    i = int(np.argmax(np.abs(gr)))
    return round(float(gr[i]), 1), round(float(grid[i]) / 1000, 3)


def figures(grid, z) -> dict:
    up, down = D.ascent_descent(z)
    g, at = max_grade(grid, z)
    return dict(ascent_m=round(float(up), 1), descent_m=round(float(down), 1), min_m=round(float(np.min(z)), 1), max_m=round(float(np.max(z)), 1),
                max_grade_pct=g, max_grade_at_km=at)


def biggest_differences(grid, a, b, n: int = 8, win_m: float = 500.0) -> list[dict]:
    """the n stretches of win_m where profiles a and b differ most in mean absolute height"""
    k = max(1, int(win_m / (grid[1] - grid[0])))
    d = np.abs(np.asarray(a) - np.asarray(b))
    if len(d) < k:
        return []
    m = np.convolve(d, np.ones(k) / k, mode="valid")
    out, used = [], np.zeros(len(m), bool)
    for i in np.argsort(-m):
        if used[i]:
            continue
        out.append(dict(km=round(float(grid[i]) / 1000, 2), mean_abs_diff_m=round(float(m[i]), 1)))
        used[max(0, i - k):i + k] = True
        if len(out) >= n:
            break
    return out


# ------------------------------------------------------------------ the command
def route_elevation(gpx: Path, dest: Path, dem_dir: Path, pbf: Path | None = None, report: Path | None = None, step: float = 5.0,
                    fetch: bool = True, sources=None, cache_dir: Path | None = None, title: str | None = None, emit=None) -> dict:
    from pyproj import Transformer
    from . import demsrc as S
    from .export import bridges_from_graph, corrected_elevation
    say = emit or (lambda _o: None)
    prog = lambda pct, phase: say({"type": "step", "id": "route-elevation", "index": 1, "of": 1, "state": "running", "pct": round(float(pct), 1), "phase": phase})

    R = read_gpx(gpx)
    crs = utm_crs(R["lat"], R["lon"])
    to_xy = Transformer.from_crs(4326, crs, always_xy=True)
    x, y = to_xy.transform(R["lon"], R["lat"])
    xy_in = np.column_stack([x, y])
    rep: dict = dict(input=str(gpx), name=title or R["name"], points_in=int(len(xy_in)))

    # 1. the line: matched on OSM, or the input itself
    if pbf is not None:
        prog(2, "map")
        g = load_graph(Path(pbf), R["lat"], R["lon"], cache_dir)
        if g.crs != crs:
            raise ValueError(f"graph CRS {g.crs} differs from the route's {crs}")
        prog(10, "match")
        path, minfo = match_line(g, xy_in, progress=lambda f: prog(10 + 30 * f, "match"))
        sg1, xy1 = path.sg, path.xy
        tunnel1 = np.asarray(path.tunnel, bool)
        bridge1 = bridges_from_graph(g, xy1)
        rep["match"] = minfo
        rep["line"] = "osm"
    else:
        xy1, sg1 = resample(xy_in, 1.0)
        tunnel1 = bridge1 = np.zeros(len(sg1), bool)
        rep["line"] = "input"
    L = float(sg1[-1])
    grid = np.arange(0.0, L + 1e-6, D.SAMPLE_M)
    gx, gy = np.interp(grid, sg1, xy1[:, 0]), np.interp(grid, sg1, xy1[:, 1])
    to_ll = Transformer.from_crs(crs, 4326, always_xy=True)
    glon, glat = (np.asarray(v, float) for v in to_ll.transform(gx, gy))
    gi = np.clip(np.searchsorted(sg1, grid), 0, len(sg1) - 1)
    tunnel, bridge = tunnel1[gi], bridge1[gi]
    rep.update(length_m=round(L, 1), tunnel_m=round(float(tunnel.sum()) * D.SAMPLE_M, 0), bridge_m=round(float(bridge.sum()) * D.SAMPLE_M, 0),
               tunnels=_stretches(grid, tunnel), bridges=_stretches(grid, bridge, 20.0))

    # 2. elevation data
    tiles = D.tiles_for_bbox(*D.expand_bbox(glat, glon, 500.0))
    dm = D.Dem(dem_dir)
    miss = dm.missing(tiles)
    dm.close()
    if miss:
        raise FileNotFoundError(f"Copernicus tiles missing in {dem_dir}: {', '.join(miss)}")
    names = sources
    if fetch:
        prog(42, "download")
        r = S.fetch(glat, glon, Path(dem_dir), names, progress=lambda k, n, b, it: prog(42 + 30 * k / max(n, 1), f"download {it['source']}"))
        rep["fetch"] = r
    p = S.plan(glat, glon, Path(dem_dir), names)
    rep["sources_plan"] = {k: dict(blocks=v["blocks"], missing=v["missing"]) for k, v in p["sources"].items()}

    # 3. profile
    prog(75, "profile")
    z, z_raw, st = corrected_elevation(Path(dem_dir), glat, glon, grid, tunnel, bridge)
    rep["elevation"] = dict(final=figures(grid, z), copernicus_axis_raw=figures(grid, z_raw),
                            source=st.get("source"), attribution=st.get("attribution"), sources=st.get("sources"),
                            **{k: st[k] for k in ("strategy_share", "source_share", "terrace_share") if k in st})
    if np.isfinite(R["ele"]).all():
        s_in = arc(xy_in)
        if pbf is not None:
            # input heights at the matched grid: by nearest input arc of each grid point
            from scipy.spatial import cKDTree
            _, ii = cKDTree(xy_in).query(np.column_stack([gx, gy]))
            z_in = R["ele"][ii]
        else:
            z_in = np.interp(grid, s_in, R["ele"])
        rep["elevation"]["input"] = figures(grid, z_in)
        rep["elevation"]["largest_diff_to_input"] = biggest_differences(grid, z, z_in)

    # 4. output
    prog(90, "write")
    og = np.arange(0.0, L + 1e-6, step)
    if og[-1] < L - 1e-6:
        og = np.append(og, L)
    ox, oy = np.interp(og, sg1, xy1[:, 0]), np.interp(og, sg1, xy1[:, 1])
    olon, olat = to_ll.transform(ox, oy)
    oz = np.interp(og, grid, z)
    attrib = "; ".join(x for x in ((ATTRIB_OSM if pbf is not None else None), st.get("attribution")) if x)
    desc = f"Road heights from video2gpx route-elevation ({rep['line']} line, {len(og)} points every {step:g} m). {attrib}"
    write_gpx(Path(dest), olat, olon, oz, rep["name"], desc)
    rep.update(dest=str(dest), points_out=int(len(og)), step_m=step, version=VERSION)
    if report is not None:
        Path(report).write_text(json.dumps(rep, indent=1, ensure_ascii=False, default=float), encoding="utf-8")
    prog(100, "done")
    return rep
