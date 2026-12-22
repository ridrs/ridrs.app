# SPDX-License-Identifier: AGPL-3.0-or-later
"""A distance-based road and its partial movie clock. No changes to the camera GPX."""
from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

import numpy as np
from pyproj import Transformer

from . import export, offset
from .common import jload
from .steps_d import ATTRIB, out_grid


def _json(obj):
    return json.dumps(obj, sort_keys=True, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()


def _hash(data):
    return hashlib.sha256(data).hexdigest()


def road(axis, xy, lane, crs, profile, edges):
    """Metres follow the serialized lane, including the unfilmed bends. Keep exact piece boundaries."""
    start, end = edges[0], edges[-1]
    if not (0 <= start < end <= axis[-1]) or np.any(np.diff(axis) <= 0):
        raise ValueError("Ungültiger Streckenbereich.")
    lo = max(0, np.searchsorted(axis, start, side="right") - 1)
    hi = np.searchsorted(axis, end) + 1
    steps = np.linalg.norm(np.diff(xy[lo:hi], axis=0), axis=1)
    if np.any(steps > 5):
        raise ValueError(f"Straße unterbrochen bei Achsenmeter {axis[lo + np.argmax(steps)]:.0f}. Verbindung prüfen oder Fahrt teilen.")
    grid = np.union1d(axis[(axis > start) & (axis < end)], edges)
    z = np.asarray(profile["z"], float)
    heights = profile["s0"] + profile["ds"] * np.arange(len(z))
    if len(z) < 2 or heights[0] > start or heights[-1] < end or not np.isfinite(z).all():
        raise ValueError("Höhenprofil deckt die Straße nicht ab.")
    h = np.interp(grid, heights, z).round(1)
    project = Transformer.from_crs(crs, 4326, always_xy=True)
    lon, lat = (np.round(v, 7) for v in project.transform(*(np.interp(grid, axis, p) for p in lane.T)))
    if not (np.all(np.abs(lat) <= 90) and np.all(np.abs(lon) <= 180)):
        raise ValueError("Ungültige Koordinaten der Fahrspur.")
    a, b = np.radians(lat), np.radians(lon)
    hav = np.sin(np.diff(a)/2)**2 + np.cos(a[:-1])*np.cos(a[1:])*np.sin(np.diff(b)/2)**2
    distance = np.r_[0., np.cumsum(12742017.6*np.arcsin(np.sqrt(hav)))]
    if np.any(np.diff(distance) > 5):
        raise ValueError("Sprung in der Fahrspur. Verbindung prüfen.")
    keep = np.r_[True, np.diff(distance) > 0]
    line = np.column_stack((distance.round(3), lon, lat, h, grid))
    credit = escape(ATTRIB + " · " + profile["attribution"])
    points = "".join(f'<trkpt lat="{y:.7f}" lon="{x:.7f}"><ele>{v:.1f}</ele></trkpt>\n'
                     for _, x, y, v, _ in line[keep])
    gpx = ('<?xml version="1.0" encoding="UTF-8"?>\n'
           '<gpx version="1.1" creator="video2gpx" xmlns="http://www.topografix.com/GPX/1/1">'
           f'<metadata><desc>{credit}</desc></metadata><trk><trkseg>\n{points}</trkseg></trk></gpx>\n')
    return line.tolist(), gpx.encode()


def _slow(t, m, excluded):
    # Only flag measured crawling, never auto-remove it. End at the start of sustained motion.
    start = fast = None
    for i, v in enumerate(np.diff(m)/np.diff(t)):
        if excluded[i]:
            end = i
        elif v < 1:
            if start is None:
                start = i
            fast = None
            continue
        elif v > 1.5:
            if fast is None:
                fast = i
            if t[i+1] - t[fast] < 2:
                continue
            end = fast
        else:
            fast = None
            continue
        if start is not None and t[end] - t[start] >= 5 and m[end] > m[start]:
            yield start, end
        start = fast = None
    end = fast if fast is not None else len(t)-1
    if start is not None and t[end]-t[start] >= 5 and m[end] > m[start]:
        yield start, end


def timeline(times, metres, cuts, holds, slow, uncertain=None):
    """Classify edges, not points. A stopped clock and a cut can share the same boundary."""
    t, m = np.asarray(times, float), np.asarray(metres, float)
    if len(t) < 2 or not np.isfinite(t+m).all() or np.any(np.diff(t) <= 0) or np.any(np.diff(m) < -.1):
        raise ValueError("Rücksprung oder ungültige Zuordnung. Strecke prüfen oder teilen.")
    m = np.maximum.accumulate(m).round(3)
    labels = np.full(len(t)-1, "video", dtype=object)
    events = []

    def annotate(i, j, reason, **info):
        events.append(dict(reason=reason, t0=float(t[i]), t1=float(t[j]),
                           from_m=float(m[i]), to_m=float(m[j]), **info))

    for shot, boundary in cuts:
        # The detector locates the last possible pre-cut frame. The first new
        # model sample can be later. Do not interpolate through either edge.
        i = max(0, np.searchsorted(t, min(shot, boundary))-1)
        j = min(len(t)-1, np.searchsorted(t, max(shot, boundary)))
        if j <= i:
            continue
        labels[i:j] = "cut"
        annotate(i, j, "cut", shot_s=shot, model_s=boundary)
    for begin, end, reason in holds:
        i, j = np.searchsorted(t, [begin, end])
        j = min(j, len(t)-1)
        if i >= j:
            continue
        if np.any(labels[i:j] == "cut") or m[j]-m[i] > .5:
            raise ValueError(f"Stillstand mit Ortswechsel bei {begin:.2f} s prüfen.")
        m[i:j+1] = m[i]
        labels[i:j] = "hold"
        annotate(i, j, reason)
    unmarked = (np.diff(m) > 70*np.diff(t)) & (labels == "video")
    if unmarked.any():
        raise ValueError(f"Ungeklärter Sprung bei {t[np.argmax(unmarked)]:.2f} s. Schnitt prüfen.")
    excluded = labels != "video"
    if uncertain is not None:
        excluded |= uncertain[1:] | uncertain[:-1]
    candidates = set()
    for i, j in _slow(t, m, excluded):
        candidates.add(float(t[i]))
        omit = t[i] in slow
        if omit:
            labels[i:j] = "slow"
        annotate(i, j, "slow", omit=omit)
    if not set(slow).issubset(candidates):
        raise ValueError("Langsamfahrt hat sich geändert. Erneut prüfen.")
    # Keep both sides of zero-distance discontinuities. Never emit an empty segment.
    parts = []
    borders = np.r_[0, np.flatnonzero(labels[1:] != labels[:-1])+1, len(labels)]
    for i, j in zip(borders, borders[1:]):
        if m[j] <= m[i]:
            continue
        segment = dict(from_m=float(m[i]), to_m=float(m[j]))
        if labels[i] == "video":
            keep = np.r_[True, np.diff(m[i:j+1]) > 0]
            anchors = np.column_stack((m[i:j+1], t[i:j+1]))[keep].tolist()
            parts.append(dict(**segment, kind="video", anchors=anchors))
        elif labels[i] == "hold":
            raise ValueError("Weg während eines Halts prüfen.")
        else:
            parts.append(dict(**segment, kind="road", reason=labels[i]))
    if not any(p["kind"] == "video" for p in parts):
        raise ValueError("Kein fahrbares Filmstück im Bereich.")
    return parts, sorted(events, key=lambda x: x["t0"])


def archive(dest, files, metadata):
    """Publish only a complete ZIP. Same inputs give the same bytes across runs."""
    if dest.suffix.lower() != ".zip":
        raise ValueError("Als ZIP-Datei speichern.")
    info = {name: dict(sha256=_hash(data), bytes=len(data)) for name, data in files.items()}
    manifest = _json(dict(metadata, files=info, format="ridrs-scenic-export", version=1))
    with tempfile.NamedTemporaryFile(dir=dest.parent, delete=False) as tmp:
        path = Path(tmp.name)
    try:
        with zipfile.ZipFile(path, "w") as z:
            for name, data in sorted({**files, "manifest.json": manifest}.items()):
                entry = zipfile.ZipInfo(name)
                entry.create_system = 3
                z.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED)
        os.replace(path, dest)
    finally:
        path.unlink(missing_ok=True)


def boundaries(out, rp, start, end, grid=None):
    """Use matched cut spans once, also accept manual cut times without a model break."""
    plan = rp.get("cuts") or {}
    spans = jload(out/"refine"/"summary.json").get("cut_spans", [])
    pairs = [(float(s[2] if len(s) > 2 else s[1]), float(s[1])) for s in spans]
    for b in plan.get("breaks", []):
        if not any(abs(b-y) < .001 for _, y in pairs):
            pairs.append((b, b))
    for t in plan.get("times", []):
        if not any(abs(t-x) < .001 or min(x, y) <= t <= max(x, y) for x, y in pairs):
            pairs.append((t, t))
    if grid is not None:
        check_trim(grid, pairs, start, end)
    cuts = [(x, y) for x, y in pairs if start < x < end]
    holds = [(max(start, h["t0"]), min(end, h["t1"]), h.get("kind", "stop"))
             for h in rp.get("standstills", []) if h["t1"] > start and h["t0"] < end]
    return cuts, holds


def sources(out, events):
    """The refined timeline owns the positions. Raw detector reports add provenance only."""
    rotation = out/"rotation"
    raw = jload(rotation/"cuts.json").get("cuts", []) if (rotation/"cuts.json").exists() else []
    stops = jload(rotation/"standstill.json").get("spans", []) if (rotation/"standstill.json").exists() else []
    for event in events:
        if event["reason"] == "cut":
            cut = next((c for c in raw if abs(c["t"]-event["shot_s"]) < .001), {})
            manual = cut.get("kind") == "user" or "user" in cut.get("cues", [])
            event["source"] = "manual" if manual else "automatic"
            event["position_change"] = event["to_m"] > event["from_m"]
        elif event["reason"] == "stop":
            measured = any(a <= event["t0"] and b >= event["t1"] for a, b in stops)
            event["source"] = "standstill" if measured else "model"


def check_trim(t, cuts, start, end):
    """A fractional trim in the jump would invent a camera position."""
    for shot, boundary in cuts:
        i = np.searchsorted(t, min(shot, boundary))-1
        j = np.searchsorted(t, max(shot, boundary))
        if i >= 0 and j < len(t) and any(t[i]+1e-7 < v < t[j]-1e-7 for v in (start, end)):
            raise ValueError(f"Zuschnitt liegt im Schnitt bei {shot:.3f} s. Grenze vor oder nach dem Sprung wählen.")


def _check_sync(sync, request, project, rp, profile):
    if sync["video_id"] != request["video_id"] or sync["pipeline_hash"] != project["pipeline_hash"]:
        raise ValueError("Scenic-Datei gehört zu einem anderen Ergebnis.")
    checks = sync["qc"]["checks"]
    if not checks or any(not c["ok"] and c.get("blocking", True) and
                         not (c.get("overridden") and (c.get("note") or "").strip()) for c in checks):
        raise ValueError("Scenic-Prüfliste unvollständig.")
    a, b = request["start"], request["end"]
    points = [p for p in (rp.get("gpx_points") or rp["points"]) if a <= p["t"] <= b and not p["extrapolated"]]
    if (sync["t_start"], sync["t_end"]) != (a, b) or len(points) < 2 or len(points) > 144_001:
        raise ValueError("Zuschnitt für Scenic prüfen.")
    coords = [[p["lon"], p["lat"]] for p in points]
    z = np.interp([p["arc_m"] for p in points], profile["s0"] + profile["ds"]*np.arange(len(profile["z"])), profile["z"])
    if (sync["t"] != [p["t"] for p in points] or
            not np.allclose(sync["c"], coords, rtol=0, atol=.00000051) or
            not np.allclose(sync["e"], z, rtol=0, atol=.051)):
        raise ValueError("Scenic-Zeiten, Koordinaten oder Höhen haben sich geändert.")


def run(out: Path, dem: Path, request: dict, dest: Path | None = None):
    vid = request["video_id"]
    if not re.fullmatch(r"[\w-]{11}|vg-[a-z0-9-]{1,80}", vid, re.ASCII):
        raise ValueError("Ungültige Video-ID.")
    raw = (out/"route_points.json").read_bytes()
    if request["result"] != _hash(raw):
        raise ValueError("Ergebnis geändert. Projekt erneut öffnen.")
    rp, project = json.loads(raw), jload(out/"project.json")
    profile = export.current_profile(out, dem)
    if not profile:
        raise ValueError("Höhenprofil fehlt oder ist veraltet. Unter Höhe neu berechnen.")
    a, b = float(request["start"]), float(request["end"])
    pts = [p for p in rp["points"] if not p["extrapolated"]]
    if not pts or rp["verdict"] == "no_route" or not pts[0]["t"] <= a < b <= pts[-1]["t"]:
        raise ValueError("Zuschnitt außerhalb der erkannten Fahrt.")
    with np.load(out/"refine"/"result.npz") as r:
        g = out_grid(r)
        cuts, holds = boundaries(out, rp, a, b, g["t"])
        t = np.union1d(g["t"][(g["t"] > a) & (g["t"] < b)], [a, b, *(v for h in holds for v in h[:2])])
        s = np.interp(t, g["t"], g["s"])
        # A sub-second standstill edge belongs to the plateau. Interpolating
        # across the first or last moving pair would shift the piece boundary.
        for begin, end, _ in holds:
            inside = g["s"][(g["t"] >= begin) & (g["t"] <= end)]
            if len(inside) and np.ptp(inside) <= .1:
                s[(t >= begin) & (t <= end)] = np.median(inside)
        if np.min(np.diff(s)) < -.1:
            raise ValueError(f"Rücksprung bei {t[np.argmin(np.diff(s))]:.2f} s. Verbindung prüfen oder Fahrt teilen.")
        s = np.maximum.accumulate(s)
        unknown = np.interp(t, g["t"], g["in_gap"] | g["extrap"]) > 0
        eff = project["effective"]
        lane = offset.driving_line(r["xy"], eff["offset_m"], eff["traffic_side"], r["oneway"])[0]
        endpoints = {0, len(t)-1}
        for shot, boundary in cuts:
            endpoints.update([max(0, np.searchsorted(t, min(shot, boundary))-1),
                              min(len(t)-1, np.searchsorted(t, max(shot, boundary)))])
        for begin, end, _ in holds:
            endpoints.update(np.searchsorted(t, [begin, end]))
        line, gpx = road(r["sg"], r["xy"], lane, str(r["crs"]), profile, s[sorted(endpoints)])
    metres = np.interp(s, [p[4] for p in line], [p[0] for p in line])
    segments, events = timeline(t, metres, cuts, holds, request.get("slow", []), unknown)
    sources(out, events)
    playback = dict(format="ridrs-video-playback", version=1, video_id=vid, length_m=line[-1][0], segments=segments)
    files = {"road.gpx": gpx, "playback.json": _json(playback)}
    duration = float(request["duration"])
    if not b <= duration + .05 or not np.isfinite(duration):
        raise ValueError("Video kürzer als der Zuschnitt.")
    revision = _hash(_json([request["result"], a, b, duration, profile["revision"], events,
                            _hash(gpx), _hash(files["playback.json"])]))
    if dest is None:
        return dict(revision=revision, events=events, uncertain_samples=int(unknown.sum()),
                    playback=playback, line=[p[:4] for p in line])
    if request.get("approved") != revision:
        raise ValueError("Strecke geändert oder ungeprüft. Vorschau erneut bestätigen.")
    sync = request["payload"]
    _check_sync(sync, request, project, rp, profile)
    data = _json(sync)
    if len(data) > 8_000_000:
        raise ValueError("Scenic-Datei zu groß. Fahrt teilen.")
    files[f"{vid}.scenic.json"] = data
    archive(dest, files, dict(video_id=vid, revision=revision, result_sha256=request["result"],
                              pipeline_hash=profile["pipeline_hash"], time_base="original_seconds",
                              duration_s=request["duration"], elevation_revision=profile["revision"]))
    return dict(path=str(dest), bytes=dest.stat().st_size, revision=revision)
