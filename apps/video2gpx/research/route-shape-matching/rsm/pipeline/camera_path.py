# SPDX-License-Identifier: AGPL-3.0-or-later
"""Bind a refined video trajectory to a finished run (ADR 0233).

Station s is on the original arc, distance in the viewer on the displaced line.
Never move the road to follow the camera. Derived video data stays in ignored work/.
"""
from __future__ import annotations

import logging
import sys
from pathlib import Path

import numpy as np

from . import dem
from .common import ROOT, data_dir, file_sig, jdump, jload, sha
from .routeterrain import M_PER_DEG, haversine_arc, to_metres

CACHE = ROOT / "work/camera-path"
BREAK = 1.6
MAX_INTERVAL = .32  # 4 Hz video poses, as in worldComparison.ts


def pieces(frames):
    """Time spans supported by an uninterrupted registered COLMAP model (world_sfm.pieces)."""
    if len(frames) < 10:
        return
    t = np.array([f["t"] for f in frames])
    dt = np.diff(t)
    if np.any(dt <= 0):
        return
    speed = np.linalg.norm(np.diff([f["C"] for f in frames], axis=0), axis=1)/dt
    hard = (dt > .55) | (speed > 3*np.median(speed))
    ratio = speed[1:]/np.maximum(speed[:-1], 1e-9)
    moving = np.maximum(speed[1:], speed[:-1]) > .3*np.median(speed)
    broken = moving & ((ratio > BREAK) | (ratio < 1/BREAK)) & ~hard[1:] & ~hard[:-1]
    jumps = np.union1d(np.flatnonzero(hard)+1, np.flatnonzero(broken)+2)
    for part in np.split(t, jumps):
        if len(part) >= 10:
            yield part[0], part[-1]


def cache_root(out):
    return data_dir(out)/"camera-path" if getattr(sys, "frozen", False) else CACHE


def cache_file(out, variant=""):
    return cache_root(out) / (sha(str(out.resolve())) + variant + ".json")


def variants(out):
    return [cache_file(out, name) for name in ("", "-preview", "-full", "-flow-preview", "-flow-full")]


def signature(out, project=None):
    from .export import cut_plan
    project = project or jload(out/"project.json")
    video = Path(project["params"]["video"])
    line = {k: project["effective"][k] for k in ("vehicle", "offset_m", "traffic_side")}
    return sha(file_sig(video) if video.is_file() else str(video), line,
               (out/"refine/result.npz").stat().st_mtime_ns, cut_plan(out))


def install(out, reference, rows, height):
    """Validate the solver's full variant output (including x) against its world snapshot."""
    reg = reference["registration"]
    if Path(reg["source"]).resolve() != Path(jload(out/"project.json")["params"]["video"]).resolve():
        raise ValueError("Die Kamerabahn gehört zu einem anderen Video.")
    K = np.asarray(reg["blocks"][0]["frames"][0]["K"], float)
    spans = [span for b in reg["blocks"] for span in pieces(b["frames"])]
    return bind(out, reference["snapshot"]["data"]["route"], rows, height, K, reg["size"], spans)


def bind(out, route, rows, height, K, size, spans, automatic=None, *, stage=None, project=None):
    from .export import cut_plan, out_grid, path_lonlat
    lat, lon = path_lonlat(out, effective=project["effective"]) if project else path_lonlat(out)
    x, north = to_metres(lat, lon, lat[0], lon[0])
    d = haversine_arc(lat, lon)
    keep = np.r_[True, np.diff(d) > .01]
    route = np.asarray(route, float)
    full = np.column_stack((d, x, -north))[keep]
    expected = full[:len(route)]
    if len(route) < 2 or route.shape != expected.shape or not np.allclose(route, expected, atol=.002, rtol=0):
        raise ValueError("Die Referenz passt nicht zur aktuellen Fahrlinie.")
    # The last pose can be just past the last full five-metre sample of a preview.
    # Use the full line to join it, otherwise the final interval comes to a premature stop.
    arc = np.flatnonzero(keep)*dem.SAMPLE_M
    t = np.asarray([p["t"] for p in rows], float)
    s = np.asarray([p["x"][0] for p in rows], float)
    eye = height + np.asarray([p["x"][2] for p in rows], float)
    C = np.asarray([p["C"] for p in rows], float)
    R = np.asarray([p["R"] for p in rows], float)
    if (len(t) < 2 or C.shape != (len(t), 3) or R.shape != (len(t), 3, 3)
            or not np.isfinite(C).all() or not np.isfinite(R).all()
            or not np.all(np.diff(t) > 0) or (not automatic and not np.all(np.diff(s) > 0))
            or not np.all((eye > 0) & (eye < 5)) or s[0] < 0 or s[-1] > arc[len(route)-1]+dem.SAMPLE_M
            or not np.allclose(R @ R.transpose(0, 2, 1), np.eye(3), atol=1e-4)
            or not np.allclose(np.linalg.det(R), 1, atol=1e-4)):
        raise ValueError("Ungültige Kameraposen oder nicht vorwärts laufende Kamerabahn.")
    with np.load(out/"refine/result.npz") as result:
        grid = out_grid(result)
    if (t[0] < grid["t"][0] or t[-1] > grid["t"][-1]
            or np.max(abs(s-np.interp(t, grid["t"], grid["s"]))) > 40
            or np.max(np.hypot(C[:, 0]-np.interp(s, arc, full[:, 1]), C[:, 2]-np.interp(s, arc, full[:, 2]))) > 10):
        raise ValueError("Die Kameraposen passen nicht zu Videozeit und Route.")

    # Use the calibrated lens used by the fit, not the route search focal length.
    lens = [K[0, 0], K[1, 1], K[0, 2], K[1, 2]]
    size = np.asarray(size, float)
    if (not np.all(np.isfinite(lens)) or min(lens[:2]) <= 0 or size.shape != (2,)
            or not np.isfinite(size).all() or min(size) <= 0):
        raise ValueError("Ungültige Kamerakalibrierung.")
    cuts = cut_plan(out) or {}
    boundaries = np.union1d(cuts.get("times", []), cuts.get("breaks", []))
    unavailable = grid["extrap"] | grid["in_still"] | (grid["t"] < (cuts.get("intro_end") or 0))
    shot = np.searchsorted(boundaries, grid["t"], side="right") + np.cumsum(unavailable)
    right = np.searchsorted(grid["t"], t)
    left = np.where(grid["t"][right] == t, right, right-1)
    valid = (shot[left] == shot[right]) & ~unavailable[left] & ~unavailable[right]
    split = (np.diff(shot[right]) != 0) | (np.diff(t) > MAX_INTERVAL) | ~valid[1:] | ~valid[:-1]
    # Flow marks individual knots, older imports supply continuous intervals.
    knots = {round(a, 6) for a, b in spans if a == b}
    ranges = [(a, b) for a, b in spans if a < b]
    poses = []
    for block, ids in enumerate(np.split(np.arange(len(t)), np.flatnonzero(split)+1)):
        if len(ids) < 2:
            continue
        # A partial fit can end metres beside the model. Ease into the model inside
        # the fitted span, without interpolating across a cut or an unmatched sample.
        first, last = ids[0], ids[-1]
        continuous = grid["t"][(shot == shot[right[first]]) & ~unavailable]
        fade = min(2., (t[last]-t[first])/4)
        start, end = t[first]-continuous[0], continuous[-1]-t[last]
        if 0 < start < .05:  # the nearest decoded frame to the start of the shot
            t[first] = continuous[0]
        base = np.interp(t[ids], grid["t"], grid["s"])
        ramp = np.ones(len(ids))
        if start >= .05:
            ramp = np.minimum(ramp, (t[ids]-t[first])/fade)
        if end >= .05:
            ramp = np.minimum(ramp, (t[last]-t[ids])/fade)
        weights = ramp*ramp*(3-2*ramp)
        if automatic:
            # At low speed a two-second fade may have less room than the station
            # correction. Lengthen the transition in metres until it runs forward.
            width = 2.
            while np.any(np.diff(base+weights*(s[ids]-base)) <= 0) and width < 500:
                if start >= .05:
                    ramp = np.minimum(ramp, (base-base[0])/width)
                if end >= .05:
                    ramp = np.minimum(ramp, (base[-1]-base)/width)
                weights = ramp*ramp*(3-2*ramp)
                width *= 2
            if np.any(np.diff(base+weights*(s[ids]-base)) <= 0):
                continue
        corrected = base+weights*(s[ids]-base)
        for axis, ref in [(0, full[:, 1]), (2, full[:, 2])]:
            if automatic:
                # Carry only the lateral residual across a bend, never cut the corner.
                delta = C[ids, axis]-np.interp(s[ids], arc, ref)
                C[ids, axis] = np.interp(corrected, arc, ref)+weights*delta
            else:
                C[ids, axis] = weights*C[ids, axis]+(1-weights)*np.interp(base, arc, ref)
        s[ids] = corrected
        current = []
        for i, w in zip(ids, weights):
            supported = w == 1 and (round(t[i], 6) in knots or any(a <= t[i] <= b for a, b in ranges))
            current.append(dict(t=t[i], s=s[i], x=C[i, 0], z=C[i, 2], eye=eye[i], weight=w, R=R[i].round(9).tolist(),
                              block=block, kind="visual" if supported else "blend"))
        poses.extend(current)
    if not poses:
        raise ValueError("Keine zusammenhängenden Kameraposen im zugeordneten Video.")
    if not automatic and not np.all(np.diff([p["s"] for p in poses]) > 0):
        raise ValueError("Keine vorwärts laufende Verbindung zur Route.")
    if automatic:
        automatic["accepted"] = len(poses)
    dest = cache_file(out, ("-preview" if automatic["firstFive"] else "-full") if automatic else "")
    if stage is not None:
        dest = stage
    dest.parent.mkdir(parents=True, exist_ok=True)
    jdump(dest, dict(signature=signature(out, project), origin=[lat[0], lon[0]], size=size.tolist(), lens=lens, poses=poses, automatic=automatic))
    return dict(path=str(dest), poses=len(poses), start=poses[0]["t"], end=poses[-1]["t"])


def selected(out, project):
    """Only the current run's full trajectory may drive pipeline results."""
    if not project["params"].get("precise_camera"):
        return None
    path = out/"camera/trajectory.json"
    if path.is_file():
        data = jload(path)
        if data["signature"] == signature(out, project):
            return data
    return None


def load(out, first_five=False):
    if (out/"project.json").is_file():
        project = jload(out/"project.json")
        if "precise_camera" in project.get("params", {}):
            return selected(out, project)
    candidates = [p for p in variants(out) if p.is_file()]
    if not candidates:
        return None
    # Keep the full fit for export after running a shorter preview.
    def priority(path):
        return (not first_five and path.stem.endswith("-full"), path.stat().st_mtime_ns)
    for path in sorted(candidates, key=priority, reverse=True):
        try:
            data = jload(path)
            if data["signature"] == signature(out):
                return data
        except (OSError, KeyError, TypeError, ValueError) as error:
            logging.warning("Invalid camera path: %s", error)
    return None


def frame_centres(out, path):
    """Keep only time and horizontal centre, grouped by shot. Never join separate blocks."""
    if not path or not path.get("frameArchive"):
        return {}
    folder = out/"camera/frames"
    groups = {}
    for chunk in jload(folder/"index.json")["summary"]["chunks"]:
        with np.load(folder/chunk) as data:
            use = data["status"] != 0
            blocks = data["block"][use]
            rows = np.column_stack((data["t"][use], data["C"][use][:, [0, 2]]))
            for part in np.split(np.arange(len(rows)), np.flatnonzero(np.diff(blocks))+1):
                if len(part):
                    groups.setdefault(int(blocks[part[0]]), []).append(rows[part])
    return {key: np.concatenate(parts) for key, parts in groups.items()}


def interpolate(path, t, s, lat=None, lon=None, *, return_mask=False, centres=None):
    """Correct the station before speed guarding, or sample the plan at the guarded stations afterwards."""
    from itertools import groupby
    used = np.zeros(len(t), dtype=bool)
    if not path:
        return used if return_mask else 0
    for block, group in groupby(path["poses"], key=lambda p: p["block"]):
        poses = list(group)
        times = [p["t"] for p in poses]
        stations = [p["s"] for p in poses]
        idx = slice(np.searchsorted(t, times[0]), np.searchsorted(t, times[-1], side="right"))
        if lat is None:
            s[idx] = np.interp(t[idx], times, stations)
        else:
            lat0, lon0 = path["origin"]
            z = np.interp(s[idx], stations, [p["z"] for p in poses])
            x = np.interp(s[idx], stations, [p["x"] for p in poses])
            frames = (centres or {}).get(block)
            if frames is not None and len(frames) >= 2:
                # The speed guard can shift the station in the trainer export.
                clock = np.interp(s[idx], stations, times)
                pts = frames[:, 0]
                right = np.searchsorted(pts, clock).clip(1, len(pts)-1)
                ok = (pts[right]-pts[right-1] <= .125) & (clock >= pts[0]) & (clock <= pts[-1])
                x[ok] = np.interp(clock[ok], pts, frames[:, 1])
                z[ok] = np.interp(clock[ok], pts, frames[:, 2])
            lat[idx] = lat0 - z/M_PER_DEG
            lon[idx] = lon0 + x/(M_PER_DEG*np.cos(np.radians(lat0)))
        used[idx] = True
    return used if return_mask else int(used.sum())


def project_gpx(out):
    """Render the usual GPX grid, including stops and cuts, without changing the saved run."""
    from tempfile import TemporaryDirectory
    from .steps_d import parse_time, with_edges, write_gpx
    path = load(out)
    if path is None:
        return None
    project, rp = jload(out/"project.json"), jload(out/"route_points.json")
    points = with_edges(rp.get("gpx_points") or rp["points"], rp.get("standstills") or [])
    if "precise_camera" in project["params"]:
        return dict(gpx=(out/"route.gpx").read_text(), points=points)
    t, s, lat, lon = np.array([[p["t"], p["arc_m"], p["lat"], p["lon"]] for p in points], float).T
    if not interpolate(path, t, s):
        return None
    interpolate(path, t, s, lat, lon)
    for p, station, a, b in zip(points, s, lat, lon):
        p.update(arc_m=station, lat=a, lon=b)
    eff = project["effective"]
    meta = dict(name=Path(project["params"]["video"]).stem, verdict=rp["verdict"], basis=rp.get("verdict_basis", ""),
                offset_m=eff["offset_m"], side=eff["traffic_side"], vehicle=eff["vehicle"], line="camera",
                rule="Driving line fitted to video where available, modelled elsewhere.",
                hints=project.get("hints_used"), pipeline=project.get("pipeline_hash"), cuts=rp.get("cuts"))
    with TemporaryDirectory() as tmp:
        dest = Path(tmp)/"route.gpx"
        write_gpx(dest, points, parse_time(eff.get("start_time")), meta)
        return dict(gpx=dest.read_text(), points=[dict(lat=a, lon=b, arc_m=v) for a, b, v in zip(lat, lon, s)])
