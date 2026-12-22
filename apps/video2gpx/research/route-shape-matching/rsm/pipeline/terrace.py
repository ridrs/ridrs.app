# SPDX-License-Identifier: AGPL-3.0-or-later
"""The ride's height profile from the laser scanned terrace the road lies on (ADR 0279).

Heights come from the laser terrain alone. Where it has no usable strip (void, bridge, tunnel, a step to
another level) the regular profile supplies the shape in between, never the level: in Campania that is the
grade of the 3D road axis, elsewhere the multi-source terrain estimate. Its height difference to the terrace
is carried linearly from one end of the gap to the other, so there is no step at either side.
"""
import numpy as np
from scipy.linalg import solveh_banded

from . import dem, demsrc, lidar
from .road_axis import _runs
from .world_streets import parallel_limits, terrace_path

ENABLED = True
# Laser terrain with heights in centimetres or decimetres, finest first. The Spanish MDT05 holds whole metres:
# its rounding steps look like terraces. TINITALY is drawn from contour lines and shows none.
SOURCES = (lidar.NAME, "at_als_dtm", "de_by_dgm1", "de_nw_dgm1", "ch_swissalti3d", "de_he_dgm1", "it_bz_dtm", "fr_rgealti")
REACH_M = 5              # scan this far to either side, one sample per metre
ELL_M = 35.              # stiffness of the final fit
NOISE_M = 1.             # scale of the plausibility weight around the fit: a tighter one flattens real short ramps
STEP_M = 1.6             # a rise per station no road has, even with laser noise: another level begins
MIN_RUN = 5              # stations: a shorter piece between two steps or gaps has no grade of its own
TREND_ELL_M, TREND_M = 100., 4.  # a level this far off the stiff fit through its surroundings is not the road


def fit(y, robust, ell=None, scale=None, weight=1., passes=6):
    """Penalised spline through the heights. `robust` stations lose weight away from the fit, the others keep theirs."""
    ell, scale = ell or ELL_M, scale or NOISE_M
    prior = np.broadcast_to(weight, len(y)).astype(float)
    bands = dem._penalty_bands(np.full(len(y), (ell / dem.SAMPLE_M)**4), len(y))
    w = prior
    for k in range(passes):
        system = bands.copy()
        system[2] += w
        z = solveh_banded(system, w * y)
        w = np.where(robust, prior / (1 + ((y - z) / (scale * max(1., 8 / 2**k)))**2), prior)
    return z


def scan(dem_dir, lat, lon):
    """Heights across the road (N, 2 REACH_M + 1) and the main source per station ('' without any)."""
    across = np.arange(-REACH_M, REACH_M + 1.)
    nx, ny, c = dem.corridor_normals(lat, lon, smooth_m=15.)
    lats = lat[:, None] + ny[:, None] * across / 111_320.
    lons = lon[:, None] + nx[:, None] * across / (111_320. * c)
    heights = np.full(lats.shape, np.nan)
    source = np.full(len(lat), "", dtype="<U16")
    names = {s.name for s in demsrc.enabled_sources()}
    tiles = lidar.cache(dem_dir, lat, lon)
    multi = demsrc.Multi(dem_dir)
    try:
        for name in SOURCES:
            missing = ~np.isfinite(heights)
            if not missing.any():
                break
            if name == lidar.NAME:
                if tiles is None:
                    continue
                values = lidar._sample(tiles, np.stack((lons, lats), axis=-1), 4326)[missing]
            elif name in names and dem.MULTI_SOURCE:
                values = multi.sample(name, lats[missing], lons[missing])
            else:
                continue
            heights[missing] = values
            centre = np.isfinite(heights[:, REACH_M]) & (source == "")
            source[centre] = name
    finally:
        multi.close()
    return heights, source, np.column_stack((nx, ny))


def limits(lat, lon, normal):
    """Do not trace the other arm of a hairpin. A second pass over the same road is no neighbour."""
    c = np.cos(np.radians(np.mean(lat)))
    xy = np.column_stack(((lon - lon[0]) * 111_320. * c, (lat - lat[0]) * 111_320.))
    room = parallel_limits(xy, normal, [len(xy)])
    return np.where(room < 1.5, np.inf, room)


def measure(dem_dir, lat, lon, structure):
    """The traced terrace height per station, NaN where there is none, and its source."""
    lat, lon = np.asarray(lat, float), np.asarray(lon, float)
    if not ENABLED or len(lat) < 3:
        return None
    heights, source, normal = scan(dem_dir, lat, lon)
    if not (source != "").any():
        return None
    heights[structure] = np.nan
    distance = np.arange(len(lat)) * dem.SAMPLE_M
    level = terrace_path(heights, distance, limits(lat, lon, normal))[1]
    return level, source


def _drop_short(level, breaks):
    """Remove pieces between voids and steps that are too short to show a grade."""
    ok = np.isfinite(level)
    piece = np.cumsum(np.r_[True, breaks | (ok[1:] != ok[:-1])])
    sizes = np.bincount(piece)
    return np.where(ok & (sizes[piece] >= MIN_RUN), level, np.nan)


def plausible(level, base):
    """Keep only stations that belong to one continuous road."""
    level = _drop_short(level, abs(np.diff(np.nan_to_num(level))) > STEP_M)
    if np.isfinite(level).sum() < MIN_RUN:
        return np.full(len(level), np.nan)
    ok = np.isfinite(level)
    trend = fit(fill(level, base), ok, TREND_ELL_M, 1., np.where(ok, 1., .1))
    return _drop_short(np.where(abs(level - trend) <= TREND_M, level, np.nan), np.zeros(len(level) - 1, bool))


def fill(level, base):
    """Put the shape of `base` into the gaps. The offset at each end comes from the nearest run, not from one noisy station."""
    ok = np.isfinite(level)
    index = np.arange(len(level))
    offset = np.full(len(level), np.nan)
    for a, b in _runs(ok):
        delta = level[a:b] - base[a:b]
        offset[a], offset[b-1] = np.median(delta[:MIN_RUN]), np.median(delta[-MIN_RUN:])
    known = np.isfinite(offset)
    return np.where(ok, level, base + np.interp(index, index[known], offset[known]))


def profile(level, base):
    """(profile, stations measured on the terrace). `base` unchanged where no terrace is usable at all."""
    level = plausible(level, base)
    used = np.isfinite(level)
    if not used.any():
        return base, used
    return fit(fill(level, base), used), used
