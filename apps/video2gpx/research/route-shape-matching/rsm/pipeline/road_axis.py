# SPDX-License-Identifier: AGPL-3.0-or-later
"""Offline road elevations from Regione Campania DBGT. Keep vector data out of the DEM stack."""
from __future__ import annotations

import heapq
import hashlib
import io
import os
import zipfile
from pathlib import Path

import numpy as np
from pyproj import Transformer
import shapely as sh
from scipy.spatial import cKDTree
from scipy.ndimage import gaussian_filter1d, maximum_filter1d

from . import dem

NAME = "it_campania_dbgt"
TITLE = "3D-Straßenachse (Regione Campania DBGT)"
SOURCE = dict(name=NAME, title=TITLE, licence="CC BY 4.0",
              attribution="Regione Campania, DBGT 2020 ed. 2024, interpolated road axes, "
                          "https://sit.regione.campania.it/carta-tecnica-regionale (CC BY 4.0, https://creativecommons.org/licenses/by/4.0/)")
RADIUS = 6.0
CHECK_GRADE = .10
REJECT_GRADE = .20


def _over(rise, run, limit):
    # Compare before rounding vertices or projecting them onto the route grid.
    return np.abs(rise) > limit * run + 1e-8


def _touching(steps):
    return np.r_[False, steps] | np.r_[steps, False]


def _grade_checks(z, ds):
    """Reject jumps. A steep step needs neighbouring grades of similar size and sign."""
    rise = np.diff(z)
    hard = _over(rise, ds, REJECT_GRADE)
    steep = _over(rise, ds, CHECK_GRADE)
    isolated = np.zeros_like(steep)
    for i in np.flatnonzero(steep & ~hard):
        window = slice(max(0, i-2), i+3)
        consistent = (abs(rise[window]-rise[i]) <= .04*ds) & ~hard[window]
        isolated[i] = consistent.sum() < 3
    return _touching(hard), _touching(steep), _touching(isolated)


def _enabled(directory, lat, lon, names=None):
    if names is None and os.environ.get("RSM_DEM_SOURCES"):
        names = [s.strip() for s in os.environ["RSM_DEM_SOURCES"].split(",")]
    return (directory and (names is None or NAME in names) and len(lat) >= 2
            and np.any((lon >= 13) & (lon <= 16) & (lat >= 39.8) & (lat <= 41.7)))


def carriageways(directory, lat, lon):
    """Optional Campania AC_VEI polygons for the world preview only."""
    if not _enabled(directory, lat, lon):
        return None
    try:
        with np.load(Path(directory) / NAME / "carriageways.npz", allow_pickle=False) as data:
            encoded = data["polygons"].tobytes().decode("ascii").splitlines()
        polygons = sh.from_wkb(encoded, on_invalid="ignore")
        valid = np.isin(sh.get_type_id(polygons), [3, 6]) & sh.is_valid(polygons)
        return polygons[valid] if valid.any() else None
    except (OSError, EOFError, KeyError, TypeError, ValueError, zipfile.BadZipFile, sh.errors.GEOSException):
        return None


def load(directory, lat, lon, names=None, *, details=False):
    """Return only data near this route. The content revision invalidates profiles even on in-place replacement."""
    if not _enabled(directory, lat, lon, names):
        return None
    path = Path(directory) / NAME / "roads.npz"
    if not path.is_file():
        return None
    xy = np.column_stack(Transformer.from_crs(4326, 25833, always_xy=True).transform(lon, lat))
    try:
        payload = path.read_bytes()
        with np.load(io.BytesIO(payload), allow_pickle=False) as data:
            edges, kind = data["edges"], data["kind"]
            extra = {}
            if details:
                for key in ("deck", "tube", "rail", "surface"):
                    if key in data:
                        extra[key] = sh.from_wkb(data[key].tobytes().decode("ascii").splitlines(), on_invalid="ignore")
                if "marks" in data:
                    marks = data["marks"].reshape(-1, 3)
                    extra["marks"] = marks[np.isfinite(marks).all(axis=1)]
        if edges.shape != (len(kind), 2, 3) or kind.ndim != 1:
            return None
        keep = (np.isfinite(edges).all(axis=(1, 2)) & np.isin(kind, [1, 2, 3])
                & (edges[:, :, 2] > 0).all(axis=1)
                & (edges[:, :, :2].max(axis=1) >= xy.min(axis=0) - 40).all(axis=1)
                & (edges[:, :, :2].min(axis=1) <= xy.max(axis=0) + 40).all(axis=1))
        if keep.any():
            result = xy, edges[keep], kind[keep], int(hashlib.sha256(payload).hexdigest()[:12], 16)
            return (*result, extra) if details else result
    except (OSError, EOFError, KeyError, TypeError, ValueError, zipfile.BadZipFile):
        pass  # an incomplete optional cache must not disable terrain
    return None


def match(xy, edges, kind, tunnel, bridge, evidence=None):
    """Project in metres. Reject ambiguous decks and never take an overlying road inside a mapped tunnel."""
    out = np.full(len(xy), np.nan)
    lines = edges[:, :, :2]
    i, j = sh.STRtree(sh.linestrings(lines)).query(sh.points(xy), predicate="dwithin", distance=RADIUS)
    a = lines[j, 0]
    v = lines[j, 1] - a
    length = np.maximum(np.linalg.norm(v, axis=1), 1e-8)
    t = ((xy[i] - a) * v).sum(axis=1) / length**2
    h = t.clip(0, 1)
    dist = np.linalg.norm(xy[i] - a - h[:, None] * v, axis=1)
    tangent = np.gradient(xy, axis=0)[i]
    cosine = abs((tangent * v).sum(axis=1)) / (length * np.maximum(np.linalg.norm(tangent, axis=1), 1e-8))
    # No elevation prior in the candidate score. A bridge may be longer in one map than the other.
    usable = (length <= 60) & (cosine >= np.cos(np.deg2rad(40))) & (~tunnel[i] | (kind[j] == 3))
    cost = dist + 6 * (1 - cosine) + 3 * (bridge[i] & (kind[j] != 2))
    order = np.lexsort((j, cost, i))
    order = order[usable[order]]
    if not len(order):
        return out
    best = order[np.r_[True, np.diff(i[order]) != 0]]
    elevations = edges[j, 0, 2] + h * (edges[j, 1, 2] - edges[j, 0, 2])
    # Select geometry first. Removing the nearest road from the search could
    # silently switch the rider onto a parallel road at another level.
    rise = edges[j,1,2] - edges[j,0,2]
    rejected = _over(rise, length, REJECT_GRADE)
    usable &= ~rejected
    out[i[best]] = np.where(rejected[best], np.nan, elevations[best])
    minimum = np.full(len(xy), np.inf)
    minimum[i[best]] = cost[best]
    conflict = (cost <= minimum[i] + 1) & (abs(elevations - out[i]) > 2)
    out[i[usable & conflict]] = np.nan
    if evidence is not None:
        evidence["ambiguous"][i[usable & conflict]] = True
        evidence["structure"][i[best]] = kind[j[best]] != 1
        for key, mask in (("rejected", rejected), ("steep", _over(rise, length, CHECK_GRADE))):
            if key in evidence:
                evidence[key][i[best]] = mask[best]
        # A near, almost parallel alternative can win for a few stations. A second
        # level is a reason to require independent support before filling a gap.
        disputed = usable & (cost <= minimum[i]+3) & (abs(elevations-out[i]) > 2)
        evidence["ambiguous"][i[disputed]] = True
    return out


def _runs(mask):
    return np.flatnonzero(np.diff(np.r_[False, mask, False])).reshape(-1, 2)


def combine(terrain, raw, ds, checks=None):
    """Use supported runs, with short gap interpolation and a tapered terrain residual at longer gaps."""
    z = np.where(np.isfinite(raw) & (raw > 0), raw, np.nan)
    hard, steep, isolated = _grade_checks(z, ds)
    # A level switch between projected roads also contaminates the immediate approaches.
    discard = maximum_filter1d(hard, 5) | isolated
    if checks is not None:
        discard |= checks["rejected"]
        checks["steep"] |= steep
        checks["rejected"][:] = discard
    z[discard] = np.nan

    # A few suspect vertices should not fragment a long sound road into
    # islands. Only bridge them with a moderate chord between surviving levels.
    def bridge_gaps(mask, limit):
        for a,b in _runs(mask):
            span = (b-a+1)*ds
            if (a and b < len(z) and span <= limit and
                    abs(z[b]-z[a-1]) <= CHECK_GRADE * span):
                z[a:b] = np.linspace(z[a-1],z[b],b-a+2)[1:-1]

    bridge_gaps(discard, 50)
    # A short island between two incompatible levels often belongs to an overpass.
    for start, end in _runs(np.isfinite(z)):
        if (end - start - 1) * ds < 50 or discard[start:end].mean() > .5:
            z[start:end] = np.nan
    direct = np.isfinite(z) & ~discard
    if not direct.any():
        return terrain.copy(), direct, direct.copy()
    bridge_gaps(~np.isfinite(z), 100)
    supported = np.isfinite(z)
    for a, b in _runs(supported):
        # A short symmetric filter damps isolated vertex noise without extending the DEM smoothing onto the road.
        z[a:b] = gaussian_filter1d(z[a:b], 8 / ds, mode="nearest")
    for a, b in _runs(~supported):
        # Continue the local datum difference into the fallback. Fade by at most 4 cm per metre at an open end.
        left = z[a-1]-terrain[a-1] if a else 0.
        right = z[b]-terrain[b] if b < len(z) else 0.
        x = np.arange(1, b-a+1)*ds
        width = (b-a+1)*ds
        if width < (abs(left)+abs(right))/.04 and a and b < len(z):
            delta = left + (right-left)*x/width
        else:
            delta = np.sign(left)*np.maximum(0, abs(left)-.04*x) + np.sign(right)*np.maximum(0, abs(right)-.04*(width-x))
        z[a:b] = terrain[a:b] + delta
    return dem.clamp_grade(z, ds)[0], direct, supported


def connected_path(route, edges, kinds, heights):
    """Trace a continuous 3D chain, bracketed by reliable stations. Reject wrong levels and detours."""
    # Only the local subgraph is needed. Crossings in XY alone are not junctions.
    inside = ((edges[:, :, :2] >= route.min(axis=0)-40) & (edges[:, :, :2] <= route.max(axis=0)+40)).all(axis=(1,2))
    road = edges[inside & (kinds == 1)]
    delta = road[:,1] - road[:,0]
    road = road[~_over(delta[:,2], np.linalg.norm(delta[:,:2],axis=1), REJECT_GRADE)]
    if not len(road):
        return None
    nodes, ids = np.unique(road.reshape(-1, 3).round(2), axis=0, return_inverse=True)
    near = cKDTree(route)
    distance, station = near.query(nodes[:, :2])
    ends = []
    for point, height in zip(route[[0,-1]], heights):
        delta = np.linalg.norm(nodes[:,:2]-point, axis=1)
        dz = abs(nodes[:,2]-height)
        score = np.where((delta <= 12) & (dz < 1.5), delta+dz, np.inf)
        if not np.isfinite(score).any():
            return None
        ends.append(int(score.argmin()))
    start, end = ends
    if start == end:
        return None
    tangent = np.gradient(route, axis=0)
    tangent /= np.maximum(np.linalg.norm(tangent, axis=1)[:,None], 1e-8)
    adj = [[] for _ in nodes]
    for u, v in ids.reshape(-1,2):
        if max(distance[u], distance[v]) > 40:
            continue
        vector = nodes[v]-nodes[u]
        step = np.linalg.norm(vector[:2])
        if not .001 < step <= 180:
            continue
        for a,b,sign in ((u,v,1), (v,u,-1)):
            align = sign*np.dot(vector[:2], tangent[station[a]])/step
            # Penalise turning away from the travel direction, changing sides and backing up.
            loss = step*(1+((distance[u]+distance[v])/40)**2+1.5*(1-align))
            adj[a].append((b, loss+max(0, station[a]-station[b]-1)*5))
    queue = [(0., start)]
    cost, prev = {start: 0.}, {}
    while queue:
        total, u = heapq.heappop(queue)
        if u == end:
            break
        if total > cost[u]:
            continue
        for v, penalty in adj[u]:
            if total+penalty < cost.get(v, np.inf):
                prev[v], cost[v] = u, total+penalty
                heapq.heappush(queue, (cost[v], v))
    if end not in prev:
        return None
    path = [end]
    while path[-1] != start:
        path.append(prev[path[-1]])
    coords = nodes[path[::-1]]
    arc = np.r_[0, np.cumsum(np.linalg.norm(np.diff(coords[:,:2], axis=0), axis=1))]
    if not .8 <= arc[-1]/((len(route)-1)*dem.SAMPLE_M) <= 1.2:
        return None
    xyz = np.column_stack([np.interp(np.linspace(0, arc[-1], len(route)), arc, col) for col in coords.T])
    hard, _, isolated = _grade_checks(xyz[:,2], dem.SAMPLE_M)
    if hard.any() or isolated.any():
        return None
    if np.linalg.norm(xyz[:,:2]-route, axis=1).max() <= 40:
        return xyz
    return None


def context(xy, extra):
    """Identify structures, support from road surfaces and nearby spot heights, and crossing rail decks."""
    points = sh.points(xy)
    result = {}
    for key in ("deck", "tube", "surface"):
        mask = np.zeros(len(xy), bool)
        if len(extra.get(key, [])):
            station, _ = sh.STRtree(extra[key]).query(points, predicate="intersects")
            mask[station] = True
        result[key] = mask
    rail = np.full(len(xy), np.nan)
    if len(extra.get("rail", [])):
        segments = sh.linestrings(np.stack((xy[:-1], xy[1:]), axis=1))
        lines = extra["rail"]
        rows, cols = sh.STRtree(lines).query(segments, predicate="intersects")
        for r, k in zip(rows, cols):
            pt = segments[r].intersection(lines[k])
            if pt.geom_type == "Point" and lines[k].has_z:
                at = r + int(segments[r].project(pt, normalized=True) > .5)
                rail[at] = lines[k].interpolate(lines[k].project(pt)).z
    marks = np.full(len(xy), np.nan)
    if len(extra.get("marks", [])):
        points = extra["marks"]
        dist, k = cKDTree(points[:,:2]).query(xy)
        marks[dist < 2] = points[k[dist < 2], 2]
    return dict(**result, rail=rail, marks=marks)
