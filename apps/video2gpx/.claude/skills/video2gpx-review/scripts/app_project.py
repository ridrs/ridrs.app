# SPDX-License-Identifier: AGPL-3.0-or-later
"""Puts a headless video2gpx run into the Video2GPX app as a project, so the analysis can be checked visually there (Analyse stage,
map, frames, Atlas checklist).

    python app_project.py <id|video2gpx-runs/<id>|run dir> [--name NAME] [--new]

An app project is a folder in the app's data dir (src-tauri/src/projects.rs): app.json (the app's state), import/ (the video),
out/ (the pipeline's --out). This script
- clones the run's video into import/ and run/ into out/ (APFS clones: `cp -c`, no extra space; a plain copy where cloning fails),
  so the app never writes into video2gpx-runs and the run stays the reference of the review;
- writes app.json: name, video, probe (ffprobe), poster (one frame), search frame, start/end frame, intro end, the run's parameters as
  `last_run` (the app then shows "fertig" and can rerun with the same settings), the verdict, and with a Scenic job (scenic/job.json,
  wishlist mode) the `atlas` link with the job; the Atlas checklist is pre-filled from review/scenic-qc.json for this exact result
  (`qc.result` = SHA-256 of out/route_points.json, as src/atlas.ts resultSig);
- marks the project with `review` = {run, at}: a later call for the same run dir updates that project (out/ and app.json are replaced,
  the app's own additions such as anchors or incyclist options are kept) instead of adding a second one; `--new` forces a new one.

The app reads the project list when it starts or opens the project list; a running app shows a new project after "Projekte".
Only local folders are touched. V2G_APP_DATA overrides the data dir (default ~/Library/Application Support/org.video2gpx.app)."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from _lib import jload, run_dir  # noqa: E402

APP_DATA = Path(os.environ.get("V2G_APP_DATA") or Path.home() / "Library/Application Support/org.video2gpx.app")
PROJECTS = APP_DATA / "projects"


def slug(s: str) -> str:
    """as projects.rs slug(): ASCII alphanumerics lowercased, every other run one '-', at most 32 chars"""
    out = ""
    for c in s:
        if c.isascii() and c.isalnum():
            out += c.lower()
        elif not out.endswith("-"):
            out += "-"
    t = out.strip("-")[:32]
    return t or "projekt"


def now_ms() -> int:
    return int(time.time() * 1000)


def clone(src: Path, dst: Path) -> None:
    """APFS clone (copy-on-write) of a file or folder; falls back to a plain copy"""
    if dst.exists() or dst.is_symlink():
        shutil.rmtree(dst) if dst.is_dir() and not dst.is_symlink() else dst.unlink()
    dst.parent.mkdir(parents=True, exist_ok=True)
    args = ["cp", "-cR" if src.is_dir() else "-c", str(src), str(dst)]
    if subprocess.run(args, capture_output=True).returncode != 0:
        (shutil.copytree if src.is_dir() else shutil.copy2)(src, dst)


def probe(video: Path) -> dict:
    r = subprocess.run(["ffprobe", "-v", "error", "-show_format", "-show_streams", "-of", "json", str(video)], capture_output=True, text=True)
    j = json.loads(r.stdout or "{}")
    vs = next((s for s in j.get("streams", []) if s.get("codec_type") == "video"), {})
    fmt = j.get("format", {})
    dur = fmt.get("duration") or vs.get("duration")
    transfer = (vs.get("color_transfer") or "").lower()
    return dict(path=str(video), title=video.stem, duration=float(dur) if dur else None, codec=vs.get("codec_name"),
                width=vs.get("width"), height=vs.get("height"), hdr=transfer in ("smpte2084", "arib-std-b67"),
                container=fmt.get("format_name"), creation_time=(fmt.get("tags") or {}).get("creation_time"),
                bytes=int(fmt.get("size") or video.stat().st_size), ext=video.suffix.lstrip(".") or None, pix_fmt=vs.get("pix_fmt"))


def poster(video: Path, t: float, dst: Path) -> bool:
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{max(t, 0):.2f}", "-i", str(video), "-frames:v", "1", "-vf", "scale=640:-2",
                        "-q:v", "4", str(dst)], capture_output=True)
    return r.returncode == 0 and dst.exists()


def box(b) -> list | None:
    """S,W,N,E list from the pipeline's dict / list / string forms"""
    if b is None:
        return None
    if isinstance(b, dict):
        return [b["south"], b["west"], b["north"], b["east"]]
    if isinstance(b, str):
        b = [float(x) for x in b.split(",")]
    return [float(x) for x in b][:4]


def find_existing(rd: Path) -> Path | None:
    if not PROJECTS.is_dir():
        return None
    for d in PROJECTS.iterdir():
        try:
            a = json.loads((d / "app.json").read_text())
        except (OSError, ValueError):
            continue
        if (a.get("review") or {}).get("run") == str(rd):
            return d
    return None


def span(points: list[dict], intro_end: float | None) -> tuple[float | None, float | None]:
    """first and last second with a decoded position after the intro (the default span of the Atlas checklist)"""
    ok = [p["t"] for p in points if not p.get("extrapolated") and (intro_end is None or p["t"] >= intro_end)]
    return (round(ok[0]), round(ok[-1])) if ok else (None, None)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("run")
    ap.add_argument("--name", help="project name (default: the video title)")
    ap.add_argument("--new", action="store_true", help="always add a new project, even if one was made from this run before")
    a = ap.parse_args()

    rd = run_dir(a.run)
    run = rd / "run"
    vid = rd.name
    pj = jload(run / "project.json")
    params = dict(pj.get("params") or {})
    if (run / "project.params.json").exists():
        params = {**jload(run / "project.params.json"), **params}
    video = Path(params["video"])
    if not video.exists():
        sys.exit(f"video missing: {video}")
    job = jload(rd / "scenic" / "job.json") if (rd / "scenic" / "job.json").exists() else None
    info = rd / "source" / f"{vid}.info.json"
    title = a.name or (job or {}).get("title") or (jload(info).get("title") if info.exists() else None) or vid

    old = None if a.new else find_existing(rd)
    if old is not None:
        pid, pdir = old.name, old
        app = json.loads((old / "app.json").read_text())
    else:
        PROJECTS.mkdir(parents=True, exist_ok=True)
        pid = f"{slug(title)}-{now_ms()}"
        pdir = PROJECTS / pid
        app = {"id": pid, "created": now_ms()}
    (pdir / "import").mkdir(parents=True, exist_ok=True)

    vdst = pdir / "import" / video.name
    clone(video, vdst)
    clone(run, pdir / "out")
    rp_text = (pdir / "out" / "route_points.json").read_text()
    rp = json.loads(rp_text)
    intro_end = (rp.get("cuts") or {}).get("intro_end")
    intro_user = params.get("intro_end")

    pr = probe(vdst)
    t0, t1 = span(rp.get("points") or [], intro_end)
    has_poster = poster(vdst, (t0 or 0) + 5, pdir / "poster.jpg")

    run_saved = dict(video=str(vdst), bbox=box(params.get("bbox")), pbf=params.get("pbf"), vehicle=params.get("vehicle") or "auto",
                     offset_m=params.get("offset_m"), start_time=params.get("start_time"), decoys=int(params.get("decoys") or 0),
                     start_bbox=box(params.get("start_bbox")), end_bbox=box(params.get("end_bbox")), hint=params.get("hint"),
                     hint_buffer_m=params.get("hint_buffer_m") if params.get("hint") else None, hint_fallback=params.get("hint_fallback") or "auto",
                     bike_paths=params.get("bike_paths"), align_mode=params.get("align_mode") or "posterior", anchors=params.get("anchors"),
                     intro_end=intro_user)
    app.update(name=title, video=str(vdst), probe=pr, poster=str(pdir / "poster.jpg") if has_poster else None,
               bbox=run_saved["bbox"], start_frame=run_saved["start_bbox"], end_frame=run_saved["end_bbox"], vehicle=run_saved["vehicle"],
               pbf=run_saved["pbf"], intro_end=intro_user, last_run=run_saved, verdict=rp.get("verdict"), suggested=True,
               review={"run": str(rd), "at": now_ms(), "pipeline_hash": pj.get("pipeline_hash") or pj.get("code_hash")})
    if job is not None:
        atlas = dict(base=(job.get("scenic") or job.get("atlas") or {}).get("base") or "https://ridrs.app/scenic", video_id=job.get("video_id") or vid)
        atlas_job = {k: job.get(k) for k in ("video_id", "url", "title", "channel", "duration_s", "fps", "country", "vehicle", "route_gpx",
                                             "route_level", "bbox", "start_bbox", "end_bbox")}
        atlas_job["atlas"] = dict(base=atlas["base"], video_id=atlas["video_id"])
        qc = None
        sq_p = rd / "review" / "scenic-qc.json"
        if sq_p.exists():
            sq = jload(sq_p)
            v = sq.get("viewed") or {}
            qc = dict(result=hashlib.sha256(rp_text.encode()).hexdigest(), t_start=sq.get("t_start", t0), t_end=sq.get("t_end", t1),
                      overrides={}, cuts_checked=sq.get("cuts_checked") or [], viewed=dict(start=bool(v.get("start")), turn=bool(v.get("turn")),
                      end=bool(v.get("end"))), note=sq.get("note") or "")
        app["atlas"] = dict(atlas, job=atlas_job, qc=qc, written=(app.get("atlas") or {}).get("written"))
    app["updated"] = now_ms()
    events = run.parent / "progress.jsonl"
    if events.exists():
        clone(events, pdir / "events.jsonl")
    tmp = pdir / "app.json.tmp"
    tmp.write_text(json.dumps(app, indent=2, ensure_ascii=False))
    tmp.replace(pdir / "app.json")
    print(json.dumps(dict(project=pid, dir=str(pdir), updated=old is not None, name=title, verdict=app.get("verdict"),
                          atlas=job is not None, qc_prefilled=bool((app.get("atlas") or {}).get("qc"))), ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
