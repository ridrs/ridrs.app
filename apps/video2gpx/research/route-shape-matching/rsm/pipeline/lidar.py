# SPDX-License-Identifier: AGPL-3.0-or-later
"""Optional local DTM tiles and robust road-height anchors on a five metre route grid."""
import hashlib
import os
from pathlib import Path
import zipfile

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view
from pyproj import Transformer
from scipy.linalg import solveh_banded
from scipy.ndimage import gaussian_filter1d

NAME = "it_mase_dtm"
SOURCE = dict(name=NAME, title="LiDAR-Geländemodell (MASE PST DTM 2×2)", licence="MASE PST",
              attribution="MASE, Portale del Servizio per il Territorio, DTM 2×2 derived from LiDAR, https://sim.mase.gov.it/pst/")
BAD_CACHE = (OSError, EOFError, KeyError, TypeError, IndexError, ValueError, zipfile.BadZipFile)


def cache(directory, lat, lon, names=None):
    if names is None and os.environ.get("RSM_DEM_SOURCES"):
        names = [s.strip() for s in os.environ["RSM_DEM_SOURCES"].split(",")]
    if not directory or (names is not None and NAME not in names) or len(lat) < 2:
        return None
    path = Path(directory) / NAME / "tiles.npz"
    if not path.is_file():
        return None
    try:
        with np.load(path, allow_pickle=False) as data:
            bounds = data["bounds"]
        west, south, east, north, dx, dy = bounds.T
        if not (np.isfinite(bounds).all() and (dx > 0).all() and (dy > 0).all()):
            return None
        keep = (west <= max(lon)+.001) & (east >= min(lon)-.001) & (south <= max(lat)+.001) & (north >= min(lat)-.001)
        if keep.any():
            with path.open("rb") as f:
                revision = int(hashlib.file_digest(f, "sha256").hexdigest()[:12], 16)
            return path, np.flatnonzero(keep), bounds, revision
    except BAD_CACHE:
        return None


def _transverse(xy, offsets):
    t = np.gradient(xy, axis=0)
    normal = np.column_stack((-t[:, 1], t[:, 0])) / np.maximum(np.linalg.norm(t, axis=1)[:, None], 1e-8)
    return xy[:, None, :] + normal[:, None, :] * offsets[:, None]


def sample(tiles, xy, crs):
    return _sample(tiles, _transverse(xy, np.arange(-4, 5, 2)), crs)


def _sample(tiles, pts, crs):
    """Bilinear interpolation on pixel centres, including the seam of adjacent tiles."""
    path, ids, bounds, _ = tiles
    lon, lat = Transformer.from_crs(crs, 4326, always_xy=True).transform(*pts.reshape(-1, 2).T)
    try:
        with np.load(path, allow_pickle=False) as data:
            west, _, _, north, dx, dy = bounds[ids[0]]
            x = (lon-west)/dx - .5
            y = (north-lat)/dy - .5
            # Read each intersecting tile once. Each of the four neighbours can
            # belong to a different tile, including at the corner of four tiles.
            a = np.floor(x).astype(int)[:, None] + [0, 0, 1, 1]
            b = np.floor(y).astype(int)[:, None] + [0, 1, 0, 1]
            values = np.full(a.shape, np.nan)
            for k in ids:
                l, bottom, right, u, sx, sy = bounds[k]
                if abs(dx-sx) > 1e-10 or abs(dy-sy) > 1e-10:
                    raise ValueError("Incompatible DTM resolutions")
                c, r = a-round((l-west)/dx), b-round((north-u)/dy)
                m = (c >= 0) & (r >= 0) & (c < round((right-l)/dx)) & (r < round((u-bottom)/dy))
                if m.any():
                    values[m] = data[f"tile{k}"][r[m], c[m]]
            weight = (1-abs(x[:,None]-a))*(1-abs(y[:,None]-b))
            result = np.where(weight > 1e-8, values*weight, 0).sum(axis=1)
        return result.reshape(pts.shape[:2])
    except BAD_CACHE:
        return np.full(pts.shape[:2], np.nan)


# Interpolation pitch, not the native resolution or a count of independent measurements.
_OFFSETS = np.arange(-8., 8.01, .5)


def _flat_strip(data):
    """One vote per station from the nearest quiet two-metre strip, including both ends."""
    windows = np.lib.stride_tricks.sliding_window_view(data, 5, axis=1)
    spread = np.ptp(windows, axis=-1)
    cost = np.where(spread <= .35, abs(_OFFSETS[2:-2]) + spread, np.inf)
    best = cost.argmin(axis=1)
    medians = np.median(windows[np.arange(len(data)),best], axis=1)
    return np.where(np.isfinite(cost.min(axis=1)), medians, np.nan)


def cross_heights(tiles, paths, crs):
    """Keep normals local to each alignment but read the intersecting tiles just once."""
    points = np.concatenate([_transverse(path, _OFFSETS) for path in paths])
    heights = _flat_strip(_sample(tiles, points, crs))
    return np.split(heights, np.cumsum([len(path) for path in paths[:-1]]))


def _votes(window, stride):
    """A station has one vote shared across its five samples. Find the modal intercept for each trial grade."""
    n, size, _ = window.shape
    x = np.repeat((np.arange(size)-size//2)*5., 5)
    weight = np.tile([.10, .23, .34, .23, .10], size)
    points = window.reshape(n, -1)
    center = np.nanmedian(points, axis=1)
    d = points - center[:, None]
    d[~np.isfinite(d)] = 1000.
    score, intercept, slope = np.zeros((3, n))
    index = np.arange(n)[:, None]*123
    votes = np.broadcast_to(weight, d.shape).ravel()
    for g in np.arange(-16, 17, stride)*.01:
        bins = np.rint((d-g*x)*5).astype(int).clip(-61, 61)+61
        hist = np.bincount((index+bins).ravel(), votes, minlength=123*n).reshape(n, 123)
        hist[:, [0,-1]] = 0
        hist = gaussian_filter1d(hist, 1.8, axis=1, mode="constant", truncate=3)
        best = hist.argmax(axis=1)
        strength = hist[np.arange(n), best]
        take = strength > score
        score[take], intercept[take], slope[take] = strength[take], (best[take]-61)*.2, g
    projected = d-x*slope[:, None]
    votes = weight*np.maximum(0, 1-((projected-intercept[:, None])/.8)**2)**2
    total = votes.sum(axis=1)
    # Padded stations beyond the route boundary cannot cast a vote.
    available = np.isfinite(window).any(axis=2).sum(axis=1)
    return center+(votes*projected).sum(axis=1)/np.maximum(total, 1e-8), total/available


def _smooth(z, weights):
    # Penalise squared second differences. Well-supported anchors determine the height.
    n = len(z)
    diag = np.full(n, 6.)
    diag[[0,-1]], diag[[1,-2]] = 1, 5
    off = np.full(n, -4.)
    off[[0,-2]] = -2
    matrix = 50*np.vstack((diag, off, np.ones(n)))
    matrix[0] += weights
    return solveh_banded(matrix, weights*z, lower=True)


def anchors(samples):
    """Combine short-window bends with the dominant line over 50 and 100 m. Never vote across voids."""
    out, support = np.full(len(samples), np.nan), np.zeros(len(samples))
    valid = np.isfinite(samples).any(axis=1)
    for start, end in np.flatnonzero(np.diff(np.r_[False, valid, False])).reshape(-1, 2):
        if end-start < 11:
            continue
        p = np.pad(samples[start:end], ((10,10),(0,0)), constant_values=np.nan)
        windows = sliding_window_view(p, 21, axis=0).transpose(0,2,1)
        for k in range(0, len(windows), 2048):
            w = windows[k:k+2048]
            # Five 5 m cells cover 25 m. Longer windows include both endpoints.
            local, sl = _votes(w[:, 8:13], 4)
            mid, sm = _votes(w[:, 5:16], 2)
            long, sb = _votes(w, 1)
            agree = abs(mid-long) < .8
            bend = (abs(local-mid) < .4) & (sm > sb+.10) & (sl > .55)
            height = np.where(bend, (local+mid)/2, np.where(agree, (mid+2*long)/3, long))
            weight = np.where(bend, sm, np.where(agree, (sm+sb)/2, sb*.5))
            slc = slice(start+k, start+k+len(w))
            out[slc], support[slc] = height, weight
        z = out[start:end]
        weights = np.maximum(.025, (support[start:end]/.7)**2)
        for _ in range(4):
            trend = _smooth(z, weights)
            weights = np.minimum(weights, 1/(1+((trend-z)/.7)**2))
        out[start:end] = _smooth(z, weights)
        support[start:end] *= np.clip(1-abs(out[start:end]-height_for_run(samples[start:end], out[start:end]))/1.6, 0, 1)
    return out, support


def height_for_run(samples, profile):
    """Nearest physical observation; an isolated fitted line has little support."""
    delta = abs(samples-profile[:, None])
    idx = np.argmin(np.where(np.isfinite(delta), delta, np.inf), axis=1)
    return samples[np.arange(len(samples)), idx]
