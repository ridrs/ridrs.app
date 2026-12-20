# SPDX-License-Identifier: AGPL-3.0-or-later
"""Automatic F5 trajectory from the project video and a finished landscape."""
import json
import logging
import os
from pathlib import Path
import subprocess
import tempfile

import numpy as np

from . import camera_path, config, dem, export
from .common import ROOT, ffmpeg_bin, jload, sha
from .vmsx.decode import probe

WORKER = Path(__file__).with_name("camera_worker.py")


def windows(end, cuts):
    start = np.ceil((cuts.get("intro_end") or 0)*4)/4
    spans = []
    for stop in sorted({end, *(t for key in ("times", "breaks") for t in cuts.get(key, []) if start < t < end)}):
        while stop-start >= 4:
            last = stop if stop-start <= 25 else start+20
            spans.append((float(start), float(last)))
            if last == stop:
                break
            start += 16
        start = np.ceil(stop*4)/4
    return spans


def prepare(out, limit):
    project = jload(out/"project.json")
    video = Path(project["params"]["video"]).resolve()
    info = probe(str(video))
    spans = windows(min(info.duration, limit or info.duration), export.cut_plan(out) or {})
    if not spans:
        raise ValueError("Kein zusammenhängender Videoabschnitt von mindestens vier Sekunden.")
    h = min(720, info.height)
    w = round(h*info.width/info.height/2)*2
    params = project["steps"]["route_search"]["summary"]
    focal = float(params["f_eff"])
    height = float(params["kappa"])*config.F360*config.CAMERA_H/focal
    if not .6 < height < 3.5:
        raise ValueError("Ungültige Kamerahöhe.")
    job = dict(video=str(video), size=[w, h], camera=[focal*h/360]*2+[w/2, h/2]+[0.]*4,
               ffmpeg=ffmpeg_bin(), refine_focal=True)
    key = sha("f5-1", job, video.stat().st_size, video.stat().st_mtime_ns, WORKER.read_text())
    return camera_path.cache_root(out)/"blocks"/key, job, spans, height


def extract(root, job, span):
    """Keep observations, calibration, masks and local reconstruction between runs."""
    path = root/(sha(span)+".npz")
    if path.is_file():
        return path
    root.mkdir(exist_ok=True, parents=True)
    python = os.environ.get("V2G_COLMAP_PYTHON") or ROOT/"work/camera-env/bin/python"
    if not Path(python).is_file():
        raise ValueError("Kamera-Umgebung fehlt. V2G_COLMAP_PYTHON oder work/camera-env einrichten.")
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        folder = Path(tmp)
        previous = root/(sha((span[0]-16., span[0]+4.))+".npz")
        proc = subprocess.run([python, "-I", "-B", WORKER, folder], input=json.dumps(dict(job, span=span, previous=str(previous))),
                              text=True, capture_output=True, env=dict(os.environ, HF_HUB_OFFLINE="1"))
        if proc.returncode:
            if proc.returncode == 4:
                logging.warning("No camera model at %s", span)
                return None
            if "LocalEntryNotFoundError" in proc.stderr or "Lokale SegFormer-Gewichte fehlen" in proc.stderr:
                raise ValueError("Das lokale SegFormer-Modell fehlt. Siehe Kamera-Installation in PIPELINE_CLI.md.")
            raise ValueError("Kameraberechnung fehlgeschlagen: " + proc.stderr[-900:])
        with np.load(folder/"model.npz") as model, np.load(folder/"labels.npz") as labels:
            np.savez_compressed(folder/"block.npz", **model, masks=labels["masks"], pts=labels["times"],
                                digests=labels["digests"], reused=labels["reused"])
        (folder/"block.npz").replace(path)
    return path


def compute(out, data, first_five, progress=lambda *_: None):
    from . import camera_fit as fit, world_landscape as world
    from .routeterrain import haversine_arc
    signature = camera_path.signature(out)
    root, job, spans, height = prepare(out, world.PREVIEW_SECONDS if first_five else None)
    vehicle = jload(out/"project.json")["effective"]["vehicle"]
    lat, lon = world.route_inputs(out, first_five)
    arc = np.flatnonzero(np.r_[True, np.diff(haversine_arc(lat, lon)) > .01])*dem.SAMPLE_M
    road = fit.Road(data, arc)
    with np.load(out/"refine/result.npz") as result:
        grid = export.out_grid(result)
    cuts = export.cut_plan(out) or {}
    boundaries = np.union1d(cuts.get("times", []), cuts.get("breaks", []))
    available = ~grid["extrap"] & ~grid["in_still"]
    shot = np.searchsorted(boundaries, grid["t"], side="right")+np.cumsum(~available)
    horizon = None
    raster = out/"world"/("horizon-first-five.npz" if first_five else "horizon.npz")
    if data.get("horizon") and raster.is_file():
        horizon = world.Horizon(raster)

    observations, models, focal, supported = {}, [], [], []
    for order, span in enumerate(spans):
        progress("Bildanalyse", order+1, len(spans))
        path = extract(root, job, span)
        if path is None:
            continue
        with np.load(path) as block:
            times, C, R = block["times"], block["C"], block["R"]
            parts = list(camera_path.pieces([dict(t=t, C=c) for t, c in zip(times, C)]))
            if not parts:
                continue
            focal.append(block["K"])
            for start, end in parts:
                good = (times >= start) & (times <= end)
                models.append((times[good], C[good], R[good]))
                supported.append((start, end))
            for t, mask in zip(block["pts"], block["masks"]):
                # The same frame can occur in two overlapping reconstructions.
                if round(4*t) not in observations and grid["t"][0] <= t <= grid["t"][-1]:
                    observations[round(4*t)] = (t, fit.measure(mask))
    if not observations:
        raise ValueError("Keine stabilen Bildspuren. Die bisherige Fahrlinie bleibt erhalten.")
    K = np.median(focal, axis=0)
    KC = np.diag([512/job["size"][0], 288/job["size"][1], 1.])@K
    times, measurements = zip(*sorted(observations.values(), key=lambda row: row[0]))
    t = np.asarray(times)
    stations = np.interp(t, grid["t"], grid["s"])
    right = np.searchsorted(grid["t"], t)
    left = np.where(grid["t"][right] == t, right, right-1)
    valid = available[right] & available[left] & (shot[right] == shot[left]) & (stations <= arc[-1])
    ids = np.flatnonzero(valid)
    split = (np.diff(shot[right[ids]]) != 0) | (np.diff(t[ids]) > camera_path.MAX_INTERVAL) | (np.diff(stations[ids]) <= 0)
    # Bound the sparse system for long rides. Blend neighbouring solutions in a 12 s overlap.
    chunks = []
    for run in np.split(ids, np.flatnonzero(split)+1):
        while len(run) >= 12:
            if len(run) <= 1200:
                chunks.append(run)
                break
            chunks.append(run[:1152])
            run = run[1104:]
    states = np.zeros((len(t), 6))
    weight = np.zeros(len(t))
    stats = []
    for number, chunk in enumerate(chunks):
        progress("Kamerabahn", number+1, len(chunks))
        parts = [m for m in models if m[0][-1] >= t[chunk[0]] and m[0][0] <= t[chunk[-1]]]
        obs = tuple(map(np.stack, zip(*(measurements[j] for j in chunk))))
        result = fit.solve(road, t[chunk], stations[chunk], height, KC, obs, parts, horizon, vehicle)
        if result is None:
            continue
        state, _, _, report = result
        stats.append(report)
        w = np.minimum(np.arange(1, len(chunk)+1), np.arange(len(chunk), 0, -1)).clip(max=48)
        weight[chunk] += w
        states[chunk] += state*w[:, None]
    states /= np.maximum(weight[:, None], 1)
    C, R = road.poses(states, height)
    s, lateral, dh, yaw, pitch, roll = states.T
    deviation = abs(lateral-np.interp(s, road.arc, road.offset))
    ok = ((weight > 0) & (s >= 0) & (s <= arc[-1]) & (abs(s-stations) < 39)
          & (deviation <= 6) & (abs(dh) < .75) & (abs(yaw) < 35) & (abs(pitch) < 35) & (abs(roll) < 55))
    # A bad local fit must not turn a forward trajectory into a loop.
    for run in np.split(ids, np.flatnonzero(split)+1):
        ok[run] &= np.r_[True, np.diff(s[run]) > 0]
    rows = [dict(t=t[j], x=states[j], C=C[j], R=R[j]) for j in np.flatnonzero(ok)]
    if not rows:
        raise ValueError("Keine belastbare Kamerabahn. Die bisherige Fahrlinie bleibt erhalten.")
    if signature != camera_path.signature(out):
        raise ValueError("Das Projekt wurde während der Berechnung geändert.")
    summary = dict(frames=max(len(t), round((spans[-1][1]-spans[0][0])*4)),
                   firstFive=first_five, sections=stats)
    return camera_path.bind(out, data["route"], rows, height, K, job["size"], supported, summary)
