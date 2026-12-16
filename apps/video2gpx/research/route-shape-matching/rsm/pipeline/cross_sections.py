# SPDX-License-Identifier: AGPL-3.0-or-later
"""Second opinion for unresolved road grades on the five-metre grid."""
import numpy as np

from . import grade_evidence, height_fusion as fusion, lidar, road_axis


def _continuous(mask, fraction, gap):
    return mask.mean() >= fraction and all(b-a <= gap for a,b in road_axis._runs(~mask))


def _grade(y):
    return 2*(y[10:]-y[:-10])  # percent over 50 m


def error(y, observations):
    delta = abs(_grade(y)-_grade(observations))
    valid = np.isfinite(delta)
    return float(np.median(delta[valid])) if valid.sum() >= 4 else np.inf


def _ramp(z, anchors, observed, ends, flags, blocked, a, b):
    """Choose matching approach offsets and gentle 25 m joins before testing 50 m grades."""
    ok = abs(observed-anchors) <= .45
    offset = z-anchors
    ends = ends & ok & (abs(offset) <= 1.)
    best = None
    for left in np.flatnonzero(ends[:a+1]):
        for right in b + np.flatnonzero(ends[b:]):
            span = right-left
            if not 16 <= span <= 50 or flags[left:a].any() or flags[b+1:right+1].any():
                continue
            s = slice(left,right+1)
            drift = abs(offset[left]-offset[right])
            if (drift > .8 or blocked[s].any() or not np.isfinite(anchors[s]).all()
                    or not _continuous(ok[s], .85, 4)):
                continue
            y = anchors[s] + np.linspace(offset[left],offset[right],span+1)
            join = 4*(abs(y[5]-y[0] - (z[left]-z[left-5])) +
                      abs(y[-1]-y[-6] - (z[right+5]-z[right])))
            loss = join + 2*drift + .01*span + .5*(abs(offset[left])+abs(offset[right]))
            if best is None or loss < best[0]:
                best = loss, int(left), int(right)
    if best is None:
        return
    _, left, right = best
    s = slice(left,right+1)
    y = z[s].copy()
    if not fusion._patch(y, 0, len(y)-1, anchors[s]):
        return
    if np.max(abs(_grade(y)-_grade(z[s]))) < 2:
        return
    return left, right, y, ok[s]


def _alignment(route, axes, ends):
    """A displaced connected road must also be on the mapped surface, at ground level."""
    chain = road_axis.connected_path(route, axes[1], axes[2], ends)
    if chain is None:
        return
    offset = np.linalg.norm(chain[:,:2]-route, axis=1)
    chord = np.linspace(*ends, len(route))
    if np.median(offset) < 5 or offset.max() > 16 or abs(chain[:,2]-chord).max() > 1.5:
        return
    context = road_axis.context(chain[:,:2], axes[4])
    if (context["surface"].mean() < .9 or context["deck"].any() or context["tube"].any()
            or np.isfinite(context["rail"]).any()
            or np.any(context["surface"] & (abs(context["marks"]-chain[:,2]) > 3))):
        return
    return chain


def _confirmed(base, y, observed, ok, chord):
    # Check the final decimetre line both on inliers and on all available strips.
    matched = np.where(ok, observed, np.nan)
    residual = error(y, matched)
    return (residual <= (.5 if chord else .65)
            and error(base, matched)-residual >= (.25 if chord else .5)
            and error(base, observed)-error(y, observed) >= .25)


def _contradicts_video(result, pitch, left, right, y):
    if not pitch:
        return False
    # A change can affect the video check up to 50 m beyond either join.
    start = max(0, left-20)
    s = slice(start,right+21)
    context = result[s].copy()
    context[left-start:right-start+1] = y
    return np.any(pitch["sign"][s]*grade_evidence.change(context) < -5)


def proposals(rows, replay, result, z, evidence, protected, route, axes, checks):
    """Batch only unresolved neighbourhoods. Never extend across a neighbouring decision."""
    flags = evidence["conflict"]
    blocked = protected | checks["blocked"] | ((flags & fusion.LEVEL) != 0)
    ends = checks["direct"] & ~checks["ambiguous"] & ~checks["rejected"] & ~blocked
    anchors = evidence["lidar"]
    paths, jobs = [], []
    for j,row in enumerate(rows):
        fixed = j in replay
        if not fixed and (row["status"] != "open" or row["reason"] not in ("coverage","mismatch")):
            continue
        a,b = row["left"],row["right"]
        s = slice(a,b+1)
        if b-a > 60 or blocked[s].any():
            continue
        if (axes and row["coverage"]["path"] and checks["surface"][s].mean() <= .5
                and b-a >= 16 and ends[a] and ends[b]):
            chain = _alignment(route[s], axes, z[[a,b]])
            if chain is not None:
                jobs.append((j, a, b, chain))
                paths.append(chain[:,:2])
                continue
        if b-a > 50 or not ((flags[s] & fusion.LIDAR).any() or checks["rejected"][s].any()):
            continue
        lo = max(5, a-24, rows[j-1]["right"] if j else 0)
        hi = min(len(z)-6, b+24, rows[j+1]["left"] if j+1<len(rows) else len(z))
        if lo > a or hi < b:
            continue
        # Include the 25 m approaches in the local coordinate system.
        jobs.append((j, lo-5, hi+5, None))
        paths.append(route[lo-5:hi+6])
    if not jobs:
        return
    samples = lidar.cross_heights(checks["tiles"], paths, checks["crs"])
    for (j,start,stop,chain), observed in zip(jobs,samples):
        row = rows[j]
        a,b = row["left"],row["right"]
        if chain is not None:
            left,right = a,b
            y = np.linspace(z[a],z[b],b-a+1)
            ok = abs(observed-y) <= .65
            if abs(_grade(y)).max() > 2 or not _continuous(ok, .8, 5):
                continue
        else:
            local = slice(start,stop+1)
            eligible = ends[local].copy()
            # A preceding interval may already have expanded during this pass.
            lo = max(start+5, rows[j-1]["right"] if j else 0)
            hi = stop-5
            if j in replay:
                lo,hi = a,b
            eligible[:lo-start] = eligible[hi-start+1:] = False
            fit = _ramp(z[local], anchors[local], observed, eligible, flags[local],
                        blocked[local], a-start, b-start)
            if fit is None:
                continue
            l,r,y,ok = fit
            observed = observed[l:r+1]
            left,right = start+l,start+r
        y = y.round(1)
        if (not _confirmed(z[left:right+1], y, observed, ok, chain is not None)
                or _contradicts_video(result, evidence.get("pitch"), left, right, y)):
            continue
        yield j, left, right, y, observed, int(ok.sum()), chain
