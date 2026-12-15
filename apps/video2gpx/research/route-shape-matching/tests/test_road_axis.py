# SPDX-License-Identifier: AGPL-3.0-or-later
"""Synthetic axes. A comparison GPX is never an input to this stage."""
import numpy as np
from pyproj import Transformer
from rsm.pipeline import road_axis as A, demsrc, export


def road():
    x = 460000. + np.arange(201) * 5.
    return np.column_stack((x, np.full_like(x, 4500000.), 60 + (x - x[0]) * .04))


def install(dd, xyz, kind=1):
    p = dd / A.NAME
    p.mkdir(exist_ok=True)
    np.savez(p / "roads.npz", edges=np.stack((xyz[:-1], xyz[1:]), axis=1), kind=np.full(len(xyz)-1, kind))


def test_cache_change_and_coverage(tmp_path):
    xyz = road()
    lon, lat = Transformer.from_crs(25833, 4326, always_xy=True).transform(*xyz[:, :2].T)
    blocks = lambda: export.route_blocks(lat, lon, tmp_path)
    assert A.NAME not in blocks()
    install(tmp_path, xyz)
    before = blocks()
    assert A.NAME in before
    assert A.NAME not in demsrc.plan(lat+5, lon, tmp_path)["sources"]
    assert A.NAME not in demsrc.plan(lat, lon, tmp_path, names=["cop_flm"])["sources"]
    xyz[:, 2] += 1
    install(tmp_path, xyz)
    assert blocks() != before
    (tmp_path / A.NAME / "roads.npz").write_bytes(b"partial")
    assert A.NAME not in blocks()


def test_crossing_tunnel_reversed_and_gaps():
    xyz = road()
    xy = xyz[:, :2]
    overhead = xyz.copy()
    overhead[:, 2] += 35
    xyz[:, 1] += 2
    segs = np.stack((xyz[1:], xyz[:-1]), axis=1)
    upper = np.stack((overhead[:-1], overhead[1:]), axis=1)
    kind = np.full(len(segs), 3)
    tunnel = np.ones(len(xyz), bool)
    z = A.match(overhead[:, :2], np.concatenate([segs, upper]), np.r_[kind, kind*0+1], tunnel, ~tunnel)
    np.testing.assert_allclose(z[3:-3], xyz[3:-3, 2])
    assert np.isnan(A.match(xy+50, segs, kind, tunnel, ~tunnel)).all()
    assert np.isnan(A.match(xy, upper, kind*0+1, tunnel, ~tunnel)).all()
    z[40:44] = np.nan
    z[100:120] = 0
    z[150:153] += 24
    terrain = xyz[:, 2]+5
    output, direct, supported = A.combine(terrain, z, 5.)
    assert np.max(abs(np.diff(output))) <= .901
    assert np.allclose(output[15:30], xyz[15:30, 2], atol=.05)
    assert supported[42] and not supported[110]
    assert not direct[42] and not direct[110] and not direct[151]
    assert np.isfinite(output).all()
    np.testing.assert_array_equal(A.combine(terrain, z*np.nan, 5.)[0], terrain)


def test_axis_profile_diag_and_fallback(tmp_path, monkeypatch):
    from rsm.pipeline import dem as D
    xyz = road()
    lon, lat = Transformer.from_crs(25833, 4326, always_xy=True).transform(*xyz[:, :2].T)
    args = (tmp_path, lat, lon, np.arange(len(lat))*5., np.zeros(len(lat),bool), np.ones(len(lat),bool))
    monkeypatch.setattr(D.Dem, "sample", lambda self, lat, lon: np.full_like(lat, 80.))
    monkeypatch.setattr(D, "MULTI_SOURCE", False)
    base = export.corrected_elevation(*args)[0]
    assert np.allclose(base, 80)
    install(tmp_path, xyz, 2)
    d = {}
    z, _, st = export.corrected_elevation(*args, diag=d)
    assert np.allclose(z[10:-10], xyz[10:-10, 2], atol=.05)
    assert "Campania" in st["source"] and "CC BY 4.0" in st["attribution"]
    assert A.NAME in st["sources_used"]
    diag = export.elevation_diag(d, z, st)
    assert diag["sources"][-1]["sh"][50] == 1 and diag["sources"][0]["sh"][50] == 0
    assert diag["strategy_share"]["axis"] == 1
    np.testing.assert_array_equal(z, export.corrected_elevation(*args)[0])
    monkeypatch.setenv("RSM_DEM_SOURCES", "cop_flm")
    np.testing.assert_array_equal(base, export.corrected_elevation(*args)[0])


def test_short_false_deck_between_two_height_steps():
    z = road()[:, 2]
    bad = z.copy()
    bad[90:103] += 9
    out, direct, supported = A.combine(z + 7, bad, 5.)
    assert not direct[95] and supported[95]
    assert np.max(abs(out[20:-20] - z[20:-20])) < .1
