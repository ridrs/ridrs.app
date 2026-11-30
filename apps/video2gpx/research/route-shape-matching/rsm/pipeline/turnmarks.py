# SPDX-License-Identifier: AGPL-3.0-or-later
"""Local turn timing on a fixed route. Curvature is signed, in radians per metre."""
from __future__ import annotations

import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.signal import find_peaks


def map_heading(sg, xy):
    dx, dy = np.diff(xy, axis=0).T
    ok = np.hypot(dx, dy) > 1e-6
    return ((sg[:-1] + sg[1:]) / 2)[ok], np.unwrap(np.arctan2(dy[ok], dx[ok]))


def map_rate(sg, xy, half):
    """Measure heading change in space, before sampling it at video times. Otherwise
    changing the speed or sample phase moves even the apparent apex of the same road."""
    out = np.full(len(sg), np.nan)
    ds = np.hypot(*np.diff(xy, axis=0).T)
    # Disconnected pieces have continuing arc coordinates, but no connecting road.
    for ix in np.split(np.arange(len(sg)), np.flatnonzero(ds > np.diff(sg) + 2) + 1):
        x = sg[ix]
        if len(x) < 3 or x[-1] - x[0] <= 2 * half:
            continue
        mid, phi = map_heading(x, xy[ix])
        if not len(mid):
            continue
        k = (np.interp(x + half, mid, phi) - np.interp(x - half, mid, phi)) / (2 * half)
        # Suppress metre-grid ripples from individual OSM vertices inside the 30 m window.
        k = gaussian_filter1d(k, max(0.1, half / 5 / np.median(np.diff(x))), mode="nearest")
        out[ix] = np.where((x - half >= x[0]) & (x + half <= x[-1]), k, np.nan)
    return out


def _peaks(curve):
    return np.sort(np.concatenate([find_peaks(sign * curve, height=.008, prominence=.008)[0] for sign in (-1, 1)]))


def snap(t, s, tv, video, sg, mapped, valid):
    """Match independently detected signed apices near the existing solution. Require reciprocal
    unambiguous matches; constrain the arc scaling between knots. Unmatched stretches outside
    a correction's support, the ends, and all gaps keep their original timing."""
    out = s.copy()
    marks = []
    vi, mi = _peaks(video), _peaks(mapped)
    usable = np.flatnonzero(valid)
    for run in np.split(usable, np.flatnonzero(np.diff(usable) != 1) + 1):
        if len(run) < 3:
            continue
        # Never interpolate through a backwards jump, or across a period with no motion.
        for ix in np.split(run, np.flatnonzero(np.diff(s[run]) <= 0) + 1):
            if len(ix) < 3:
                continue
            tt, ss = t[ix], s[ix]
            v = vi[(tv[vi] > tt[0]) & (tv[vi] < tt[-1])]
            m = mi[(sg[mi] > ss[0]) & (sg[mi] < ss[-1])]
            when = np.interp(sg[m], ss, tt)
            choices = {}
            reverse = {}
            for i in v:
                x = np.interp(tv[i], tt, ss)
                a, b = np.searchsorted(when, [tv[i] - 6, tv[i] + 6])
                for j, at in zip(m[a:b], when[a:b]):
                    ratio = video[i] / mapped[j]
                    if not .4 <= ratio <= 2.5 or abs(sg[j] - x) > 60:
                        continue
                    cost = abs(at - tv[i]) / 6 + abs(np.log(ratio))
                    choices.setdefault(i, []).append((cost, j))
                    reverse.setdefault(j, []).append((cost, i))
            def clear(options):
                options = sorted(options)
                return options[0][1] if len(options) == 1 or options[1][0] - options[0][0] > .35 else None
            knots = []
            for i, options in choices.items():
                j = clear(options)
                if j is not None and clear(reverse[j]) == i:
                    x = np.interp(tv[i], tt, ss)
                    knots.append((x, sg[j], min(abs(video[i]), abs(mapped[j])), tv[i]))
            # Only keep ordered matches whose correction preserves plausible local speed:
            # a smoothstep displacement then scales the original speed by 0.25 to 2.5.
            ends = [(ss[0], ss[0], np.inf, tt[0]), (ss[-1], ss[-1], np.inf, tt[-1])]
            nodes = [ends[0], *knots, ends[1]]
            while len(nodes) > 2:
                x, y = np.array(nodes).T[:2]
                slopes = np.diff(y) / np.diff(x)
                bad = np.flatnonzero((slopes < .5) | (slopes > 2))
                if not len(bad):
                    break
                i = bad[0]
                del nodes[i if nodes[i][2] < nodes[i + 1][2] else i + 1]
            if len(nodes) == 2:
                continue
            knots = [(nodes[0][0], 0.)]
            for left, right in zip(nodes, nodes[1:]):
                x, y = left[:2]; u, w = right[:2]
                # Return to the unmodified odometry between distant turns, with zero
                # correction derivative at each landmark and at the support boundaries.
                a = x + max(30., 3 * abs(y - x))
                b = u - max(30., 3 * abs(w - u))
                if a < b:
                    knots.extend([(a, 0.), (b, 0.)])
                knots.append((u, w - u))
            x, d = np.array(knots).T
            j = np.clip(np.searchsorted(x, ss) - 1, 0, len(x) - 2)
            f = (ss - x[j]) / (x[j+1] - x[j])
            out[ix] += d[j] + (d[j+1] - d[j]) * f**2 * (3 - 2*f)
            marks.extend(dict(t=float(at), arc_m=float(y), correction_m=float(y-x)) for x, y, _, at in nodes[1:-1])
    return out, marks
