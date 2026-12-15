# SPDX-License-Identifier: AGPL-3.0-or-later
"""Combine road geometry, independent terrain support and a gated video veto on a 5 m grid."""
import numpy as np
from pyproj import Transformer
from scipy.ndimage import gaussian_filter1d, maximum_filter1d

from . import dem, grade_evidence as video, lidar, road_axis as axis

LIDAR, VIDEO, LEVEL, AMBIGUOUS = 1, 2, 4, 8


def _patch(out, left, right, proposal):
    """Match both datums without imposing the terrain's shape on the new span."""
    segment = out[left:right+1]
    proposal = proposal + np.linspace(segment[0]-proposal[0], segment[-1]-proposal[-1], len(segment))
    trend = np.linspace(segment[0], segment[-1], len(segment))
    residual = np.pad(proposal-trend, 5, mode="reflect", reflect_type="odd")
    fitted = trend + gaussian_filter1d(residual, 1.5)[5:-5]
    if not np.isfinite(fitted).all() or abs(np.diff(fitted)).max() > .9:
        return False
    segment[1:-1] = fitted[1:-1]
    return True


def underpasses(profile, anchor, support, protected, warning, rail):
    """A high deck is only replaced when a separate level, two pitch estimates and the DTM all agree."""
    out = profile.copy()
    delta = profile-anchor
    trusted = (support > .68) & np.isfinite(anchor) & ~protected
    used = np.zeros(len(out), bool)
    flags = np.where(warning, VIDEO, 0)
    crossing = (abs(rail-profile) < 1.5) & (rail-anchor > 3)
    flags[crossing] |= LEVEL
    flags[trusted & (abs(delta) > 2.5)] |= LIDAR
    ends = np.flatnonzero(trusted & (abs(delta) < 1))
    near_warning = maximum_filter1d(warning, 7)
    for left, right in zip(ends, ends[1:]):
        if not 6 <= right-left <= 300:
            continue
        sl = slice(left, right+1)
        if protected[sl].any() or trusted[sl].mean() < .65 or np.count_nonzero(flags[sl] & LIDAR) < 4:
            continue
        flags[left+1:right] |= LIDAR
        if (right-left <= 50 and np.any(crossing[sl] & near_warning[sl]) and
                np.all(np.isfinite(anchor[sl])) and _patch(out, left, right, anchor[sl])):
            used[left+1:right] = True
    return out, used, flags


def _paths(route, profile, edges, kind, supported, blocked):
    """Propose a new alignment for sampling only. The video timing and exported XY stay untouched."""
    positions = route.copy()
    proposals = []
    for a,b in axis._runs(~supported):
        if not a or b == len(profile) or not 10 <= b-a <= 300 or blocked[a-1:b+1].any():
            continue
        sl = slice(a-1, b+1)
        path = axis.connected_path(route[sl], edges, kind, profile[[a-1,b]])
        if path is not None:
            proposals.append((a,b,path[:,2]))
            positions[a:b] = path[1:-1,:2]
    return positions, proposals


def _fill(out, anchor, support, eligible, method):
    """Use a well-supported ridge away from structures. Require overlap at both ends of a local replacement."""
    trusted = eligible & np.isfinite(anchor) & (support >= .6)
    for a,b in axis._runs(trusted):
        if b-a < 11:
            continue
        if a == 0 and b == len(out):
            out[:] = anchor
            method[:] = "lidar"
            continue
        if (abs(out[a]-anchor[a]) <= 2 and abs(out[b-1]-anchor[b-1]) <= 2
                and _patch(out, a, b-1, anchor[a:b])):
            method[a+1:b-1] = "lidar"


def combine(terrain, axes, tiles, route, crs, tunnel, bridge, pitch):
    n = len(terrain)
    direct, supported, ambiguous, structure = np.zeros((4,n), bool)
    raw = np.full(n, np.nan)
    method = np.full(n, "terrain", dtype="<U14")
    out = terrain.copy()
    extra = {}
    if axes:
        xy, edges, kind, _, extra = axes
        raw = axis.match(xy, edges, kind, tunnel, bridge, dict(ambiguous=ambiguous, structure=structure))
        out, direct, supported = axis.combine(out, raw, dem.SAMPLE_M)
        method[supported] = "axis"
        method[supported & ~direct] = "interpolated"
        if route is None:
            route = xy
    base = out.copy()
    original = raw.copy()
    evidence = dict(terrain=terrain, method=method)
    anchor = np.full(n, np.nan)
    support = np.zeros(n)
    rail = np.full(n, np.nan)
    protected = maximum_filter1d(tunnel | bridge | structure, 17)
    surface = np.zeros(n, bool)
    marks = np.full(n, np.nan)
    if tiles is not None and route is not None:
        context = axis.context(route, extra)
        surface, marks, rail = context["surface"], context["marks"], context["rail"]
        # A bridge footprint alone does not say whether we travel on it. Protect both
        # levels until a railway crossing provides independent evidence of an underpass.
        overhead = maximum_filter1d(np.isfinite(rail), 17)
        protected |= context["tube"] | (context["deck"] & ~overhead)
        # A nearby parallel candidate is tentative. Follow the connected road through
        # the disputed run only if the independent DTM supports its vertical profile.
        positions, paths = _paths(route, out, edges, kind, supported & ~ambiguous, protected) if axes else (route, [])
        samples = lidar.sample(tiles, positions, crs)
        samples[protected] = np.nan
        anchor, support = lidar.anchors(samples)
        rejected = False
        for a,b,height in paths:
            sl = slice(a,b)
            good = (support[sl] >= .45) & np.isfinite(anchor[sl])
            error = abs(height[1:-1]-anchor[sl])[good]
            # Replacing an already supported road also requires a clear improvement.
            existing = supported[sl] & good
            improvement = (not existing.any() or
                           np.median(abs(out[sl][existing]-anchor[sl][existing])) >
                           np.median(abs(height[1:-1][existing]-anchor[sl][existing])) + 1.)
            if (improvement and good.mean() >= .75 and np.median(error) < 1 and np.percentile(error,90) < 1.6
                    and _patch(out, a-1, b, height)):
                supported[sl] = True
                method[sl] = "path"
                raw[sl] = height[1:-1]
            else:
                ambiguous[sl] = True
                positions[sl] = route[sl]
                rejected = True
        if rejected:
            samples = lidar.sample(tiles, positions, crs)
            samples[protected] = np.nan
            anchor, support = lidar.anchors(samples)
        if np.isfinite(anchor).any():
            evidence.update(lidar=anchor, samples=samples, support=support)
            _fill(out, anchor, support, ~supported & ~protected & ~ambiguous, method)
    warning = np.zeros(n, bool)
    if pitch is not None:
        expected = video.change(base)
        evidence["pitch"] = dict(expected=expected, **pitch)
        warning = pitch["sign"]*expected < -5
    before = out
    out, under, flags = underpasses(out, anchor, support, protected, warning, rail)
    method[under] = "underpass"
    if under.any():
        evidence["before_underpass"] = before
    evidence["protected"] = protected
    supported[under] = False
    flags[ambiguous] |= AMBIGUOUS
    # Spot heights can be off the carriageway. Only treat a mismatch on a mapped road surface as a warning.
    flags[surface & (abs(marks-out) > 3)] |= LEVEL
    confidence = np.where(supported, 1, 0)
    corroborated = (support >= .55) & (abs(anchor-out) < 1)
    confidence[(method == "lidar") | under] = 1
    confidence[supported & ((direct & surface) | corroborated)] = 2
    confidence[(flags != 0) & ~under] = 0
    evidence.update(confidence=confidence, conflict=flags)
    if axes:
        evidence["axis"] = raw
    return dem.clamp_grade(out, dem.SAMPLE_M)[0], original, direct, supported, evidence
