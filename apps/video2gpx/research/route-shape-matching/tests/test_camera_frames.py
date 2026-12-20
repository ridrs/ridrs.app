# SPDX-License-Identifier: AGPL-3.0-or-later
import numpy as np
import pytest

from rsm.pipeline import camera_frames as frames

K = np.array([[480., 0, 320.], [0, 480., 180.], [0, 0, 1.]])


def scene():
    rng = np.random.default_rng(42)
    X = rng.uniform([-6, -3, 10], [6, 3, 32], (400, 3))
    ts = np.array([0., .049, .11, .16, .25])
    C = np.zeros((len(ts), 3))
    C[:, 2] = ts*8
    C[:, 0] = .08*np.sin(ts*4*np.pi)
    pts = (X-C[:, None])@K.T
    return ts, C, pts[:, :, :2]/pts[:, :, 2:]


def test_tracks_recover_intermediate_poses_on_the_actual_clock():
    ts, C, pts = scene()
    pts[2, ::16, 0] += 18
    model = frames.triangulate(K, C[[0, -1]], np.array([np.eye(3)]*2), pts)
    assert model is not None
    xyz, observed, control = model
    assert min(control.sum(), (~control).sum()) > 60
    pose = frames.locate(K, xyz, observed[2], control, np.array([0., 0., .88]), np.eye(3))
    assert pose is not None
    assert pose[0] == pytest.approx(C[2], abs=.004)
    assert pose[2] < .1


def test_reject_stationary_camera_and_unreliable_points():
    ts, C, pts = scene()
    assert frames.triangulate(K, C[[0, 0]], np.array([np.eye(3)]*2), pts) is None
    assert frames.triangulate(K, C[[0, -1]], np.array([np.eye(3)]*2), pts[:, :8]) is None


def test_output_keeps_all_source_frames_splits_cuts_and_classifies_local_estimates(tmp_path, monkeypatch):
    ts, C, pts = scene()
    monkeypatch.setattr(frames, "track_points", lambda *_: pts)
    poses = [dict(t=t, C=c, R=np.eye(3), kind=kind, block=block)
             for t, c, kind, block in [(0., C[0], "visual", 0), (.25, C[-1], "visual", 0),
                                       (.5, C[0], "blend", 1), (.75, C[-1], "visual", 1)]]
    times = np.r_[ts, .3, .49, ts+.5, .82]
    metrics = np.zeros(3, np.int64)
    stream = frames.reconstruct(((t, None) for t in times), {"poses": poses}, frames.Masks([]), K, metrics)
    report = frames.write_chunks(tmp_path, stream, 1., lambda *_: None)
    with np.load(tmp_path/report["chunks"][0]) as data:
        assert data["t"] == pytest.approx(times)
        assert np.all(data["status"][[5, 6, -1]] == frames.UNKNOWN)
        assert np.isnan(data["C"][5]).all()
        assert np.allclose(data["C"][:5], C, atol=.005)
        assert np.isfinite(data["p90"][1:4]).all()
        assert np.all(data["checks"][1:4] >= 12)
        assert np.all(data["t1"] - data["t0"] == .25)
    assert report["tracked"] == 3 and report["local"] == 3
    assert report["unmatched"] == 3
    assert metrics[0] == metrics[2] > metrics[1]


def test_masks_exclude_traffic_and_textureless_video_falls_back():
    rng = np.random.default_rng(42)
    image = rng.integers(0, 256, (360, 640), dtype=np.uint8)
    vehicle = np.full((288, 512), 13, dtype=np.uint8)
    assert frames.track_points([image]*4, [vehicle, None]) is None
    assert frames.track_points([image*0]*4, [None, None]) is None
    ts, C, _ = scene()
    a, b = [dict(C=c, R=np.eye(3), kind="visual") for c in C[[0, -1]]]
    result, points = frames.interval(K, a, b, list(zip(ts, [image*0]*5)), [None]*2)
    assert points is None
    assert np.all(result[3][1:-1] == frames.INTERPOLATED)
    assert result[1][:, 2] == pytest.approx(ts*8)


def test_control_tiles_veto_motion_that_only_fits_training_features():
    ts, C, pts = scene()
    X, uv, control = frames.triangulate(K, C[[0, -1]], np.array([np.eye(3)]*2), pts)
    uv[2, control] += 5.
    assert frames.locate(K, X, uv[2], control, C[2], np.eye(3)) is None


def test_reloading_checks_video_path_and_height_profile(tmp_path, monkeypatch):
    monkeypatch.setattr(frames.camera_path, "signature", lambda _: "matched")
    monkeypatch.setattr(frames.camera_path, "CACHE", tmp_path)
    track = dict(poses=[dict(t=0., C=[0, 1, 0])], size=[640, 360], lens=[480, 480, 320, 180])
    folder = frames.destination(tmp_path, track, True)
    folder.mkdir(parents=True)
    frames.jdump(folder/"index.json", dict(summary=dict(chunks=["00000.npz"])))
    np.savez(folder/"00000.npz", t=[.125], C=[[.1, 1., 0.]], R=[np.eye(3)], status=[frames.LOCAL],
             p90=[.4], block=[2])
    frames.attach(tmp_path, track, True)
    assert track.pop("frames")[0] == pytest.approx([.125, 2, .1, 1., 0., 0., 0., 0., 1., .4, 1])
    track["poses"][0]["C"][1] = 4
    frames.attach(tmp_path, track, True)
    assert "frames" not in track


def test_tail_requires_visible_landmarks_and_stops_before_a_cut(monkeypatch):
    ts, C, pts = scene()
    monkeypatch.setattr(frames, "track_points", lambda *_: pts)
    rng = np.random.default_rng(42)
    X = rng.uniform([-3., -2., 9.], [3., 2., 13.], (400, 3))
    tail = np.array([frames.project(K, X, [0, 0, 2+t*8], np.eye(3)) for t in (0., .02, .04)])
    monkeypatch.setattr(frames, "track_points", lambda images, _: tail if len(images) == 3 else pts)
    poses = [dict(t=t, C=c, R=np.eye(3), kind="visual", block=0) for t, c in [(0., C[0]), (.25, C[-1])]]
    stream = frames.reconstruct(((t, None) for t in np.r_[ts, .27, .29, .31]), {"poses": poses},
                                frames.Masks([]), K, tail_until=.3)
    result = np.concatenate([part[3] for part, _ in stream])
    assert result[-3:].tolist() == [frames.LOCAL, frames.LOCAL, frames.UNKNOWN]


def test_playback_includes_source_times_at_rounded_anchors(tmp_path, monkeypatch):
    monkeypatch.setattr(frames.camera_path, "signature", lambda _: "matched")
    monkeypatch.setattr(frames.camera_path, "CACHE", tmp_path)
    track = dict(poses=[dict(t=1.), dict(t=1.25)], size=[640, 360], lens=[480, 480, 320, 180],
                 samples=[[1., 0, 3], [1.25, 2, 3]])
    folder = frames.destination(tmp_path, track, True)
    folder.mkdir(parents=True)
    frames.jdump(folder/"index.json", dict(summary=dict(chunks=["00000.npz"])))
    np.savez(folder/"00000.npz", t=[.996, 1.251], C=np.zeros((2, 3)), R=[np.eye(3)]*2,
             status=[frames.INTERPOLATED, frames.ANCHOR], p90=[np.nan]*2, block=[1, 1])
    frames.attach(tmp_path, track, True)
    assert track["samples"] == [[.996, 0, 3], [1., 0, 3], [1.25, 2, 3], [1.251, 2, 3]]
