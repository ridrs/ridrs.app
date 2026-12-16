# SPDX-License-Identifier: AGPL-3.0-or-later
"""Review disputed stretches on the 5 m grid. No reference GPX is read here."""
from hashlib import sha256
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter1d

from . import cross_sections, road_axis
from .common import jload


def file(out):
    out = Path(out)
    return (out.parent if out.name == "out" else out) / "elevation_decisions.json"


def read(out):
    path = file(out)
    return jload(path) if path.is_file() else {}


def _key(xy, left, right):
    # Local, ordered driving-line coordinates. Edits elsewhere do not invalidate this section.
    coords = np.rint(xy[left:right+1] * 1e7).astype("<i8")
    return sha256(coords.tobytes()).hexdigest()


def _location(xy, record):
    """Find an unchanged run after an upstream reroute. Never guess between repeated passes."""
    l, r = record["left"], record["right"]
    shape = record["shape"]
    if 0 <= l < r < len(xy) and _key(xy,l,r) == shape:
        return l
    hits = np.flatnonzero(np.all(np.rint(xy*1e7) == record["first"],axis=1))
    matches = [int(i) for i in hits if i+r-l < len(xy) and _key(xy,i,i+r-l) == shape]
    return matches[0] if len(matches)==1 else None


def _valid(z):
    return len(z) >= 2 and np.isfinite(z).all() and abs(np.diff(z)).max() <= .900001


def decide(profile, records, edit):
    """Select a server-computed candidate, or validate a manually drawn line before persisting it."""
    if not profile or not profile.get("revision") or profile["revision"] != edit.get("revision"):
        raise ValueError("Das Profil hat sich geändert. Bitte neu laden.")
    kind = edit["kind"]
    updated = records.copy()
    # Automatic choices are derived from measurements and never stored as author edits.
    key = edit.get("key")
    row = next((s for s in profile["sections"] if s["key"] == key), None)
    if row is None:
        raise ValueError("Prüfstelle nicht gefunden.")
    if kind == "reset":
        updated.pop(key, None)
    else:
        updated[key] = _record(row, kind, edit)
    return updated


def _record(row, kind, edit):
    item = {k: row[k] for k in ("start", "end", "left", "right", "shape", "first")}
    if row["initial"]["selected"] == "cross":
        # Re-evaluate the automatic default within these exact bounds on reset.
        item["cross"] = True
    if kind == "manual":
        z = np.asarray(edit["z"], float)
        original = np.asarray(row["lines"][0]["z"])
        if (z.shape != original.shape or not _valid(z) or
                not np.array_equal(z[[0,-1]], original[[0,-1]]) or not np.allclose(z, z.round(1), atol=1e-7, rtol=0)):
            raise ValueError("Anschlusshöhen prüfen. Höchstens 18 % Steigung pro 5 m erlaubt.")
        draft = edit["draft"]
        if draft["mode"] not in ("linear", "smooth") or not isinstance(draft["points"], list):
            raise ValueError("Ungültige Interpolation.")
        for p in draft["points"]:
            if (not isinstance(p["i"], int) or not 0 < p["i"] < len(z)-1 or
                    p["kind"] not in ("trusted", "excluded", "anchor") or not np.isfinite(p["z"]) or
                    (p["kind"] != "excluded" and p["z"] != z[p["i"]])):
                raise ValueError("Ungültiger Ankerpunkt.")
        item.update(z=z.tolist(), draft=draft)
    else:
        line = next((c for c in row["lines"] if c["kind"] == kind), None)
        if not line:
            raise ValueError("Unbekannte Variante.")
        item["z"] = line["z"]
    return dict(item, kind=kind)


def apply(section, record):
    """Update status and return the chosen line. Shared by save and reconstruction."""
    section.pop("draft", None)
    if record is None:
        section.update(section["initial"])
        return next(c["z"] for c in section["lines"] if c["kind"] == section["selected"])
    status = "kept" if record["kind"]=="original" else "manual"
    section.update(selected=record["kind"], status=status)
    if "draft" in record:
        section["draft"] = record["draft"]
    return record["z"]


def _fit(y, ends):
    return y + np.linspace(ends[0]-y[0], ends[-1]-y[-1], len(y))


def _relative_line(base, heights, mask, weights):
    """Fit LiDAR increments, not its datum. The 5 m grid has two fixed road endpoints."""
    n = len(base)
    if (n < 7 or n > 301 or mask.mean() < .75 or
            not (mask[:3].sum() >= 2 and mask[-3:].sum() >= 2) or min(weights[0],weights[-1]) < .5):
        return None, "coverage"
    # Weak returns within a continuous ramp can be bridged. A void or a step between
    # levels must never be treated as a measured gradient.
    if not np.isfinite(heights).all() or np.max(abs(np.diff(heights))) > .9:
        return None, "mismatch"
    # Do not let a single marginal endpoint veto an otherwise supported approach.
    # Bridge a short internal hole only if the two ramps agree with its chord.
    observed = heights.copy()
    for a,b in road_axis._runs(~mask):
        if b-a > 20 or np.count_nonzero(weights[a:b] < .2) > 4:
            return None, "coverage"
        if b-a > 4:
            if a < 6 or b+5 >= n:
                return None, "coverage"
            chord = (heights[b]-heights[a-1])/(b-a+1)
            approach = (heights[a-1]-heights[a-6])/5
            exit_grade = (heights[b+5]-heights[b])/5
            if max(abs(approach-chord),abs(exit_grade-chord)) > .075:
                return None, "mismatch"
            observed[a:b] = np.linspace(heights[a-1],heights[b],b-a+2)[1:-1]
    delta = observed-observed[0]
    span = (n-1)*5
    drift = (base[-1]-base[0])-delta[-1]
    if abs(drift) > min(2., max(.45, .009*span)):
        return None, "mismatch"
    # The boundary correction is a linear trend. Solve for deviations around
    # that trend using short, medium and long increments and weak curvature damping.
    ref = base[0]+delta+np.linspace(0.,drift,n)
    eye = np.eye(n)
    rows, targets = [], []
    for k in (1, 5, 10):
        if k >= n:
            continue
        w = np.sqrt(np.minimum(weights[:-k],weights[k:])) / np.sqrt(k)
        w *= np.where(mask[:-k] & mask[k:],1.,.15)
        rows.append((eye[k:]-eye[:-k])*w[:,None])
        targets.append((delta[k:]-delta[:-k])*w)
    rows.extend([np.diff(eye,2,axis=0)*1.5,eye*.12])
    targets.extend([np.zeros(n-2),ref*.12])
    matrix = np.vstack(rows)
    interior = matrix[:,1:-1]
    rhs = np.concatenate(targets)-matrix[:,0]*base[0]-matrix[:,-1]*base[-1]
    y = np.r_[base[0],np.linalg.solve(interior.T@interior,interior.T@rhs),base[-1]]
    if not _valid(y) or not _valid(y.round(1)):
        return None, "mismatch"
    return y, "relative"


def _grade_loss(y, heights, mask):
    """Mean bounded grade disagreement in 25 and 50 m windows with measured endpoints."""
    losses = []
    for k in (5,10):
        valid = mask[k:] & mask[:-k]
        if valid.any():
            residual = y-heights
            error = abs(residual[k:]-residual[:-k])[valid]*20/k
            losses.append(np.minimum(1.,error/5).mean())
    return float(np.mean(losses)) if losses else None


def _candidates(z, evidence, left, right, path, protected=False):
    """Score only observed evidence. Pitch constrains relative curvature, never the absolute level."""
    sl = slice(left, right+1)
    original = z[sl].copy()
    if "before_underpass" in evidence:
        under = evidence["method"][sl] == "underpass"
        original[under] = evidence["before_underpass"][sl][under]
    base = z[sl]
    original[[0,-1]] = base[[0,-1]]
    n = len(base)
    x = np.arange(n)
    t = x/(n-1)
    a, b = max(0, left-6), min(len(z)-1, right+6)
    incoming = (z[left]-z[a])/max(1,left-a)
    outgoing = (z[b]-z[right])/max(1,b-right)
    linear = np.linspace(*base[[0,-1]], n)
    # Ease the incoming/outgoing slopes into the chord. Limit their reach on long spans.
    step = (base[-1]-base[0])/(n-1)
    curve = linear + min(n-1,40)*t*(1-t)*((1-t)*(incoming-step)-t*(outgoing-step))
    lines = {"original": original, "curve": curve}
    if np.any(evidence["method"][sl] == "underpass"):
        lines["underpass"] = base
    if path is not None:
        lines["path"] = _fit(gaussian_filter1d(path, 1), base)
    anchors = evidence.get("lidar")
    mask = np.zeros(n, bool)
    reason = "structure" if protected else "coverage"
    if anchors is not None:
        heights = anchors[sl]
        mask = np.isfinite(heights) & (evidence["support"][sl] >= .6)
        if not protected:
            relative, reason = _relative_line(base, heights, mask, evidence["support"][sl])
            if relative is not None:
                lines["relative"] = relative
        anchors_idx = np.flatnonzero(mask)
        if len(anchors_idx) >= 3 and mask.mean() >= .4:
            y = np.interp(x, anchors_idx, heights[anchors_idx])
            lines["lidar"] = _fit(gaussian_filter1d(y, 1), base)
    pitch = evidence.get("pitch")
    good = np.zeros(n, bool)
    if pitch:
        road, far = pitch["road"][sl], pitch["far"][sl]
        good = np.isfinite(road+far) & (abs(road-far) <= 3) & ((road*far>=0) | (abs(road-far)<1))
        if good.any():
            delta = np.where(good, np.clip((road+far)/2, -10, 10), 0.)
            # Fit the measured 50 m grade differences directly. Sparse samples constrain
            # local curvature only. Elsewhere regularise towards the connection curve.
            valid = good & (x+left>=10) & (x+left+10<len(z))
            if valid.sum() >= 3 and n <= 301 and n > 2:
                indices = x[valid]
                A = np.zeros((len(indices), n))
                target = delta[indices].copy()
                for shift, scale in ((-10,2.),(0,-4.),(10,2.)):
                    cols = indices + shift
                    inside = (cols >= 0) & (cols < n)
                    A[np.flatnonzero(inside),cols[inside]] += scale
                    target[~inside] -= scale*z[left+cols[~inside]]
                eye = np.eye(n)
                # Penalise abrupt grade changes and unconstrained vertical drift.
                matrix = np.vstack((A, 10*np.diff(eye, 2, axis=0), eye))
                residual = np.r_[target-A@curve, np.zeros(2*n-2)]
                M = matrix[:,1:-1]
                adjustment = np.linalg.solve(M.T@M, M.T@residual)
                lines["video"] = curve + np.r_[0,adjustment,0]
    weights = {"curve": 1, "path": 3, "lidar": 4, "video": 1}
    available = [k for k in weights if k in lines]
    if len(available)>1:
        lines["blend"] = np.average([lines[k] for k in available], weights=[weights[k] for k in available], axis=0)

    def evaluate(y):
        # Context either side matters even for warnings shorter than a 50 m window.
        context = z[max(0,left-10):right+11].copy()
        i = min(left,10)
        context[i:i+n] = y
        g = np.diff(y)
        join = abs(g[0]-incoming)+abs(g[-1]-outgoing)
        penalties = [(1., min(1.,join/.6)), (1., min(1.,abs(np.diff(g)).sum()/(.6+n*.03)))]
        if mask.any():
            # Estimate the offset at the approaches, not from the disputed interior.
            offset = np.median((base-heights)[anchors_idx[[0,-1]]])
            level_error = abs(y[mask]-heights[mask]-offset)
            penalties.append((mask.mean(), np.minimum(1,level_error/2).mean()))
            grade = _grade_loss(y,heights,mask)
            if grade is not None:
                penalties.append((7*mask.mean(),grade))
        if path is not None:
            penalties.append((2., np.minimum(1, abs(y-path)/2).mean()))
        valid = good & (x+i>=10) & (x+i+10<len(context))
        mismatch = np.nan
        if valid.any():
            j = x[valid]+i
            change = 2*(context[j+10]-2*context[j]+context[j-10])
            mismatch = np.mean(abs(change-delta[valid]))
            penalties.append((2*valid.mean(), min(1.,mismatch/6)))
        score = 100*(1-sum(w*v for w,v in penalties)/sum(w for w,_ in penalties))
        return round(float(score)), mismatch

    choices, errors = [], {}
    for kind, values in lines.items():
        values = values.round(1)
        # Keep half-decimetre ties identical across weighted blends and the exported profile.
        values[[0,-1]] = base[[0,-1]].round(1)
        if kind != "original" and not _valid(values):
            continue
        score, errors[kind] = evaluate(values)
        choices.append(dict(kind=kind, z=values.tolist(), score=score))
    ranked = sorted(choices, key=lambda c: -c["score"])
    best = ranked[0]
    # Near-identical solutions count as one shape, not independent confirmations.
    runner = next((c for c in ranked if np.max(np.abs(np.subtract(c["z"],best["z"]))) > .5), None)
    clear = runner and best["score"] >= 75 and best["score"] - runner["score"] >= 12
    agreement = (good.mean() >= .6 and errors[best["kind"]] < 2 and
                 errors["original"] - errors[best["kind"]] >= 2)
    corroborated = (mask.mean() >= .75 and np.mean(abs(np.array(best["z"])[mask]-heights[mask])) < .7
                    and (agreement or (path is not None and np.max(abs(best["z"]-path)) < .8)))
    # Only recommend a material change in shape. Scores on short or nearly flat
    # pieces can differ by a few points due to decimetre rounding alone.
    if "relative" in lines:
        proposal = next(c for c in choices if c["kind"]=="relative")
        before = _grade_loss(original,heights,mask)
        after = _grade_loss(lines["relative"],heights,mask)
        if max(abs(lines["relative"]-original)) < .5:
            reason = "stable"
        elif (errors["relative"] > errors["original"]+1.5 and good.sum() >= 3):
            reason = "pitch"
        elif (before is None or after is None or before-after < .15 or
              proposal["score"] < 60 or proposal["score"]-choices[0]["score"] < 6):
            reason = "uncertain"
    coverage = dict(video=int(good.sum()), lidar=int(mask.sum()), path=path is not None)
    return choices, best, bool(clear and corroborated), coverage, reason


# One route-independent boundary for the confidence in the proposed action.
# This is an agreement index, not a probability of survey accuracy.
REVIEW_THRESHOLD = 75


def _assessment(original, alternative, *, lidar_fraction=None, corroborated=False):
    """Confidence in applying an eligible correction or leaving the profile alone."""
    delta = np.subtract(alternative["z"], original["z"])
    # Both ends are fixed. Include the unchanged approaches in 50 m slopes.
    padded = np.pad(delta, 10)
    slopes = 2 * (padded[10:] - padded[:-10])
    height = round(float(np.max(abs(delta))), 1)
    grade = round(float(np.max(abs(slopes))), 1)
    margin = alternative["score"] - original["score"]
    if lidar_fraction is not None:
        # A change needs good local fit, separation from the old line and measured support.
        separation = np.clip(margin / 20, 0, 1)
        index = .60 * alternative["score"] + 20 * separation + 20 * lidar_fraction
        if not corroborated:
            # Protect abrupt crests or dips erased by a single source. The change in
            # consecutive grades is in percentage points on either side of each station.
            bend = float(np.max(abs(slopes[10:] - slopes[:-10])))
            index = min(index, 100 - 5 * max(0, bend - 10))
    else:
        # A weakly supported alternative cannot authorise an edit. It can still call
        # the original into question, especially when it implies a different ride.
        impact = min(1., max(height / 2, grade / 4))
        challenge = np.clip((margin + 10) / 30, 0, 1)
        index = 100 - impact * (50 + 30 * challenge + .20 * (100 - original["score"]))
    return dict(decisionConfidence=int(round(np.clip(index, 0, 100))),
                heightDelta=height, gradeDelta=grade, alternative=alternative["kind"])


def _second_pass(rows, replay, result, z, evidence, xy, protected, route, axes, checks):
    base = z.round(1)
    proposals = cross_sections.proposals(rows, replay, result, base, evidence, protected, route, axes, checks)
    for j,l,r,y,observed,hits,chain in proposals:
        if not _valid(y):
            continue
        row = rows[j]
        path = chain[:,2] if chain is not None else None
        if path is None and axes:
            connected = road_axis.connected_path(route[l:r+1],axes[1],axes[2],base[[l,r]])
            if connected is not None:
                path = connected[:,2]
        lines,_,_,coverage,_ = _candidates(base,evidence,l,r,path)
        coverage["lidar"] = hits
        candidate = dict(kind="cross", z=y.tolist())
        lines.append(candidate)
        # Compare every option on the same, widened window and the same observations.
        for line in lines:
            loss = cross_sections.error(np.asarray(line["z"]), observed)
            line["score"] = round(100*max(0., 1-loss/5))
        assessment = _assessment(lines[0], candidate, lidar_fraction=hits/len(y))
        if assessment["decisionConfidence"] < REVIEW_THRESHOLD:
            continue
        initial = dict(status="auto",selected="cross")
        row.update(coverage=coverage, lines=lines, recommendation="cross", reason="cross",
                   initial=initial, **assessment)
        if j not in replay:
            shape = _key(xy,l,r)
            row.update(left=l, right=r, shape=shape, key=f"{l}:{shape}",
                       first=np.rint(xy[l]*1e7).astype(int).tolist(), **initial)
            result[l:r+1] = y


def resolve(z, evidence, xy, protected, *, records=None, axes=None, route=None, cross=None):
    records = records or {}
    result = z.copy()
    rows = []
    flags = evidence["conflict"].copy()
    used = np.zeros(len(z), bool)
    intervals = []
    for key, record in records.items():
        l = _location(xy, record)
        if l is None:
            continue
        shift = l-record["left"]
        r = record["right"]+shift
        if used[l+1:r].any():
            continue
        intervals.append((record["start"]+shift, record["end"]+shift, l, r, dict(record,key=key)))
        used[l:r+1] = True
        flags[l:r+1] = 0
    runs = road_axis._runs(flags != 0).tolist()
    for j,(start,stop) in enumerate(runs):
        end = stop-1
        lo = max(0,start-16,(runs[j-1][1]+start-1)//2 if j else 0)
        hi = min(len(z)-1,end+16,(end+runs[j+1][0])//2 if j+1<len(runs) else len(z)-1)
        def boundary(i, limit, direction):
            candidates = list(range(i+direction,limit+direction,direction))
            if not candidates:
                return i
            for k in candidates:
                if used[k]:
                    return k
                if abs(i-k)>=5 and evidence["confidence"][k]>=1:
                    return k
            return candidates[min(4,len(candidates)-1)]
        l,r = boundary(start,lo,-1),boundary(end,hi,1)
        if l < r:
            intervals.append((start,end,l,r,None))
    replay = set()
    skipped = len(records)
    for start,end,l,r,record in sorted(intervals):
        sl = slice(l,r+1)
        path = None
        if axes is not None and route is not None and 3 <= r-l <= 300:
            chain = road_axis.connected_path(route[sl],axes[1],axes[2],z[[l,r]])
            if chain is not None:
                path = chain[:,2]
        blocked = protected[sl].any() or (evidence["conflict"][sl] & 4).any()
        choices,best,clear,coverage,reason = _candidates(z,evidence,l,r,path,blocked)
        original = choices[0]
        recommendation = "relative" if reason=="relative" else "original"
        selected = "original"
        assessment = {}
        if any(c["kind"]=="underpass" for c in choices):
            # Already confirmed in height_fusion against the crossing and video.
            status,selected = "auto","underpass"
        elif reason == "relative":
            independent = (clear and best["kind"] != "original" and not blocked and r-l <= 60
                           and min(evidence["confidence"][l],evidence["confidence"][r]) >= 1)
            candidate = best if independent else next(c for c in choices if c["kind"]=="relative")
            assessment = _assessment(original, candidate, lidar_fraction=coverage["lidar"]/(r-l+1),
                                     corroborated=independent)
            if assessment["decisionConfidence"] >= REVIEW_THRESHOLD:
                status,selected = "auto",candidate["kind"]
                result[sl] = candidate["z"]
            else:
                status = "proposed"
        else:
            alternative = max(choices[1:], key=lambda c: c["score"], default=original)
            assessment = _assessment(original, alternative)
            status = "open" if assessment["decisionConfidence"] < REVIEW_THRESHOLD else "unchanged"
        shape = _key(xy,l,r)
        key = record["key"] if record else f"{l}:{shape}"
        row = dict(start=start,end=end,left=l,right=r,key=key,lines=choices,coverage=coverage,
                   recommendation=recommendation,reason=reason,
                   shape=shape,first=np.rint(xy[l]*1e7).astype(int).tolist(),
                   initial=dict(status=status, selected=selected), status=status, selected=selected)
        row.update(assessment)
        if record:
            # Keep authored heights in the interior, even if the warning disappears.
            # New end heights must still connect to the saved line safely.
            y = np.array(record["z"],float)
            y[[0,-1]] = z[[l,r]].round(1)
            if len(y)==r-l+1 and _valid(y):
                if record.get("cross"):
                    replay.add(len(rows))
                skipped -= 1
                result[sl] = apply(row, dict(record,z=y.tolist()))
        rows.append(row)
    if cross is not None and route is not None:
        _second_pass(rows, replay, result, z, evidence, xy, protected, route, axes, cross)
    return result,rows,skipped
