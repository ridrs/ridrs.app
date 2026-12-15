# SPDX-License-Identifier: AGPL-3.0-or-later
"""Offline road elevations from Regione Campania DBGT. Keep vector data out of the DEM stack."""
from __future__ import annotations

import hashlib
import io
import os
import zipfile
from pathlib import Path

import numpy as np
from pyproj import Transformer
import shapely as sh
from scipy.ndimage import gaussian_filter1d, maximum_filter1d

from . import dem

NAME = "it_campania_dbgt"
TITLE = "3D-Straßenachse (Regione Campania DBGT)"
SOURCE = dict(name=NAME, title=TITLE, licence="CC BY 4.0",
              attribution="Regione Campania, DBGT 2020 ed. 2024, interpolated road axes, "
                          "https://sit.regione.campania.it/carta-tecnica-regionale (CC BY 4.0, https://creativecommons.org/licenses/by/4.0/)")
RADIUS = 6.0


def load(directory, lat, lon, names=None):
    """Return only data near this route. The content revision invalidates profiles even on in-place replacement."""
    if names is None and os.environ.get("RSM_DEM_SOURCES"):
        names = [s.strip() for s in os.environ["RSM_DEM_SOURCES"].split(",")]
    if not directory or (names is not None and NAME not in names) or len(lat) < 2:
        return None
    path = Path(directory) / NAME / "roads.npz"
    if not path.is_file() or not np.any((lon >= 13) & (lon <= 16) & (lat >= 39.8) & (lat <= 41.7)):
        return None
    xy = np.column_stack(Transformer.from_crs(4326, 25833, always_xy=True).transform(lon, lat))
    try:
        payload = path.read_bytes()
        with np.load(io.BytesIO(payload), allow_pickle=False) as data:
            edges, kind = data["edges"], data["kind"]
        if edges.shape != (len(kind), 2, 3) or kind.ndim != 1:
            return None
        keep = (np.isfinite(edges).all(axis=(1, 2)) & np.isin(kind, [1, 2, 3])
                & (edges[:, :, 2] > 0).all(axis=1)
                & (edges[:, :, :2].max(axis=1) >= xy.min(axis=0) - RADIUS).all(axis=1)
                & (edges[:, :, :2].min(axis=1) <= xy.max(axis=0) + RADIUS).all(axis=1))
        if keep.any():
            return xy, edges[keep], kind[keep], int(hashlib.sha256(payload).hexdigest()[:12], 16)
    except (OSError, EOFError, KeyError, TypeError, ValueError, zipfile.BadZipFile):
        pass  # an incomplete optional cache must not disable terrain
    return None


def match(xy, edges, kind, tunnel, bridge):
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
    out[i[best]] = elevations[best]
    minimum = np.full(len(xy), np.inf)
    minimum[i[best]] = cost[best]
    conflict = (cost <= minimum[i] + 1) & (abs(elevations - out[i]) > 2)
    out[i[usable & conflict]] = np.nan
    return out


def _runs(mask):
    return np.flatnonzero(np.diff(np.r_[False, mask, False])).reshape(-1, 2)


def combine(terrain, raw, ds):
    """Use supported runs, with short gap interpolation and a tapered terrain residual at longer gaps."""
    z = np.where(np.isfinite(raw) & (raw > 0), raw, np.nan)
    jumps = abs(np.diff(z)) > .30 * ds
    z[maximum_filter1d(np.r_[False, jumps] | np.r_[jumps, False], 5)] = np.nan
    # A short island between two incompatible levels often belongs to an overpass.
    for start, end in _runs(np.isfinite(z)):
        if (end - start - 1) * ds < 50:
            z[start:end] = np.nan
    direct = np.isfinite(z)
    if not direct.any():
        return terrain, direct, direct
    for a, b in _runs(~direct):
        if a and b < len(z) and (b-a+1)*ds <= 100 and abs(z[b]-z[a-1]) <= .15*(b-a+1)*ds:
            z[a:b] = np.linspace(z[a-1], z[b], b-a+2)[1:-1]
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
