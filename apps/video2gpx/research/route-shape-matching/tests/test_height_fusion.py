# SPDX-License-Identifier: AGPL-3.0-or-later
"""Synthetic profiles exercise the same estimators and decisions as export."""
import numpy as np
from rsm.pipeline import height_fusion as F, lidar, road_axis as A, grade_evidence as V


def test_minority_and_missing_coverage():
    z = 50 + np.arange(120)*.2
    p = z[:, None] + np.array([-12., -4., 0., .1, 21.])
    rng = np.random.default_rng(42)
    p[:, [0,1,4]] += rng.normal(0, 4, (len(z),3))
    p[50:60] = np.nan
    center, weight = lidar.anchors(p)
    assert np.nanmedian(abs(center-z)) < .2
    assert np.all(np.isnan(center[50:60])) and not weight[50:60].any()
    assert np.median(weight) > .25


def test_shortcut_and_disconnected_parallel():
    x = np.arange(101)*5.
    route = np.column_stack((x, np.zeros(len(x))))
    road = np.column_stack((x, 13*np.sin(x/500*np.pi), 90-x*.03))
    branch = road.copy()
    branch[:,1] = 2.
    branch[:,2] += 18
    edges = np.concatenate([np.stack((v[1:],v[:-1]),axis=1) for v in (road,branch)])
    kinds = np.ones(len(edges))
    path = A.connected_path(route,edges,kinds,road[[0,-1],2])
    assert path is not None
    np.testing.assert_allclose(path[:,2], road[:,2], atol=.1)
    assert A.connected_path(route,edges[51:],kinds[51:],road[[0,-1],2]) is None


def test_bridge_requires_all_evidence():
    x = np.arange(100)*5.
    z = 61-.02*x
    deck = z + 5*np.exp(-((x-250)/30)**2)
    trust = np.ones(len(z))
    clear = np.zeros(len(z),bool)
    rail = np.full(len(z),np.nan)
    rail[50] = deck[50]
    warn = clear.copy()
    warn[50] = True
    for protected, signal, crossing in [(~clear,warn,rail),(clear,clear,rail),(clear,warn,rail*np.nan)]:
        out, used, flags = F.underpasses(deck,z,trust,protected,signal,crossing)
        np.testing.assert_equal(out,deck)
        assert not used.any()
    out, used, flags = F.underpasses(deck,z,trust,clear,warn,rail)
    assert used[50] and flags[50] and abs(out[50]-z[50])<1.
    assert out[0] == deck[0] and out[-1] == deck[-1]
    assert np.abs(np.diff(out)).max() <= .9


def test_camera_agreement_and_quality():
    road = np.array([2.,2.,2.,2.,.1])
    far = np.array([1.,-1.,1.,7.,.1])
    valid = np.array([1,1,0,1,1],bool)
    np.testing.assert_equal(V.direction(road, far, valid), [1,0,0,0,0])


def test_tile_seam_missing_and_revision(tmp_path):
    from pyproj import Transformer
    from rsm.pipeline import export
    folder = tmp_path/lidar.NAME
    folder.mkdir()
    lon = np.array([14.00009,14.0001,14.00011])
    lat = np.full(3,40.00005)
    xy = np.column_stack(Transformer.from_crs(4326,25833,always_xy=True).transform(lon,lat))
    bounds = [[14.,40.,14.0001,40.0001,.00002,.00002],[14.0001,40.,14.0002,40.0001,.00002,.00002]]
    def install(level):
        np.savez(folder/"tiles.npz",bounds=bounds,tile0=np.full((5,5),10.),tile1=np.full((5,5),level))
    install(20.)
    before = export.route_blocks(lat, lon, tmp_path)
    assert lidar.NAME in before
    assert lidar.cache(tmp_path, lat, lon, names=["cop_flm"]) is None
    samples = lidar.sample(lidar.cache(tmp_path, lat, lon),xy,25833)
    np.testing.assert_allclose(samples[:,2], [10,15,20],atol=.001)
    install(21.)
    assert export.route_blocks(lat, lon, tmp_path) != before
    (folder/"tiles.npz").write_bytes(b"partial")
    assert lidar.cache(tmp_path,lat,lon) is None


def test_lidar_without_axis_and_structure_guard(tmp_path, monkeypatch):
    from rsm.pipeline import export, dem
    x = np.arange(101)*5.
    lat = 40+x/111320
    lon = np.full_like(lat,14.)
    folder = tmp_path/lidar.NAME
    folder.mkdir()
    np.savez(folder/"tiles.npz",bounds=[[13.99,39.99,14.01,40.01,.00002,.00002]],tile0=np.full((1000,1000),72.))
    monkeypatch.setattr(dem.Dem, "sample", lambda self, lat, lon: np.full_like(lat, 80.))
    monkeypatch.setattr(dem, "MULTI_SOURCE", False)
    no = np.zeros(len(x), bool)
    diag = {}
    z, _, st = export.corrected_elevation(tmp_path,lat,lon,x,no,no,diag=diag)
    assert lidar.NAME in st["sources_used"]
    np.testing.assert_allclose(z,72.)
    d = export.elevation_diag(diag,z,st)
    assert d['strategy_share']['terrace'] == 1
    assert d['evidence']['method'][40] == 'terrace'
    np.testing.assert_allclose(export.corrected_elevation(tmp_path,lat,lon,x,no,no)[0],z)
    np.testing.assert_allclose(export.corrected_elevation(tmp_path,lat,lon,x,no,~no)[0],80.)


def test_connected_path_needs_terrain_support(monkeypatch):
    x = np.arange(161)*5.
    xy = np.column_stack((x, np.zeros(len(x))))
    xyz = np.column_stack((xy, 90-x*.03))
    xyz[:,1] = 14*np.sin(x/800*np.pi)**4
    edges = np.stack((xyz[:-1],xyz[1:]),axis=1)
    axes = xy, edges, np.ones(len(edges)), 1, {}
    no = np.zeros(len(x), bool)
    for bias,expected in [(0,'path'),(15,'terrain')]:
        def sample(*_):
            return np.repeat((xyz[:,2]+bias)[:,None],5,axis=1)
        monkeypatch.setattr(lidar,'sample',sample)
        output, _, _, _, evidence = F.combine(xyz[:,2]+8, axes, True, xy, 25833, no, no, None)
        assert evidence['method'][80] == expected
        if not bias:
            assert abs(output[80]-xyz[80,2])<.2
        else:
            assert evidence['conflict'][80] & F.AMBIGUOUS


def test_structures_and_overhead_level():
    import shapely as sh
    route = np.column_stack((np.arange(21)*5., np.zeros(21)))
    extra = dict(rail=np.array([sh.LineString([(51,-10,69.), (51,10,71.)])]),
                 deck=np.array([sh.box(45,-2,55,2)]), marks=np.array([[30.,0.,42.]]))
    ctx = A.context(route, extra)
    assert ctx["rail"][10] == 70 and ctx["deck"][10]
    assert np.isfinite(ctx["rail"]).sum() == 1
    assert ctx["marks"][6] == 42


def test_no_video_and_partial_video(tmp_path):
    grid = np.arange(0.,500.,5.)
    assert V.measure(tmp_path,grid) is None
    for folder in ['rotation','motion','refine']:
        (tmp_path/folder).mkdir()
    (tmp_path/'rotation/win_video_base.npz').write_bytes(b'partial')
    (tmp_path/'motion/motion.csv').touch()
    assert V.measure(tmp_path,grid) is None


def test_dip_before_rejected_axis_step_recovers_on_lidar(monkeypatch):
    x = np.arange(121)*5.
    route = np.column_stack((x, np.zeros(len(x))))
    truth = 50+.04*x
    z = truth.copy()
    z[40:61] -= np.linspace(0,4,21)
    points = np.column_stack((route,z))
    axes = route,np.stack((points[:-1],points[1:]),axis=1),np.ones(len(x)-1),1,{}
    no = np.zeros(len(x),bool)
    def sample(*_):
        return truth[:,None]+np.array([8.,.05,0.,-.1,-9.])
    monkeypatch.setattr(lidar,'sample',sample)
    out,_,direct,supported,ev = F.combine(truth+8,axes,True,route,25833,no,no,None)
    assert ev["method"][54] == "lidar_grade"
    assert not direct[54] and not supported[54]
    np.testing.assert_allclose(out[30:80],truth[30:80],atol=.4)
    assert not ev["conflict"][54]
    for tiles,bridge in [(None,no),(True,~no)]:
        other = F.combine(truth+8,axes,tiles,route,25833,no,bridge,None)[-1]
        assert "lidar_grade" not in other["method"]


def test_sustained_steep_grade_requires_support_for_high_confidence(monkeypatch):
    import shapely as sh
    x = np.arange(61)*5.
    route = np.column_stack((x,np.zeros(len(x))))
    z = 50+.14*x
    points = np.column_stack((route,z))
    axes = route,np.stack((points[:-1],points[1:]),axis=1),np.ones(len(x)-1),1,dict(surface=np.array([sh.box(-5,-5,400,5)]))
    no = np.zeros(len(x),bool)
    for heights,high in [(z,True),(np.full_like(z,z[30]),False)]:
        monkeypatch.setattr(lidar,"sample",lambda *_: np.repeat(heights[:,None],5,axis=1))
        out,_,_,_,ev = F.combine(z+8,axes,True,route,25833,no,no,None)
        assert bool(ev["confidence"][30]==2) == high
        if high:
            np.testing.assert_allclose(out[10:-10],z[10:-10],atol=.1)


def test_grade_replacement_needs_nearby_samples_and_clear_approaches():
    anchor = 50 + np.arange(60)*.2
    dip = anchor.copy()
    dip[20:40] -= 3
    suspect = np.zeros(len(dip),bool)
    suspect[39] = True
    no = np.zeros_like(suspect)
    samples = np.repeat(anchor[:,None],5,axis=1)
    for reason in ("structure","missing","outer_only","endpoint","unrelated"):
        blocked, support, points, misses, profile = no.copy(), np.ones(len(dip)), samples.copy(), suspect.copy(), dip.copy()
        if reason == "structure":
            blocked[28] = True
        if reason == "missing":
            support[25:30] = 0
        if reason == "outer_only":
            points[:,1:4] += 5
        if reason == "endpoint":
            profile[:20] += 2
        if reason == "unrelated":
            misses[:] = False
            misses[10] = True
        original = profile.copy()
        assert not F._repair_grades(profile, misses, ~no, anchor, support, points, blocked).any()
        np.testing.assert_array_equal(profile, original)
