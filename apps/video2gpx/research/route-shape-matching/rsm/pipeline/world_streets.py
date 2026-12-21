# SPDX-License-Identifier: AGPL-3.0-or-later
"""Nearby streets for the landscape preview. All coordinates in metres, east/up/south."""
from collections import defaultdict
import logging
import math
from zipfile import BadZipFile

import numpy as np
import shapely as sh
from scipy.linalg import solveh_banded
from scipy.ndimage import gaussian_filter1d, median_filter
from scipy.spatial import cKDTree

from rsm.network.graph import NetGraph
from .road_axis import _runs
from .routeterrain import M_PER_DEG, to_metres

CREDIT = 'Straßennetz © OpenStreetMap-Mitwirkende (ODbL), https://www.openstreetmap.org/copyright'
PITCH = 4.
MAX_GRADE = .35


def mapped_width(width, highway, lanes):
    """Metres of pavement, in order of available map evidence."""
    if 1.5 <= width <= 12:
        return width
    if 1 <= lanes <= 4:
        return 3.25 if lanes == 1 else min(12., 3.1 * lanes)
    return {'trunk': 7., 'primary': 6.5, 'secondary': 6., 'tertiary': 5.5,
            'living_street': 3.5}.get(highway, 4.5)


def fit_shelf(scans, offsets, width, tagged):
    """Find contiguous shelf limits around the selected strip. A quiet field
    gives no evidence for widening. Never cross a bank to reach the next shelf.
    """
    row = np.arange(len(scans))
    centre = scans.shape[1] // 2 + offsets.astype(int)
    index = np.arange(scans.shape[1])
    quiet = ((abs(np.diff(scans, axis=1)) <= .28)
             & (np.maximum(abs(scans[:, 1:] - scans[row, centre, None]),
                           abs(scans[:, :-1] - scans[row, centre, None])) <= .50))
    # Missing samples are unknown, not proof of a bank.
    bank = ~quiet & np.isfinite(np.diff(scans, axis=1))
    left = np.max(np.where(bank & (index[:-1] < centre[:, None]), index[:-1] + .5, -np.inf), axis=1)
    right = np.min(np.where(bank & (index[:-1] >= centre[:, None]), index[:-1] + .5, np.inf), axis=1)
    room_left, room_right = centre - left, right - centre
    nominal = width / 2
    # Move as little as possible to keep both edges on this bench. On a
    # narrow bench, split the available space evenly and limit inferred widths.
    half = np.full(len(scans), nominal)
    if not tagged:
        half = np.minimum(half, np.maximum(1.4, (room_left + room_right) / 2))
    adjust = np.maximum(0., half - room_left) - np.maximum(0., half - room_right)
    narrow = room_left + room_right < 2 * half
    adjust[narrow] *= .5
    adjust = median_filter(np.clip(adjust, -1., 1.), 3, mode='nearest')
    shift = gaussian_filter1d(np.clip(offsets + adjust, -4., 4.), 1.2, mode='nearest')
    if not tagged:
        # Smoothing can move the axis towards either bank. Evaluate the remaining
        # space from that final axis, including benches with only one visible side.
        delta = shift - offsets
        room = np.minimum(room_left + delta, room_right - delta)
        half = np.minimum(half, np.maximum(1.4, room))
    return shift, gaussian_filter1d(median_filter(half, 3, mode='nearest'), 1.2, mode='nearest')


def chains(graph, lines, ids):
    """Assemble degree-two continuations before sampling. Equal coordinates
    alone are insufficient, and opposite directions share one pavement.
    """
    seen = set()
    ends = defaultdict(list)
    attributes = {}
    for i in ids:
        key = (graph.edge_way[i], sh.normalize(lines[i]))
        if key in seen or lines[i].length == 0:
            continue
        seen.add(key)
        width = graph.edge_width[i] if graph.edge_width is not None else np.nan
        lanes = graph.edge_lanes[i] if graph.edge_lanes is not None else 0
        highway = graph.edge_highway[i]
        attributes[i] = (highway, mapped_width(width, highway, lanes), 1.5 <= width <= 12)
        ends[graph.edge_u[i]].append((i, 1))
        ends[graph.edge_v[i]].append((i, -1))

    # Directions point outwards from the common node. Avoid right angles
    # or hairpins at a split, where the normal would be ill-defined.
    links = {}
    for pair in ends.values():
        if len(pair) != 2:
            continue
        (i, a), (j, b) = pair
        if i == j or attributes[i] != attributes[j]:
            continue
        u = np.diff(np.asarray(lines[i].coords)[::a][:2], axis=0)[0]
        v = np.diff(np.asarray(lines[j].coords)[::b][:2], axis=0)[0]
        if u @ v < -.5 * np.linalg.norm(u) * np.linalg.norm(v):
            links[i, -a] = (j, b)
            links[j, -b] = (i, a)

    # Start from open ends first, then consume any closed components once.
    used = set()
    starts = [(i, d) for i in attributes for d in (1, -1) if (i, -d) not in links]
    for i, d in starts + [(i, 1) for i in attributes]:
        if i in used:
            continue
        _, width, tagged = attributes[i]
        parts = []
        while i not in used:
            used.add(i)
            coords = np.asarray(lines[i].coords)[::d]
            parts.append(coords[1:] if parts else coords)
            if (i, d) not in links:
                break
            i, d = links[i, d]
        yield sh.LineString(np.concatenate(parts)), width, tagged


def candidates(graph, lat, lon, route, radius):
    """Resample the local OSM graph, including long edges crossing the corridor."""
    ll = graph.to_wgs84(graph.edge_geom)
    x, north = to_metres(ll[:, 1], ll[:, 0], lat, lon)
    points = np.column_stack((x, -north))
    lines = sh.linestrings(points, indices=np.repeat(np.arange(graph.n_edges), np.diff(graph.edge_off)))
    near = sh.STRtree(lines).query(sh.points(route), predicate='dwithin', distance=radius)[1]
    ids = np.unique(near)
    surface = ~(graph.edge_bridge[ids] | graph.edge_tunnel[ids])
    for line, width, tagged in chains(graph, lines, ids[surface]):
        if line.length < 6:
            continue
        s = np.linspace(0, line.length, math.ceil(line.length / PITCH) + 1)
        yield sh.get_coordinates(sh.line_interpolate_point(line, s)), width, tagged


def parallel_limits(xy, normal, lengths):
    """Split the search window halfway between parallel OSM axes.

    Intersect each scan with nearby chords, including a returning arm of
    the same way. Leave transverse crossings and adjacent chords alone.
    """
    group = np.repeat(np.arange(len(lengths)), lengths)
    ends = np.flatnonzero(np.diff(group) == 0)
    mid = (xy[ends] + xy[ends + 1]) / 2
    hits = cKDTree(xy).sparse_distance_matrix(cKDTree(mid), 8 + PITCH / 2, output_type='coo_matrix')
    i, j = hits.row, ends[hits.col]
    delta = xy[i] - xy[j]
    chord = xy[j + 1] - xy[j]
    tangent = normal[i, ::-1] * [1, -1]
    along = np.sum(chord * tangent, axis=1)
    parallel = abs(along) > .85 * np.linalg.norm(chord, axis=1)
    u = np.sum(delta * tangent, axis=1) / np.where(parallel, along, 1.)
    separate = (group[i] != group[j]) | (abs(i - j - .5) > 2)
    hit = parallel & separate & (u >= 0) & (u <= 1)
    across = np.sum((u[:, None] * chord - delta) * normal[i], axis=1)
    limits = np.full((len(xy), 2), np.inf)
    np.minimum.at(limits, (i[hit], (across[hit] > 0).astype(int)), abs(across[hit]) / 2)
    return limits


def terrace_path(scans, distance, limits=None):
    """Trace one shelf through successive LiDAR cross sections of one OSM edge.

    A road on the next terrace can be flatter than the road being traced.
    Minimise the total cost, including changes in lateral offset and height.
    There is no transition across a void or sustained unsupported slope.
    """
    strips = np.lib.stride_tricks.sliding_window_view(scans, 3, axis=1)
    offsets = np.arange(strips.shape[1]) - strips.shape[1] // 2
    spread = np.ptp(strips, axis=2)
    height = np.median(strips, axis=2)
    # All three samples must belong to this road. At a shared node
    # always allow the original centre of the way.
    own = np.ones_like(spread, dtype=bool)
    if limits is not None:
        room = np.maximum(0., limits - 1.)
        own = (offsets >= -room[:, :1]) & (offsets <= room[:, 1:])
    reliable = (spread <= .55) & own
    cost = np.where(reliable, spread + .06 * abs(offsets), np.inf)
    shift = np.full(len(scans), np.nan)
    level = np.full(len(scans), np.nan)
    lateral = .08 * (offsets[:, None] - offsets)**2
    for a, b in _runs(reliable.any(axis=1)):
        prior = cost[a]
        previous = np.empty((b - a, len(offsets)), dtype=int)
        for i in range(a + 1, b):
            rise = abs(height[i, :, None] - height[i - 1])
            run = max(.5, distance[i] - distance[i - 1])
            # A real discontinuity can restart the path at finite cost. The
            # geometry splits at that point before any heights are filtered.
            penalty = lateral + .08 * rise + 2 * np.maximum(0, rise - .18 * run)
            score = prior + np.fmin(penalty, 2.)
            previous[i - a] = np.argmin(score, axis=1)
            prior = cost[i] + score.min(axis=1)
        k = prior.argmin()
        for i in range(b - 1, a - 1, -1):
            shift[i], level[i] = offsets[k], height[i, k]
            if i > a:
                k = previous[i - a, k]
    # Narrow streets can be smaller than two laser pixels. Between reliable
    # runs, allow a rougher cross section only if it still measures the expected
    # height close to the same lateral position. Never interpolate a data void.
    strong = np.isfinite(level)
    for a, b in _runs(~strong):
        if a < 2 or b + 1 >= len(scans):
            continue
        if not (strong[max(0, a - 3):a - 1].any() and strong[b + 1:b + 3].any()):
            continue
        length = distance[b] - distance[a - 1]
        if length > 24 or length <= 0 or abs(level[b] - level[a - 1]) > .20 * length:
            continue
        u = (distance[a:b] - distance[a - 1]) / length
        predicted = level[a - 1] + u * (level[b] - level[a - 1])
        centre = shift[a - 1] + u * (shift[b] - shift[a - 1])
        dz = abs(height[a:b] - predicted[:, None])
        dx = abs(offsets - centre[:, None])
        # Half a sample of lateral uncertainty on a two-metre cross slope.
        tolerance = .60 + .25 * spread[a:b]
        ok = (spread[a:b] <= 1.65) & (dz <= tolerance) & (dx <= 2.)
        ok &= own[a:b]
        if not ok.any(axis=1).all():
            continue
        pick = np.where(ok, dz + .2 * dx, np.inf).argmin(axis=1)
        shift[a:b] = offsets[pick]
        level[a:b] = height[np.arange(a, b), pick]
    return shift, level


def fit_axis(part, right, offset):
    """Limit inward displacement at a bend before two normals cross.

    Reserve at least 60% of each mapped chord for forward travel. Count
    inward contributions independently, so tapering on a neighbouring
    chord cannot invalidate the bound.
    """
    displacement = right * offset[:, None]
    chords = np.diff(part, axis=0)
    loss = np.maximum(0., np.sum(chords * displacement[:-1], axis=1))
    loss += np.maximum(0., -np.sum(chords * displacement[1:], axis=1))
    ratios = np.minimum(1., .4 * np.sum(chords**2, axis=1) / np.maximum(loss, 1.e-6))
    if np.all(ratios == 1):
        return part + displacement
    scale = np.minimum(np.r_[1., ratios], np.r_[ratios, 1.])
    # Taper the constraint across adjoining stations in both directions.
    step = .25 * np.arange(len(scale))
    scale = np.minimum(np.minimum.accumulate(scale - step) + step,
                       np.minimum.accumulate((scale + step)[::-1])[::-1] - step)
    return part + displacement * scale[:, None]


def smooth_height(level, travel):
    """Least squares fit to laser heights with a penalty on changes of grade.
    One row of D computes the grade change scaled to nominal station pitch.
    Solve (I + D.T D) y = level in linear space. A ramp has zero penalty
    even across very short chords in bends.
    """
    inverse = PITCH / np.maximum(travel, .5)
    a, c = inverse[:-1], inverse[1:]
    b = -a - c
    bands = np.zeros((3, len(level)))
    bands[0] = 1.
    bands[0, :-2] += a * a
    bands[0, 1:-1] += b * b
    bands[0, 2:] += c * c
    bands[1, :-2] += a * b
    bands[1, 1:-1] += b * c
    bands[2, :-2] = a * c
    fit = solveh_banded(bands, level, lower=True)
    return np.clip(fit, level - .45, level + .45)


def ride_envelope(route, road):
    """Protect both shoulders and allow for widening on tight bends.

    The nearest GPX station may be half a sampling interval away along
    the road. Account for that component of the measured distance too.
    """
    tree = cKDTree(route)
    gaps = np.linalg.norm(np.diff(route, axis=0), axis=1)
    gaps[gaps > 25] = 0.  # The renderer leaves cuts open.
    along = np.maximum(np.r_[0., gaps], np.r_[gaps, 0.]) / 2
    measured = road[:, 5] if road.shape[1] > 5 else 0.
    extra = np.minimum(1.2, 20 * abs(road[:, 3])) * (1 - measured)
    tangent = np.gradient(route, axis=0)

    def clear(points, half, radius=None):
        distance, i = tree.query(points)
        if radius is not None:
            # Exclude the ride itself before tracing. Test the final width
            # and position of both shoulders after fitting the laser strip.
            return (distance <= radius) & (distance > road[i, 2] + abs(road[i, 1]) + 1 + half)
        x, z = (points - route[i]).T
        side = np.sign(tangent[i, 0] * z - tangent[i, 1] * x)
        inside = side * road[i, 3] > 0
        reach = road[i, 2] - side * road[i, 1] + np.where(inside, extra[i], 0) + 2 * .55
        return distance > np.hypot(reach + half, along[i])

    return clear


def profiles(data, out, directory, lat, lon, scan, radius=240):
    """Find a locally level strip near the mapped axis using only native laser samples."""
    path = out / 'map/graph_real.npz'
    if not path.is_file():
        return []
    try:
        graph = NetGraph.load(path)
    except (OSError, EOFError, TypeError, KeyError, ValueError, BadZipFile) as error:
        logging.warning("Street graph unavailable: %s", error)
        return []
    if not graph.n_edges:
        return []
    route = np.asarray(data['route'])[:, 1:]
    clear = ride_envelope(route, np.asarray(data['road']))
    parts = []
    for xy, width, tagged in candidates(graph, lat, lon, route, radius):
        for a, b in _runs(clear(xy, width / 2, radius)):
            if b - a >= 3:
                parts.append((xy[a:b], width, tagged))
    if not parts:
        return []
    xy = np.concatenate([p for p, _, _ in parts])
    tangent = np.concatenate([np.gradient(p, axis=0) for p, _, _ in parts])
    normal = tangent[:, ::-1] * [-1, 1] / np.maximum(np.linalg.norm(tangent, axis=1, keepdims=True), .001)
    limits = parallel_limits(xy, normal, [len(p) for p, _, _ in parts])
    heights = scan(directory, lat - xy[:, 1] / M_PER_DEG,
                   lon + xy[:, 0] / (M_PER_DEG * math.cos(math.radians(lat))), normal)
    streets = []
    start = 0
    for part, width, tagged in parts:
        stop = start + len(part)
        streets.extend(fit_runs(part, width, tagged, heights[start:stop], normal[start:stop], clear, limits[start:stop]))
        start = stop
    return streets


def fit_runs(part, width, tagged, cross, right, outside_ride, limits):
    """Split at unsupported steps before fitting either axis or grade."""
    distance = np.r_[0., np.linalg.norm(np.diff(part, axis=0), axis=1).cumsum()]
    shift, level = terrace_path(cross, distance, limits)
    valid = abs(np.diff(level)) <= MAX_GRADE * np.diff(distance)
    for a, b in _runs(valid):
        if b - a < 2:
            continue
        section = slice(a, b + 1)
        offset, half = fit_shelf(cross[section], shift[section], width, tagged)
        axis = fit_axis(part[section], right[section], offset)
        clear = outside_ride(axis, half)
        travel = np.linalg.norm(np.diff(axis, axis=0), axis=1)
        y = smooth_height(level[section], travel)
        links = clear[:-1] & clear[1:] & (travel > .5) & (abs(np.diff(y)) <= MAX_GRADE * travel)
        for first, last in _runs(links):
            if last - first < 2:
                continue
            run = slice(first, last + 1)
            x, z = axis[run].T
            yield np.column_stack((x, y[run], z, half[run])).round(3).tolist()


def street_lift(x, y, z, correction):
    """Bound the *change* of the tile correction, keeping the LiDAR grade.

    At the bisector of two hairpin arms the nearest ride station can jump
    a long distance. Intersect the permissible correction slopes from both
    ends. The midpoint of the two envelopes treats uphill and downhill alike.
    """
    ds = np.hypot(np.diff(x), np.diff(z))
    # Preserve a sustained change in the tile datum. A lone jump must not
    # increase its own allowance, even at an end of the run.
    trend = median_filter(abs(np.diff(correction)) / ds, 7, mode='reflect')
    budget = np.minimum(np.clip(trend, .08, .18) * ds,
                        np.maximum(0., MAX_GRADE * ds - abs(np.diff(y))))
    if np.all(abs(np.diff(correction)) <= budget):
        return correction
    allowance = np.r_[0., budget.cumsum()]

    def lower(h):
        before = np.minimum.accumulate(h - allowance) + allowance
        after = np.minimum.accumulate((h + allowance)[::-1])[::-1] - allowance
        return np.minimum(before, after)

    return (lower(correction) - lower(-correction)) / 2


def bank_offsets(streets, laser):
    """Native relief at the outer blend rails of a coarse preview. Store
    relative to each street so its datum correction carries the banks too.
    """
    points = np.concatenate(streets)
    x, y, z, half = points.T
    tangent = np.concatenate([np.gradient(np.asarray(run)[:, [0, 2]], axis=0) for run in streets])
    # Match the shoulder and terraceBlend distances in worldRoad.ts.
    scale = (half + .55 + 1.8) / np.maximum(.001, np.linalg.norm(tangent, axis=1))
    across = scale[:, None] * [-1., 1.]
    heights = laser(x[:, None] - tangent[:, 1, None] * across,
                    z[:, None] + tangent[:, 0, None] * across)
    delta = heights - y[:, None]
    values = np.where(np.isfinite(delta), delta.round(2), None)
    return [part.tolist() for part in np.split(values, np.cumsum(list(map(len, streets)))[:-1])]
