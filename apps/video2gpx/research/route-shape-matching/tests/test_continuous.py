# SPDX-License-Identifier: AGPL-3.0-or-later
import hashlib
import json
import zipfile
import xml.etree.ElementTree as ET

import numpy as np
import pytest

from rsm.pipeline import continuous as c


def test_hold_before_cut():
    segments, events = c.timeline([0, 1, 2, 3, 4, 5], [0, 10, 10, 10, 138, 148],
                                  [(3.05, 3.2)], [(1, 3, "stop")], [])
    assert [s["kind"] for s in segments] == ["video", "road", "video"]
    assert segments[0]["anchors"][-1] == [10, 1]
    assert segments[1] == dict(kind="road", from_m=10, to_m=138, reason="cut")
    assert segments[2]["anchors"][0] == [138, 4]
    assert [e["reason"] for e in events] == ["stop", "cut"]


def test_stationary_and_same_place_cut():
    for cuts, holds in [([], [(1, 2, "stop")]), ([(1.5, 1.6)], [])]:
        parts, _ = c.timeline([0, 1, 2, 3], [0, 10, 10, 20], cuts, holds, [])
        assert [p["kind"] for p in parts] == ["video", "video"]
        assert parts[0]["anchors"][-1] == [10, 1]
        assert parts[1]["anchors"][0] == [10, 2]


def test_uncertain_measurements_are_not_missing_video_and_slow_is_optional():
    t = np.arange(23)
    s = np.r_[0, np.linspace(10, 20, 21), 30]
    pieces, events = c.timeline(t, s, [], [], [])
    assert len(pieces) == 1
    assert events[0]["reason"] == "slow"
    pieces, _ = c.timeline(t, s, [], [], [1])
    assert pieces[1] == dict(kind="road", from_m=10, to_m=20, reason="slow")
    pieces, events = c.timeline(t, s, [], [], [], np.ones(len(t), dtype=bool))
    assert len(pieces) == 1 and not events


def test_source_and_trim(tmp_path):
    (tmp_path/"refine").mkdir()
    (tmp_path/"rotation").mkdir()
    (tmp_path/"refine/summary.json").write_text('{"cut_spans":[[1, 3.18, 3.05]]}')
    (tmp_path/"rotation/cuts.json").write_text('{"cuts":[{"t":3.05,"kind":"hard","cues":["user"]}]}')
    rp = dict(cuts=dict(breaks=[3.18], times=[.25, 3.05, 5.2]))
    cuts, _ = c.boundaries(tmp_path, rp, 1, 6)
    assert cuts == [(3.05, 3.18), (5.2, 5.2)]
    _, events = c.timeline([1, 2, 3, 4, 5, 6], [0, 10, 20, 120, 130, 130], cuts, [], [])
    c.sources(tmp_path, events)
    assert [e["source"] for e in events] == ["manual", "automatic"]
    for trim in [3.01, 3.15, 3.19]:
        with pytest.raises(ValueError, match="Zuschnitt"):
            c.check_trim(np.arange(0, 7, .2), cuts, trim, 6)
    c.check_trim(np.arange(0, 7, .2), cuts, 3.2, 5)


def test_reject_return_and_unmarked_jump():
    for s in ([0, 10, 5, 20], [0, 10, 130, 140]):
        with pytest.raises(ValueError):
            c.timeline([0, 1, 2, 3], s, [], [], [])


def test_road_preserves_bend_and_blocks_disconnected_path():
    xy = np.column_stack((500000 + np.arange(101), 4500000 + np.abs(np.arange(101)-50)))
    axis = np.arange(101)*np.sqrt(2)
    profile = dict(s0=0, ds=5, z=list(range(30)), attribution="A & B")
    line, gpx = c.road(axis, xy, xy, "EPSG:32633", profile, [0, 45.3, axis[-1]])
    assert 139 < line[-1][0] < 143
    doc = ET.fromstring(gpx)
    assert len(doc.findall(".//{*}trkseg")) == 1
    assert len(doc.findall(".//{*}ele")) == len(line)
    assert not doc.findall(".//{*}time")
    xy[55:] += 100
    with pytest.raises(ValueError):
        c.road(axis, xy, xy, "EPSG:32633", profile, [0, axis[-1]])


def test_package_is_reproducible(tmp_path):
    files = {"road.gpx": b"test", "playback.json": b"{}", "ABCDEFGHIJK.scenic.json": b"{}"}
    a, b = tmp_path/"a.zip", tmp_path/"b.zip"
    for path in [a, b]:
        c.archive(path, files, {"video_id": "ABCDEFGHIJK"})
    assert a.read_bytes() == b.read_bytes()
    with zipfile.ZipFile(a) as z:
        manifest = json.loads(z.read("manifest.json"))
        for name, data in files.items():
            assert manifest["files"][name]["sha256"] == hashlib.sha256(data).hexdigest()


def test_review_and_export_use_the_same_geometry_and_reject_stale_approval(tmp_path, monkeypatch):
    profile = dict(s0=0, ds=1, z=[10]*51, attribution="fixture", revision="v1", pipeline_hash="test")
    monkeypatch.setattr(c.export, "current_profile", lambda *_: profile)
    project = dict(effective=dict(offset_m=0, traffic_side="right"), pipeline_hash="test")
    (tmp_path/"project.json").write_text(json.dumps(project))
    refine = tmp_path/"refine"
    refine.mkdir()
    (refine/"summary.json").write_text('{"cut_spans":[[1, 2.2, 2.05]]}')
    axis = np.arange(51, dtype=float)
    xy = np.column_stack((500000 + axis, np.full(len(axis), 4500000)))
    t = np.arange(5)
    s = np.array([0, 10, 10, 40, 50])
    zero = np.zeros(len(t))
    np.savez(refine/"result.npz", sg=axis, xy=xy, crs="EPSG:32633", oneway=np.zeros(len(axis), bool),
             gx_hz=1, gx_t=t, gx_s=s, gx_s_sd=zero, gx_conf=1-zero, gx_extrap=zero, gx_in_gap=zero, gx_in_still=zero)
    points = [dict(t=i, extrapolated=False, lon=15+x/85000, lat=40.65, arc_m=x) for i, x in enumerate(s.tolist())]
    raw = json.dumps(dict(verdict="ok", points=points, cuts=dict(times=[2.05], breaks=[2.2]),
                          standstills=[dict(t0=1, t1=2)])).encode()
    (tmp_path/"route_points.json").write_bytes(raw)
    q = dict(video_id="ABCDEFGHIJK", start=0, end=4, duration=5, result=hashlib.sha256(raw).hexdigest())
    review = c.run(tmp_path, tmp_path, q)
    q.update(approved=review["revision"], payload=dict(video_id=q["video_id"], pipeline_hash="test",
             t_start=0, t_end=4, t=t.tolist(), c=[[p["lon"], p["lat"]] for p in points],
             e=[10]*5, cuts=[2.05], qc=dict(checks=[dict(ok=True)])))
    dest = tmp_path/"ride.zip"
    c.run(tmp_path, tmp_path, q, dest)
    with zipfile.ZipFile(dest) as z:
        assert json.loads(z.read("playback.json")) == review["playback"]
    saved = dest.read_bytes()
    profile["z"][25] += 1
    with pytest.raises(ValueError, match="erneut bestätigen"):
        c.run(tmp_path, tmp_path, q, dest)
    assert dest.read_bytes() == saved


def test_package_checks_dense_scenic_samples_against_gpx_grid():
    points = [dict(t=i/10, extrapolated=False, lon=15+i/1000000, lat=40.65, arc_m=i) for i in range(14401)]
    rp = dict(points=points[::10], gpx_points=points)
    payload = dict(video_id="ABCDEFGHIJK", pipeline_hash="test", t_start=0, t_end=1440,
                   t=[p["t"] for p in points], c=[[p["lon"], p["lat"]] for p in points],
                   e=[10]*len(points), qc=dict(checks=[dict(ok=True)]))
    args = (dict(video_id=payload["video_id"], start=0, end=1440), dict(pipeline_hash="test"), rp,
            dict(s0=0, ds=1, z=[10, 10]))
    c._check_sync(payload, *args)
    payload["c"][1][0] += .001
    with pytest.raises(ValueError, match="Koordinaten"):
        c._check_sync(payload, *args)
