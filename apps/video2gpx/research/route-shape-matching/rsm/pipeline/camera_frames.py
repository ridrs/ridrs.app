# SPDX-License-Identifier: AGPL-3.0-or-later
"""Localise original video frames on the registered trajectory (ADR 0235)."""
from contextlib import closing, nullcontext
from pathlib import Path
from queue import Empty, SimpleQueue
import re
import subprocess
import tempfile
import threading

import cv2 as cv
import numpy as np
from scipy.spatial.transform import Rotation, Slerp

from . import camera_path, config
from .common import ffmpeg_bin, jdump, jload, sha
from .vmsx.decode import probe

UNKNOWN, INTERPOLATED, ANCHOR, TRACKED, LOCAL = range(5)


def decode(video, size, end, start=0.):
    """Stream greyscale frames and their actual presentation clock, including VFR."""
    w, h = map(int, size)
    command = [ffmpeg_bin(), "-nostdin", "-nostats", "-loglevel", "info", "-threads", "5",
               "-ss", str(start), "-t", str(end-start), "-i", str(video), "-map", "0:v:0", "-an",
               "-vf", f"scale={w}:{h}:flags=lanczos,showinfo=checksum=0", "-fps_mode", "passthrough",
               "-pix_fmt", "gray", "-f", "rawvideo", "-"]
    clock = SimpleQueue()

    def timestamps(stream):
        tick = None
        try:
            for line in stream:
                if b"showinfo" not in line:
                    continue
                base = re.search(rb"config in time_base:\s*(\d+)/(\d+)", line)
                if base:
                    tick = int(base[1])/int(base[2])
                pts = re.search(rb"\bn:\s*(\d+)\s+pts:\s*(-?\d+)\s+pts_time:", line)
                if pts:
                    clock.put((int(pts[1]), start+int(pts[2])*tick))
        finally:
            clock.put(None)

    with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as proc:
        reader = threading.Thread(target=timestamps, args=(proc.stderr,), daemon=True)
        reader.start()
        previous = -np.inf
        index = 0
        try:
            while raw := proc.stdout.read(w*h):
                stamp = clock.get(timeout=15)
                if len(raw) != w*h or not stamp or stamp[0] != index or stamp[1] <= previous:
                    raise ValueError("Videobilder und Zeitstempel stimmen nicht überein.")
                previous = stamp[1]
                index += 1
                yield previous, np.frombuffer(raw, np.uint8).reshape(h, w)
            if proc.wait() or not index or clock.get(timeout=15) is not None:
                raise ValueError("Das Video konnte nicht vollständig gelesen werden.")
        except Empty as error:
            raise ValueError("Keine Videozeitstempel vom Decoder erhalten.") from error
        finally:
            if proc.poll() is None:
                proc.kill()
            reader.join()


def flow(first, last, p):
    h, w = first.shape
    opts = dict(winSize=(17, 17), maxLevel=2, criteria=(3, 14, .01))
    q, a, error = cv.calcOpticalFlowPyrLK(first, last, p, None, **opts)
    back, b, _ = cv.calcOpticalFlowPyrLK(last, first, q, None, **opts)
    ok = (a[:, 0] > 0) & (b[:, 0] > 0) & (error[:, 0] < 24)
    ok &= np.linalg.norm(back-p, axis=1) < .7
    return q, ok & (q[:, 0] >= 2) & (q[:, 1] >= 2) & (q[:, 0] < w-2) & (q[:, 1] < h-2)


def track_points(images, masks):
    """Keep only full-length tracks with a consistent backward correspondence."""
    h, w = images[0].shape

    def static(points, mask):
        x, y = points.T
        ok = (x >= 2) & (y >= 2) & (x < w-2) & (y < h-2)
        if mask is not None:
            v, u = mask.shape
            ok[ok] &= mask[(y[ok]*v/h).astype(int), (x[ok]*u/w).astype(int)] < 10
        return ok

    p = cv.goodFeaturesToTrack(images[0], 900, .008, max(6, w/128), blockSize=5)
    if p is None:
        return None
    p = p[:, 0]
    p = p[static(p, masks[0])]
    history = [p]
    for first, last in zip(images, images[1:]):
        if len(p) < 30:
            return None
        q, ok = flow(first, last, p)
        history = [row[ok] for row in history]
        p = q[ok]
        history.append(p)
    return np.asarray(history, float)[:, static(p, masks[1])]


def project(K, X, C, R):
    cam = (X-C)@R.T
    return (cam@K.T)[:, :2]/np.maximum(cam[:, 2:], .01)


def control_tiles(K, pts):
    # Hold out entire tiles, not neighbouring points of the same feature.
    cell = max(40., 2*K[0, 2]/13)
    return np.floor(pts/cell).sum(axis=1) % 2 == 0


def triangulate(K, C, R, pts):
    """Retriangulate in the corrected world, independent of the COLMAP piece scale."""
    if pts is None or pts.shape[1] < 30 or np.linalg.norm(C[1]-C[0]) < .12:
        return None
    proj = [K@np.c_[r, r@(C[0]-c)] for r, c in zip(R, C)]
    H = cv.triangulatePoints(*proj, pts[0].T, pts[-1].T)
    ok = np.abs(H[3]) > 1e-8
    X = C[0]+(H[:3]/np.where(ok, H[3], 1.)).T
    # Without parallax a tiny angle error moves the point by many metres.
    rays = X[None]-C[:, None]
    rays /= np.maximum(np.linalg.norm(rays, axis=2, keepdims=True), 1e-8)
    ok &= np.linalg.norm(rays[0]-rays[1], axis=1) > .004
    for i in [0, -1]:
        depth = (X-C[i])@R[i, 2]
        ok &= (depth > 3.) & (depth < 120.)
        ok &= np.linalg.norm(project(K, X, C[i], R[i])-pts[i], axis=1) < 2.5
    X, pts = X[ok], pts[:, ok]
    control = control_tiles(K, pts[0])
    if control.sum() < 12 or (~control).sum() < 18:
        return None
    return X, pts, control


def locate(K, X, uv, control, C, R):
    """Fit on one set of tiles. Independent reprojections veto unreliable poses."""
    # Keep translations small (the landscape origin may be kilometres away).
    x = np.ascontiguousarray(X[~control]-C)
    y = np.ascontiguousarray(uv[~control])
    try:
        ok, rv, tv, indices = cv.solvePnPRansac(
            x, y, K, None, cv.Rodrigues(R)[0], np.zeros((3, 1)), True,
            iterationsCount=45, reprojectionError=2., confidence=.99, flags=cv.SOLVEPNP_ITERATIVE)
    except cv.error:
        return None
    if not ok or indices is None or len(indices) < max(14, .6*len(x)):
        return None
    span = np.ptp(y[indices.ravel()], axis=0)
    if np.any(span < K[:2, 2]*[.45, .25]):
        return None
    rot = cv.Rodrigues(rv)[0]
    c = C-rot.T@tv.ravel()
    if not np.isfinite(c).all() or np.linalg.norm(c-C) > .45 or np.trace(rot@R.T) < 1+2*np.cos(np.radians(4)):
        return None
    errors = np.linalg.norm(project(K, X[control], c, rot)-uv[control], axis=1)
    p90 = np.percentile(errors, 90)
    if not np.isfinite(p90) or p90 > 2.5 or np.median(errors) > 1.:
        return None
    return c, rot, p90, len(indices)


def interval(K, a, b, frames, masks, recorded=None):
    """Include both endpoints so the caller can share the last image with the next pair."""
    times, images = zip(*frames)
    C = np.array([a["C"], b["C"]], float)
    R = np.array([a["R"], b["R"]], float)
    u = (np.array(times)-times[0])/(times[-1]-times[0])
    centers = C[0]+u[:, None]*(C[1]-C[0])
    rotations = Slerp([0, 1], Rotation.from_matrix(R))(u).as_matrix()
    kind = np.full(len(times), INTERPOLATED, np.uint8)
    kind[0] = ANCHOR if a["kind"] == "visual" else INTERPOLATED
    kind[-1] = ANCHOR if b["kind"] == "visual" else INTERPOLATED
    errors = np.full(len(times), np.nan)
    inliers = np.zeros(len(times), np.int32)
    points = None
    support = TRACKED if kind[0] == kind[-1] == ANCHOR else LOCAL
    if len(times) > 2:
        pts = recorded(times) if recorded else track_points(images, masks)
        points = triangulate(K, C, R, pts)
    if points is not None:
        X, observed, control = points
        for i in range(1, len(times)-1):
            result = locate(K, X, observed[i], control, centers[i], rotations[i])
            if result is not None:
                centers[i], rotations[i], errors[i], inliers[i] = result
                kind[i] = support
    return (np.asarray(times), centers, rotations, kind, errors, inliers), points


class Masks:
    """Read only one cached 4 Hz semantic block at a time."""
    def __init__(self, blocks):
        self.blocks = iter(blocks)
        self.times = np.array([])
        self.labels = None

    def get(self, t):
        while not len(self.times) or t > self.times[-1]+.01:
            path = next(self.blocks, None)
            if path is None:
                return None
            if path.is_file():
                with np.load(path) as block:
                    self.times, self.labels = block["pts"], block["masks"]
        j = np.argmin(abs(self.times-t))
        return self.labels[j] if abs(self.times[j]-t) < .01 else None


def segments(source, poses, tail_until=0.):
    """Split at pose gaps and edits. Unmatched frames remain explicit on the source clock."""
    left, buf, idx = None, [], 0
    for t, image in source:
        while idx < len(poses) and t > poses[idx]["t"]+.006:
            idx += 1
        right = poses[idx] if idx < len(poses) and abs(poses[idx]["t"]-t) <= .006 else None
        limit = .51 if left is poses[-1] and t < tail_until else camera_path.MAX_INTERVAL+.012
        if left is not None and (t-buf[0][0] > limit or len(buf) > 90):
            yield left, None, buf
            buf, left = [], None
        if right is None:
            if left is None:
                yield None, None, [(t, image)]
            else:
                buf.append((t, image))
            continue
        idx += 1
        if left is not None:
            if left["block"] == right["block"] and right["t"]-left["t"] <= camera_path.MAX_INTERVAL:
                yield left, right, buf+[(t, image)]
            else:
                yield left, None, buf
        left, buf = right, [(t, image)]
    if buf:
        yield left, None, buf


def destination(out, track, first_five):
    # The height profile and choice of preview/full path can change independently of the video.
    key = sha("frames-5", camera_path.signature(out), first_five, track["lens"], track["size"], track["poses"])
    return camera_path.cache_root(out)/"frames"/key


def score(poses, points, K):
    # Include rejected fits at their fallback positions. Never score the triangulation endpoints.
    t, C, R = poses[:3]
    X, uv, control = points
    observed = uv[1:-1, control]
    u = (t[1:-1]-t[0])/(t[-1]-t[0])
    base = C[0]+u[:, None]*(C[-1]-C[0])
    axes = Slerp([0., 1.], Rotation.from_matrix(R[[0, -1]]))(u).as_matrix()

    def hits(centers, rotations):
        cam = (X[control]-centers[:, None])@rotations.transpose(0, 2, 1)
        predicted = (cam@K.T)[:, :, :2]/np.maximum(cam[:, :, 2:], .01)
        return int((np.linalg.norm(predicted-observed, axis=2) <= 1.).sum())

    return observed.shape[0]*observed.shape[1], hits(base, axes), hits(C[1:-1], R[1:-1])


def terminal_pair(K, a, b, frames, recorded=None):
    """Last partial interval. Recover direction and rotation, borrow only speed from the anchors."""
    t, images = zip(*frames)
    if len(t) < 3 or max(np.diff(t)) > .125 or a["block"] != b["block"]:
        return None
    C, R = np.asarray(b["C"]), np.asarray(b["R"])
    step = C-np.asarray(a["C"])
    distance = np.linalg.norm(step)
    scale = distance*(t[-1]-t[0])/(b["t"]-a["t"])
    if scale < .12:
        return None
    pts = recorded(t) if recorded else track_points(images, [None, None])
    if pts is None:
        return None
    fit = ~control_tiles(K, pts[0])
    if fit.sum() < 24:
        return None
    first, last = pts[0, fit], pts[-1, fit]
    try:
        E, mask = cv.findEssentialMat(first, last, K, method=cv.RANSAC, prob=.999, threshold=.6)
        if E is None or E.shape != (3, 3):
            return None
        n, relative, translation, _ = cv.recoverPose(E, first, last, K, mask=mask)
    except cv.error:
        return None
    rot = relative@R
    direction = -rot.T@translation.ravel()
    if n < 18 or direction@step < .8*distance or np.trace(relative) < 1+2*np.cos(np.radians(30)):
        return None
    final = C+scale*direction
    model = triangulate(K, np.array([C, final]), np.array([R, rot]), pts)
    if model is None:
        return None
    X, uv, control = model
    axes = Slerp([t[0], t[-1]], Rotation.from_matrix([R, rot]))(t).as_matrix()
    centers = C+np.outer((np.array(t)-t[0])/(t[-1]-t[0]), final-C)
    fits = [locate(K, X, uv[i], control, centers[i], axes[i]) for i in range(1, len(t))]
    if fits[-1] is None:
        return None
    return fits, model


def point_table(points, t0, t1):
    xyz, uv, control = points
    return (np.full(len(xyz), t0), np.full(len(xyz), t1), xyz,
            uv[0].astype(np.float32), uv[-1].astype(np.float32), control)


def reconstruct(source, track, masks, K, metrics=None, tail_until=0., recorded=None):
    for a, b, frames in segments(source, track["poses"], tail_until):
        if b is None:
            t = np.array([s for s, _ in frames])
            n = len(t)
            c, r = np.full((n, 3), np.nan), np.full((n, 3, 3), np.nan)
            block = np.full(n, -1, np.int32)
            kind = np.full(n, UNKNOWN, np.uint8)
            if a:
                c[0], r[0], block[0] = a["C"], a["R"], a["block"]
                kind[0] = ANCHOR if a["kind"] == "visual" else INTERPOLATED
            err = np.full(n, np.nan)
            inliers, checks = np.zeros(n, np.int32), np.zeros(n, np.int32)
            landmarks = None
            if a is track["poses"][-1] and len(track["poses"]) >= 2 and t[0] < tail_until:
                count = np.searchsorted(t, tail_until)
                tail = terminal_pair(K, track["poses"][-2], a, frames[:count], recorded)
                if tail is not None:
                    fits, points = tail
                    landmarks = point_table(points, t[0], t[count-1])
                    for i, result in enumerate(fits, 1):
                        if result is not None:
                            c[i], r[i], err[i], inliers[i] = result
                            block[i], kind[i], checks[i] = block[0], LOCAL, points[2].sum()
            yield (t, c, r, kind, err, inliers, block, checks), landmarks
            continue
        labels = masks.get(a["t"]), masks.get(b["t"])
        solved, points = interval(K, a, b, frames, labels, recorded)
        n = len(frames)-1
        count = np.zeros(n, np.int32)
        landmarks = None
        if points is not None:
            if metrics is not None:
                metrics += score(solved, points, K)
            count[1:] = points[2].sum()
            landmarks = point_table(points, frames[0][0], frames[-1][0])
        yield (*[v[:-1] for v in solved], np.full(n, a["block"], np.int32), count), landmarks


def write_chunks(folder, stream, end, progress):
    """Flush bounded chunks. A point belongs to the chunk of its first observation."""
    chunks, rows, points = [], [], []
    counts = np.zeros(5, int)
    keys = ("t", "C", "R", "status", "p90", "inliers", "block", "checks")
    fields = ("t0", "t1", "xyz", "uv0", "uv1", "control")

    def flush():
        name = f"{len(chunks):05}.npz"
        arrays = {key: np.concatenate(parts) for key, parts in zip(keys, zip(*rows))}
        counts[:] += np.bincount(arrays["status"], minlength=5)
        if points:
            arrays.update({key: np.concatenate(parts) for key, parts in zip(fields, zip(*points))})
        np.savez_compressed(folder/name, **arrays)
        chunks.append(name)
        rows.clear()
        points.clear()

    second = -1
    for part, landmarks in stream:
        rows.append(part)
        if landmarks is not None:
            points.append(landmarks)
        if int(part[0][-1]) != second:
            second = int(part[0][-1])
            progress("Einzelbilder · Videosekunden", second+1, int(np.ceil(end)))
        if part[0][-1]-rows[0][0][0] >= 30 or len(rows) >= 3000:
            flush()
    if rows:
        flush()
    return dict(chunks=chunks, frames=int(counts.sum()), tracked=int(counts[TRACKED]), local=int(counts[LOCAL]),
                anchors=int(counts[ANCHOR]), interpolated=int(counts[INTERPOLATED]), unmatched=int(counts[UNKNOWN]))


def compute(out, data, first_five, progress=lambda *_: None, *, path=None, recorded=None, project=None):
    from . import world_landscape as world
    if path is None:
        path = camera_path.load(out, first_five)
    if project:
        from .export import path_lonlat
        lat, lon = path_lonlat(out, effective=project["effective"])
        track = world.video_track(out, data, lat, lon, False, path=path, project=project)
    else:
        track = world.video_track(out, data, *world.route_inputs(out, first_five), first_five, path=path)
    if not track or not track["poses"]:
        raise ValueError("Bitte zuerst eine Kamerabahn berechnen oder importieren.")
    dest = out/config.CAMERA_STAGE/"frames" if project else destination(out, track, first_five)
    if (dest/"index.json").is_file():
        return dict(path=str(dest), **jload(dest/"index.json")["summary"])
    video = (project or jload(out/"project.json"))["params"]["video"]
    info = probe(video)
    end = min(world.PREVIEW_SECONDS, info.duration) if first_five else info.duration
    fx, fy, cx, cy = track["lens"]
    K = np.array([[fx, 0., cx], [0., fy, cy], [0., 0., 1.]])
    size = track["size"]
    native = np.diag([info.width/size[0], info.height/size[1], 1.])@K
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        folder = Path(tmp)/"poses"
        folder.mkdir()
        threads = cv.getNumThreads()
        try:
            cv.setNumThreads(3)
            decoder = nullcontext(recorded.source()) if recorded else closing(decode(video, size, end))
            with decoder as source:
                metrics = np.zeros(3, np.int64)
                from .export import cut_plan
                cuts = cut_plan(out) or {}
                last = track["poses"][-1]["t"]
                stop = min([end]+[v for k in ("times", "breaks") for v in cuts.get(k, []) if v > last])
                stream = reconstruct(source, track, Masks([]), K, metrics, stop if last >= end-.51 else 0., recorded)
                report = write_chunks(folder, stream, end, progress)
                report.update(controlPoints=int(metrics[0]), baselineWithinPixel=int(metrics[1]),
                              withinPixel=int(metrics[2]))
        finally:
            cv.setNumThreads(threads)
        if not (report["tracked"] or report["local"]):
            raise ValueError("Keine stabilen Einzelbildposen. Die bisherige Kamerabahn bleibt erhalten.")
        if not project and dest != destination(out, track, first_five):
            raise ValueError("Projekt während der Berechnung geändert.")
        jdump(folder/"index.json", dict(summary=report, K=K.tolist(), size=size, model="PINHOLE",
                                        sourceK=native.tolist(), sourceSize=[info.width, info.height],
                                        origin=path["origin"],
                                        **(dict(heights=[[p["t"], p["C"][1]] for p in track["poses"]]) if project else {}),
                                        status=["unmatched", "interpolated", "anchor", "tracked", "local"]))
        folder.rename(dest)
    return dict(path=str(dest), **report)


def attach(out, track, first_five):
    """Only playback needs dense poses. Leave the persisted landscape and GPX grid small."""
    if not track or not track["poses"]:
        return
    from .world_landscape import PREVIEW_SECONDS
    integrated = track.pop("frameArchive", False)
    folder = out/"camera/frames" if integrated else destination(out, track, first_five)
    if not (folder/"index.json").is_file():
        return
    rows = []
    index = jload(folder/"index.json")
    summary = index["summary"]
    if integrated:
        # Keep frame-to-anchor residuals when a later landscape brings a more accurate road profile.
        previous = dict(index["heights"])
        times = [p["t"] for p in track["poses"]]
        delta = [p["C"][1]-previous[p["t"]] for p in track["poses"]]
        counts = np.zeros(5, dtype=int)
    for name in summary["chunks"]:
        with np.load(folder/name) as chunk:
            kind = chunk["status"]
            use = kind != UNKNOWN
            if integrated:
                if first_five and chunk["t"][0] >= PREVIEW_SECONDS:
                    break
                inside = chunk["t"] < PREVIEW_SECONDS if first_five else np.ones(len(kind), bool)
                counts += np.bincount(kind[inside].astype(int), minlength=5)
                use &= inside
            if not np.any(use):
                continue
            q = Rotation.from_matrix(chunk["R"][use]).as_quat()
            error = np.where(kind >= TRACKED, chunk["p90"], np.where(kind == ANCHOR, -1, -2))
            centers = chunk["C"][use].copy()
            if integrated:
                centers[:, 1] += np.interp(chunk["t"][use], times, delta)
            rows.extend(np.column_stack((chunk["t"][use], chunk["block"][use], centers.round(5),
                                         q.round(8), error[use].round(3), kind[use] == LOCAL)).tolist())
    # Anchor times may be rounded by up to 6 ms relative to source PTS (see segments).
    # Extend playback only, holding the first/last known station at the edges.
    if rows and track.get("samples"):
        first, last = track["samples"][0], track["samples"][-1]
        if 0 < first[0]-rows[0][0] <= .006 and track["poses"][0]["t"] >= first[0]:
            track["samples"].insert(0, [rows[0][0], *first[1:]])
        limit = .51 if rows[-1][-1] else .006
        if 0 < rows[-1][0]-last[0] <= limit and track["poses"][-1]["t"] <= last[0]:
            track["samples"].append([rows[-1][0], *last[1:]])
    if integrated and first_five and counts.sum() < summary["frames"]:
        summary = dict(zip(("unmatched", "interpolated", "anchors", "tracked", "local"), counts.tolist()),
                       frames=int(counts.sum()), controlPoints=0, baselineWithinPixel=0, withinPixel=0)
    track["frames"] = rows
    track["frameSummary"] = {k: v for k, v in summary.items() if k != "chunks"}
