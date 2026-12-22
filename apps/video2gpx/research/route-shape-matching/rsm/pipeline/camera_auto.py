# SPDX-License-Identifier: AGPL-3.0-or-later
"""One decode for the metric trajectory and all frame poses (ADR 0236)."""
from contextlib import closing
import tempfile
from pathlib import Path

import cv2 as cv
import numpy as np
from scipy.spatial.transform import Rotation

from . import camera_flow as flow, camera_frames as frames, camera_path, config, dem, export
from .common import jdump, jload
from .vmsx.decode import probe


class Recording:
    """Spool tracks by source time. Only one interval of pixels is live."""
    def __init__(self, folder):
        self.folder = folder
        self.clock = []
        self.files = {}

    def add(self, buf):
        if len(buf) < 2:
            return
        ts, images = zip(*buf)
        if len(buf) > 90 or max(np.diff(ts)) > .125:
            return
        pts = frames.track_points(images, [None, None])
        if pts is not None:
            dest = self.folder/f"{len(self.files)}.npy"
            np.save(dest, pts.astype(np.float32))
            self.files[ts[0]] = dest

    def __call__(self, times):
        dest = self.files.get(times[0])
        if dest:
            pts = np.load(dest)
            if len(pts) == len(times):
                return pts.astype(float)
        return None

    def source(self):
        return ((t, None) for t in self.clock)


def capture(source, recording, grid, cuts, end, progress, max_station=np.inf):
    """Sample real PTS at 4 Hz. Never track through unmatched spans, stops or cuts."""
    boundaries = np.union1d(cuts.get("times", []), cuts.get("breaks", []))
    valid = ~grid["extrap"] & ~grid["in_still"] & (grid["t"] >= (cuts.get("intro_end") or 0))
    shot = np.searchsorted(boundaries, grid["t"], side="right")+np.cumsum(~valid)
    ts, stations, shots, buf = [], [], [], []
    second = bucket = -1
    clock = grid["t"]
    for t, image in source:
        recording.clock.append(t)
        if int(t) != second:
            second = int(t)
            progress("Bildspuren · Videosekunden", second+1, int(np.ceil(end)))
        if buf and (t-buf[0][0] > .51 or len(buf) >= 90):
            buf = []
        if buf:
            buf.append((t, image))
        target = int(4*t+1e-8)
        if target <= bucket:
            continue
        j = np.searchsorted(clock, t)
        if j == len(clock):
            continue
        # The source image nearest an exact clock tick may start a few ms earlier.
        near = clock[j]-t <= .006
        # A rounded station is harmless, a source image from the previous shot is not.
        if near and np.searchsorted(boundaries, t, side="right") != np.searchsorted(boundaries, clock[j], side="right"):
            continue
        if not valid[j] or (not near and (j == 0 or not valid[j-1] or shot[j] != shot[j-1])):
            continue
        s = np.interp(clock[j] if near else t, clock, grid["s"])
        if s > max_station:
            continue
        if buf and shots[-1] == shot[j] and s > stations[-1] and t-ts[-1] <= camera_path.MAX_INTERVAL:
            recording.add(buf)
        ts.append(t)
        shots.append(shot[j])
        stations.append(s)
        bucket = max(target, int(4*clock[j])) if near else target
        buf = [(t, image)]
    if buf and ts[-1] >= end-.51:
        after = boundaries[boundaries > ts[-1]]
        stop = min(end, after[0]) if len(after) else end
        recording.add([row for row in buf if row[0] < stop])
    return np.array(ts), np.array(stations), np.array(shots)


def sections(t, base, shot):
    split = (np.diff(shot) != 0) | (np.diff(t) > camera_path.MAX_INTERVAL) | (np.diff(base) <= 0)
    for run in np.split(np.arange(len(t)), np.flatnonzero(split)+1):
        while len(run) >= 5:
            if len(run) <= 1200:
                yield run
                break
            yield run[:1152]
            run = run[1104:]


def solve(recording, K, t, base, shot, arc, xyz, h, progress):
    """Estimate calibration on separated pairs, then retain one depth link per interval."""
    files = list(recording.files.values())
    samples = [np.load(path)[[0, -1]].astype(float) for path in files[::max(1, len(files)//50)]]
    K = flow.calibrate(K, samples)
    Q = np.tile(np.eye(3), (len(t)-1, 1, 1))
    v = np.full((len(Q), 3), np.nan)
    ratios = np.full(len(Q), np.nan)
    previous = None
    for i, stamp in enumerate(t[:-1]):
        if i % 16 == 0:
            progress("Kamerabewegung", i+1, len(Q))
        file = recording.files.get(stamp)
        pts = np.load(file)[[0, -1]].astype(float) if file else None
        result = flow.motion(K, pts)
        if result is None:
            previous = None
            continue
        Q[i], v[i] = result
        current = flow.depth_links(K, pts, Q[i], v[i])
        ratios[i] = flow.ratio(previous, current)
        previous = current
    rows, spans = {}, []
    groups = list(sections(t, base, shot))
    for k, ids in enumerate(groups):
        progress("Weltbezug", k+1, len(groups))
        result = flow.align(t[ids], base[ids], arc, xyz, h, Q[ids[:-1]], v[ids[:-1]], ratios[ids[1:-1]])
        if result is None:
            continue
        s, C, R, good = result
        eye = C[:, 1]-np.interp(s, arc, xyz[:, 1])-h
        offset = np.hypot(C[:, 0]-np.interp(s, arc, xyz[:, 0]), C[:, 2]-np.interp(s, arc, xyz[:, 2]))
        valid = (abs(s-base[ids]) < 39) & (abs(eye) < .75) & (offset < 6)
        for j, index in enumerate(ids):
            if not valid[j]:
                continue
            weight = min(j+1, len(ids)-j, 48)
            row = dict(t=t[index], x=np.array([s[j], 0., eye[j]]), C=C[j], R=R[j])
            if index in rows:
                old, w = rows[index]
                u = weight/(w+weight)
                for key in ("C", "x"):
                    row[key] = (1-u)*old[key]+u*row[key]
                delta = Rotation.from_matrix(row["R"]@old["R"].T).as_rotvec()
                row["R"] = Rotation.from_rotvec(u*delta).as_matrix()@old["R"]
            rows[index] = row, weight
        # A knot bordering a failed pair has weaker support on one side.
        measured = np.r_[True, good] & np.r_[good, True]
        spans.extend((t[i], t[i]) for i in ids[measured])
    ordered = [rows[i][0] for i in sorted(rows)]
    # Exclude a backwards step locally rather than losing a complete shot.
    return K, [row for i, row in enumerate(ordered)
               if not i or row["t"]-ordered[i-1]["t"] > camera_path.MAX_INTERVAL
               or row["x"][0] > ordered[i-1]["x"][0]], spans


def compute(out, data, first_five, progress=lambda *_: None, *, project=None):
    from . import world_landscape as world
    from .routeterrain import haversine_arc
    pipeline = project is not None
    project = project or jload(out/"project.json")
    signature = camera_path.signature(out, project)
    video = project["params"]["video"]
    info = probe(video)
    end = min(info.duration, world.PREVIEW_SECONDS) if first_five else info.duration
    height = min(720, info.height)
    width = round(height*info.width/info.height/2)*2
    params = project["steps"]["route_search"]["summary"]
    focal = float(params["f_eff"])
    if not np.isfinite(focal) or focal <= 0:
        raise ValueError("Ungültige Brennweite.")
    h = float(params["kappa"])*config.F360*config.CAMERA_H/focal
    if not .6 < h < 3.5:
        raise ValueError("Ungültige Kamerahöhe.")
    f = focal*height/360
    K = np.array([[f, 0., width/2], [0., f, height/2], [0., 0., 1.]])
    lat, lon = export.path_lonlat(out, effective=project["effective"]) if pipeline else world.route_inputs(out, first_five)
    arc = np.flatnonzero(np.r_[True, np.diff(haversine_arc(lat, lon)) > .01])*dem.SAMPLE_M
    xyz = np.asarray(data["route"], float)[:, [1, 0, 2]]
    xyz[:, 1] = np.asarray(data["road"])[:, 0]
    with np.load(out/"refine/result.npz") as result:
        grid = export.out_grid(result)
    dest = out/config.CAMERA_STAGE/"trajectory.json" if pipeline else camera_path.cache_file(out, "-flow-preview" if first_five else "-flow-full")
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        recording = Recording(Path(tmp))
        threads = cv.getNumThreads()
        try:
            cv.setNumThreads(3)
            with closing(frames.decode(video, [width, height], end)) as source:
                t, base, shot = capture(source, recording, grid, export.cut_plan(out) or {}, end, progress, arc[-1])
            if len(t) < 5:
                raise ValueError("Keine zusammenhängenden Bildspuren.")
            K, rows, spans = solve(recording, K, t, base, shot, arc, xyz, h, progress)
        finally:
            cv.setNumThreads(threads)
        if len(rows) < 2:
            raise ValueError("Keine stabilen Bildspuren. Die bisherige Kamerabahn bleibt erhalten.")
        stage = Path(tmp)/"trajectory.json"
        summary = dict(frames=len(t), firstFive=first_five, method="flow")
        # Only snap the binding at a shot onset. The frame archive keeps its exact PTS.
        for row in rows:
            j = np.searchsorted(grid["t"], row["t"])
            if grid["t"][j]-row["t"] <= .006 and (not j or grid["extrap"][j-1] or grid["in_still"][j-1]):
                row["t"] = grid["t"][j]
        result = camera_path.bind(out, data["route"], rows, h, K, [width, height], spans, summary, stage=stage, project=project)
        trajectory = jload(stage)
        dense = frames.compute(out, data, first_five, progress, path=trajectory, recorded=recording,
                               project=project if pipeline else None)
        if pipeline:
            trajectory["frameArchive"] = True
            jdump(stage, trajectory)
        if signature != camera_path.signature(out, project if pipeline else None):
            raise ValueError("Das Projekt wurde während der Berechnung geändert.")
        stage.replace(dest)
        return dict(result, path=str(dest), archive=dense)
