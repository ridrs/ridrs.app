# SPDX-License-Identifier: AGPL-3.0-or-later
import json
import xml.etree.ElementTree as ET

import numpy as np
import pytest

from rsm.pipeline import camera_path as cam, export, world_landscape as world
from test_pipeline import _fake_export_run


@pytest.fixture
def run(tmp_path, monkeypatch):
    monkeypatch.setattr(cam, "CACHE", tmp_path/"cache")
    _fake_export_run(tmp_path)
    lat, lon = export.path_lonlat(tmp_path)
    x, n = world.to_metres(lat, lon, lat[0], lon[0])
    route = np.column_stack((world.haversine_arc(lat, lon), x, -n))
    data = dict(route=route.tolist(), road=[[110., 1., 3., 0., 0]]*len(route))
    times = np.arange(5., 9.01, .25)
    rows = [dict(t=t, C=[8*t+1, 100., 1.5], R=np.eye(3).tolist(), x=[8*t+1, 0, .1, 0, 0, 0]) for t in times]
    frames = [dict(t=r["t"], C=r["C"], K=[[410, 0, 320], [0, 420, 180], [0, 0, 1]]) for r in rows]
    reg = dict(source="/x/Test Ride.mp4", size=[640, 360], blocks=[dict(frames=frames)])
    ref = dict(snapshot=dict(data=data), registration=reg)
    return tmp_path, ref, rows, lat, lon


def test_the_same_path_drives_gpx_and_video(run):
    out, ref, rows, lat, lon = run
    cam.install(out, ref, rows, 1.4)
    track = world.video_track(out, ref["snapshot"]["data"], lat, lon, False)
    assert track["lens"] == [410, 420, 320, 180]
    assert track["poses"][4]["C"] == pytest.approx([49, 111.5, 1.5])
    assert track["poses"][4]["kind"] == "visual"
    assert track["poses"][4]["distance"] == pytest.approx(49, abs=.2)
    assert next(row for row in track["samples"] if row[0] == 6)[1] == pytest.approx(49, abs=.2)
    report = export.export(out, out/"ride.gpx", out/"ride.json", None)
    assert report["camera_points"] == 5
    pts = ET.parse(out/"ride.gpx").findall(".//{*}trkpt")
    x, n = world.to_metres(float(pts[3].get("lat")), float(pts[3].get("lon")), lat[0], lon[0])
    assert (x, n) == pytest.approx((49, -1.5), abs=.02)
    project = json.loads((out/"project.json").read_text())
    project["effective"]["offset_m"] += 1
    (out/"project.json").write_text(json.dumps(project))
    assert cam.load(out) is None


def test_reject_foreign_and_malformed_paths(run):
    out, ref, rows, *_ = run
    rows[3]["R"][1][1] = -1
    with pytest.raises(ValueError):
        cam.install(out, ref, rows, 1.4)
    rows[3]["R"] = np.eye(3).tolist()
    ref["snapshot"]["data"]["route"][1][1] += 10
    with pytest.raises(ValueError):
        cam.install(out, ref, rows, 1.4)


def test_no_interpolation_through_gaps_or_cuts(run, monkeypatch):
    out, ref, rows, lat, lon = run
    monkeypatch.setattr(export, "cut_plan", lambda _: {"times": [6.5]})
    del rows[11:14]
    cam.install(out, ref, rows, 1.4)
    poses = world.video_track(out, ref["snapshot"]["data"], lat, lon, False)["poses"]
    assert all(p["t"] <= 6 or p["t"] >= 7 for p in poses)
    assert len({p["block"] for p in poses}) == 3
    assert export.export(out, out/"ride.gpx", out/"ride.json", None)["camera_points"] == 4


def test_a_model_break_ends_support_but_smooth_braking_keeps_it():
    step = np.r_[np.linspace(1., .7, 25), np.full(14, .3)]
    frames = [dict(t=i/4, C=[x, 0., 0.]) for i, x in enumerate(np.r_[0., np.cumsum(step)])]
    assert list(cam.pieces(frames)) == [(0., 6.25), (6.5, 9.75)]


def test_saved_landscape_gets_current_poses_in_memory_only(run):
    out, ref, rows, *_ = run
    data = ref["snapshot"]["data"]
    saved = out/"landscape.json"
    saved.write_text(json.dumps(data))
    cam.install(out, ref, rows, 1.4)
    assert world.refresh_video(out, saved, False)["video"]["poses"]
    assert "video" not in json.loads(saved.read_text())
    data["route"][2][1] += 1
    saved.write_text(json.dumps(data))
    with pytest.raises(ValueError):
        world.refresh_video(out, saved, False)


def test_rejoin_the_route_smoothly_at_the_end_of_a_partial_path(run):
    out, ref, rows, *_ = run
    cam.install(out, ref, rows, 1.4)
    poses = cam.load(out)["poses"]
    assert poses[-1]["kind"] == "blend"
    assert poses[-1]["s"] == pytest.approx(72.)
    assert poses[-1]["z"] == pytest.approx(ref["snapshot"]["data"]["route"][14][2], abs=.1)
    # UTM east also has a north/south component in the viewer.
    route = np.array(ref["snapshot"]["data"]["route"])
    model = np.interp(68., np.arange(len(route))*5, route[:, 2])
    assert poses[-3]["z"] == pytest.approx((model+1.5)/2)


def test_automatic_fit_from_masked_local_reconstruction(run, monkeypatch):
    from rsm.pipeline import camera_auto as auto, camera_fit as fit
    out, ref, rows, lat, lon = run
    data = ref["snapshot"]["data"]
    road = fit.Road(data, np.arange(len(lat))*5)
    times = np.arange(5., 12., .25)
    state = np.zeros((len(times), 6))
    state[:, 0] = 8*times
    state[:, 1] = 1.
    C, R = road.poses(state, 1.5)
    K = np.array([[300., 0, 256], [0, 300, 144], [0, 0, 1]])
    masks = np.full((len(times), 288, 512), 2, np.uint8)
    for v in range(145, 288):
        w = (v-144)*2
        u = 256-round((v-144)/1.5)
        masks[:, v, max(0, u-w):min(512, u+w)] = 0
    block = out/"model.npz"
    np.savez(block, K=K, pts=times, times=times, C=C/7., R=R, masks=masks)
    monkeypatch.setattr(auto, "prepare", lambda *_: (out, {"size": [512, 288]}, [(5., 12.)], 1.5))
    monkeypatch.setattr(auto, "extract", lambda *_: block)
    progress = []
    result = auto.compute(out, data, False, lambda *args: progress.append(args))
    assert result["poses"] == len(times)
    assert [p[0] for p in progress] == ["Bildanalyse", "Kamerabahn"]
    track = world.video_track(out, data, lat, lon, False)
    assert track["automatic"]["sections"][0]["links"] == len(times)-1
    assert track["automatic"]["sections"][0]["road"] > 10
    assert track["poses"][12]["C"] == pytest.approx(C[12], abs=.2)
    assert track["poses"][12]["kind"] == "visual"
    monkeypatch.setattr(auto, "extract", lambda *_: None)
    with pytest.raises(ValueError, match="Bildspuren"):
        auto.compute(out, data, False)
    assert cam.load(out)["automatic"]["accepted"] == len(times)


def test_partial_automatic_fit_can_rejoin_when_station_correction_exceeds_fade(run):
    out, ref, rows, *_ = run
    for p in rows:
        p["x"][0] += 11
        p["C"][0] += 11
    cam.bind(out, ref["snapshot"]["data"]["route"], rows, 1.4, np.eye(3), [512, 288],
             [(5, 9)], dict(firstFive=True, frames=17))
    poses = cam.load(out)["poses"]
    assert np.all(np.diff([p["s"] for p in poses]) > 0)
    assert poses[-1]["s"] == pytest.approx(72)


def test_saved_gpx_keeps_project_clock_and_does_not_change_raw_route(run):
    out, ref, rows, *_ = run
    assert cam.project_gpx(out) is None
    cam.install(out, ref, rows, 1.4)
    point = dict(t=6., lat=44., lon=5., arc_m=48., confidence=.8, in_gap=False, extrapolated=False)
    (out/"route_points.json").write_text(json.dumps(dict(points=[point], verdict="confident")))
    result = cam.project_gpx(out)
    gpx = ET.fromstring(result["gpx"])
    pt = gpx.find(".//{*}trkpt")
    assert result["points"][0]["arc_m"] == pytest.approx(49)
    assert float(pt.get("lat")) == pytest.approx(result["points"][0]["lat"])
    assert pt.find("{*}time").text.endswith("00:00:06Z")
    assert not (out/"route.gpx").exists()
