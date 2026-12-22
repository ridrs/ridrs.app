# SPDX-License-Identifier: AGPL-3.0-or-later
"""The laser terrace as the source of the ride's heights. The end to end cases are the terrace scenarios."""
import json

import numpy as np

from rsm.pipeline import dem, export, height_decisions as H, lidar, terrace as T
from terrace_road import calculate

X = np.arange(0, 2000, 5.)


def bump(height, sigma):
    return height * np.exp(-.5 * ((X - 1000) / sigma)**2)


def test_short_real_ramps_survive_laser_noise():
    noise = np.random.default_rng(1).normal(0, .1, len(X))
    z, used = T.profile(100 + bump(4, 60) + noise, np.full(len(X), 100.))
    assert used.all()
    assert z[200] - 100 > .8 * 4


def test_gap_takes_shape_but_not_level_from_the_other_profile():
    truth = 100 + .05 * X
    level = truth.copy()
    level[(X > 800) & (X < 1200)] = np.nan
    base = truth + 6 + .004 * X
    z, used = T.profile(level, base)
    assert not used[200] and used[150]
    np.testing.assert_allclose(z, truth, atol=.1)


def test_open_end_keeps_the_offset_of_the_last_measured_run():
    truth = 100 + .05 * X
    level = np.where(X < 1000, truth, np.nan)
    z, _ = T.profile(level, truth - 7)
    np.testing.assert_allclose(z, truth, atol=.05)


def test_other_levels_and_fragments_are_not_the_road():
    level = 100 + .05 * X
    level[100:112] -= 9
    level[200:220] = np.nan
    level[208:211] = 90
    used = np.isfinite(T.plausible(level, 100 + .05 * X))
    assert not used[100:112].any() and not used[200:220].any()
    assert used[:100].all() and used[220:].all()


def test_no_terrace_returns_the_regular_profile_itself():
    base = 100 + .05 * X
    z, used = T.profile(np.full(len(X), np.nan), base)
    assert z is base and not used.any()


def test_hairpin_arm_limits_the_scan_but_a_second_pass_does_not():
    x = np.arange(0, 200, 5.)
    arms = np.r_[np.column_stack((x, 0 * x)), np.column_stack((x[::-1], 0 * x + 6))]
    back = np.r_[np.column_stack((x, 0 * x)), np.column_stack((x[::-1], 0 * x))]
    for xy, limited in ((arms, True), (back, False)):
        lat, lon = 40 + xy[:, 1] / 111_320, 14 + xy[:, 0] / (111_320 * np.cos(np.radians(40)))
        nx, ny, _ = dem.corridor_normals(lat, lon, smooth_m=15.)
        room = T.limits(lat, lon, np.column_stack((nx, ny)))
        assert (room[20].min() < 3.5) == limited


def _flat(tmp_path, monkeypatch, height=72.):
    folder = tmp_path / lidar.NAME
    folder.mkdir()
    np.savez(folder / "tiles.npz", bounds=[[13.99, 39.99, 14.01, 40.01, .00002, .00002]], tile0=np.full((1000, 1000), height))
    monkeypatch.setattr(dem.Dem, "sample", lambda self, lat, lon: np.full_like(lat, 80.))
    s = np.arange(101) * 5.
    return 40 + s / 111_320, np.full(len(s), 14.), s, np.zeros(len(s), bool)


def test_diagnostics_attribute_the_measured_stations(tmp_path, monkeypatch):
    lat, lon, s, no = _flat(tmp_path, monkeypatch)
    bridge = (s >= 200) & (s <= 250)
    diag = {}
    z, _, st = export.corrected_elevation(tmp_path, lat, lon, s, no, bridge, diag=diag)
    d = json.loads(json.dumps(export.elevation_diag(diag, z, st)))
    np.testing.assert_allclose(z, 72, atol=.05)
    assert d["strategy_share"]["terrace"] == st["terrace_share"] == 1 - np.mean((s >= 185) & (s <= 265)).round(3)
    assert "lidar" not in d["strategy_share"]
    assert np.isclose(sum(d["strategy_share"].values()), 1, atol=.002)
    assert st["sources_used"].count(lidar.NAME) == 1
    assert d["source_share"][lidar.NAME] == st["terrace_share"]


def test_an_author_decision_still_replaces_the_terrace(tmp_path, monkeypatch):
    lat, lon, s, no = _flat(tmp_path, monkeypatch)
    xy = np.column_stack((lat, lon))
    left, right = 40, 60
    z = np.full(right - left + 1, 72.)
    z[5:16] = 72.8
    record = dict(start=45, end=55, left=left, right=right, shape=H._key(xy, left, right),
                  first=np.rint(xy[left] * 1e7).astype(int).tolist(), kind="manual", z=z.tolist(),
                  draft=dict(mode="linear", points=[]))
    out, _, st = export.corrected_elevation(tmp_path, lat, lon, s, no, no, decisions={"a": record})
    assert st["review_saved"] == 1
    np.testing.assert_allclose(out[45:56], 72.8)
    np.testing.assert_allclose(out[:40], 72, atol=.05)


def test_regional_laser_model_without_a_road_axis():
    r = calculate(5, wander=2, source="de_he_dgm1")
    assert set(r["methods"]) == {"terrace"}
    np.testing.assert_allclose(r["z"], r["truth"], atol=.5)
