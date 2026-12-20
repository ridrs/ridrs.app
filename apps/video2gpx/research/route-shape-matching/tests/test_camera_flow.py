# SPDX-License-Identifier: AGPL-3.0-or-later
import numpy as np
import pytest
from scipy.spatial.transform import Rotation
from rsm.pipeline import camera_flow as flow, camera_frames as frames


def example():
    rng = np.random.default_rng(128)
    K = np.array([[535., 0, 320], [0, 550., 180], [0, 0, 1]])
    R = Rotation.from_rotvec([.01, -.075, .018]).as_matrix()
    d = np.array([.18, -.07, 2.])
    X = rng.uniform([-3., -2., 7.], [3., 2., 24.], (550, 3))
    pts = np.stack([frames.project(K, X, np.zeros(3), np.eye(3)), frames.project(K, X, d, R)])
    return K, R, d, pts


def test_recover_motion_despite_traffic_and_exclude_control_tiles():
    K, R, d, pts = example()
    pts[1, :80] += [22., -7.]
    pts[1, frames.control_tiles(K, pts[0])] += [15., 8.]
    rot, direction = flow.motion(K, pts)
    assert rot == pytest.approx(R, abs=.001)
    assert direction == pytest.approx(d/np.linalg.norm(d), abs=.003)


def test_no_motion_from_pure_rotation_or_textureless_images():
    K, R, d, pts = example()
    assert flow.motion(K, pts[:, :5]) is None
    assert flow.motion(K, pts[[0, 0]]) is None
    rotated = flow.rays(K, pts[0])@R.T@K.T
    pts[1] = rotated[:, :2]/rotated[:, 2:]
    assert flow.motion(K, pts) is None


def test_depth_links_recover_step_ratio_in_shared_image():
    rng = np.random.default_rng(42)
    K, _, _, _ = example()
    X = rng.uniform([-3., -2., 9.], [3., 2., 18.], (1000, 3))
    pts = np.stack([frames.project(K, X, [0, 0, z], np.eye(3)) for z in [0., 2., 4.2]])
    left, right = [flow.depth_links(K, pts[i:i+2], np.eye(3), np.array([0., 0., 1.])) for i in [0, 1]]
    assert np.exp(flow.ratio(left, right)) == pytest.approx(1.1, abs=.001)
    assert np.isnan(flow.ratio(None, right))


def test_turns_recover_metric_poses_with_biased_station_and_a_missing_pair():
    arc = np.arange(0., 200.01, .5)
    def curve(s):
        return np.column_stack((40*np.sin(s/40), s*0, -40*np.cos(s/40)))
    t = np.arange(60)/4
    s = t*8+20
    C = curve(s)
    B = np.array([[-np.sin(v/40), 0., np.cos(v/40), 0., -1., 0., np.cos(v/40), 0., np.sin(v/40)]
                  for v in s]).reshape(-1, 3, 3)
    Q = B[1:].transpose(0, 2, 1)@B[:-1]
    d = (B[:-1].transpose(0, 2, 1)@flow.unit(np.diff(C, axis=0))[:, :, None])[:, :, 0]
    d[12] = np.nan
    station, pos, rotation, ok = flow.align(t, s+2*np.sin(t), arc, curve(arc), 1.5, Q, d, np.zeros(len(Q)-1))
    assert not ok[12] and ok.sum() == len(d)-1
    assert np.median(abs(station-s)) < .4
    assert np.allclose(pos[:, 1], 1.5, atol=.02)
    assert np.allclose(np.linalg.det(rotation), 1.)
    assert np.median(np.linalg.norm(pos-(C+[0, 1.5, 0]), axis=1)) < .4
    assert flow.align(t, s, arc, curve(arc), 1.5, Q, d*np.nan, np.zeros(len(Q)-1)) is None
