# SPDX-License-Identifier: AGPL-3.0-or-later
"""Second-pass corrections must be supported by surface measurements."""
import numpy as np
import pytest

from rsm.pipeline import height_decisions as h, lidar, road_axis


def ramp(monkeypatch, width=3):
    i = np.arange(81)
    road = 50. + .1*i
    z = road + np.maximum(0, 3-abs(i-40)*.3)
    xy = np.column_stack([i*5, i*0])
    empty = np.zeros(len(i), bool)
    e = dict(conflict=(abs(i-40)<width).astype(int), confidence=np.ones(len(i)),
             lidar=road-.3, support=np.zeros(len(i)), method=np.full(len(i),"axis"))
    checks = dict(direct=~empty, ambiguous=empty.copy(), rejected=empty.copy(), surface=~empty,
                  blocked=empty.copy(), tiles=None, crs=None)
    def sample(tiles, pts, crs):
        return 49.7 + .02*pts[:,:,0]
    monkeypatch.setattr(lidar, "_sample", sample)
    return (z, e, xy, empty), dict(route=xy, cross=checks)


def test_expand_to_sound_ends_and_preserve_an_author_override(monkeypatch):
    args, kw = ramp(monkeypatch)
    z, e, xy, _ = args
    _, [old], _ = h.resolve(*args)
    assert old["status"] == "open"
    result, [row], _ = h.resolve(*args, **kw)
    assert row["selected"] == "cross" and row["status"] == "auto"
    assert row["decisionConfidence"] >= h.REVIEW_THRESHOLD
    assert row["left"] < old["left"] and row["right"] > old["right"]
    assert np.allclose(result, e["lidar"]+.3)
    assert all(len(c["z"]) == row["right"]-row["left"]+1 for c in row["lines"])
    record = h.decide(dict(sections=[row], revision="a"), {},
                      dict(kind="original", key=row["key"], revision="a"))
    saved, [review], skipped = h.resolve(*args, records=record, **kw)
    assert not skipped and np.allclose(saved,z) and review["status"] == "kept"
    assert h.apply(review, None) == result[row["left"]:row["right"]+1].tolist()
    assert review["selected"] == "cross"


@pytest.mark.parametrize("reason", ["structure", "level", "gap", "ambiguous", "drift", "video", "neighbour"])
def test_failed_checks_leave_the_first_decision_intact(monkeypatch, reason):
    args, kw = ramp(monkeypatch)
    z,e,xy,protected = args
    if reason == "structure":
        kw["cross"]["blocked"][40] = True
    if reason == "level":
        e["conflict"][40] |= 4
    if reason == "gap":
        e["lidar"][40] = np.nan
    if reason == "ambiguous":
        kw["cross"]["ambiguous"][:35] = True
    if reason == "drift":
        z[47:] += 1.
    if reason == "video":
        e["pitch"] = dict(road=np.full(len(z),np.nan),far=np.full(len(z),np.nan),sign=np.zeros(len(z)))
        e["pitch"]["sign"][29] = 1
        z[:23] -= 4
    if reason == "neighbour":
        e["conflict"][28] = 1
    before, rows, _ = h.resolve(*args)
    after, checked, _ = h.resolve(*args, **kw)
    assert np.array_equal(before,after) and rows == checked


def test_flat_strip_needs_two_continuous_metres_and_prefers_nearby_ground():
    data = np.full((3,33),np.nan)
    data[:,2:7] = 9.
    data[0,14:19] = [3.,3.1,3.,3.,3.]
    data[1,14:19] = [3.,3.,3.,3.,3.4]
    data[2,2] = np.nan
    assert np.allclose(lidar._flat_strip(data),[3,9,np.nan],equal_nan=True)


@pytest.mark.parametrize("obstacle", [None, "deck", "tube", "rail", "surface", "level", "ends", "gap"])
def test_displaced_road_requires_connected_ground_and_matching_heights(monkeypatch, obstacle):
    args, kw = ramp(monkeypatch, width=13)
    z,e,xy,protected = args
    z -= .02*xy[:,0]
    e["lidar"][:] = np.nan
    kw["cross"]["surface"][:] = False
    kw["axes"] = (xy,None,None,None,{})
    def chain(route, edges, kind, ends):
        y = np.full(len(route),50.)
        if obstacle == "level":
            y[len(y)//2] += 3.
        return np.column_stack((route[:,0],route[:,1]+8,y))
    def context(route, extra):
        n = len(route)
        data = dict(surface=np.ones(n,bool), deck=np.zeros(n,bool), tube=np.zeros(n,bool),
                    rail=np.full(n,np.nan), marks=np.full(n,np.nan))
        if obstacle in ("deck","tube","rail"):
            data[obstacle][n//2] = 1
        if obstacle == "surface":
            data["surface"][5:12] = False
        return data
    def terrain(tiles,pts,crs):
        data = np.where(abs(pts[:,:,1]-8)<=2, 50., np.nan)
        if obstacle == "gap":
            data[8:14] = np.nan
        return data
    monkeypatch.setattr(road_axis,"connected_path",chain)
    monkeypatch.setattr(road_axis,"context",context)
    monkeypatch.setattr(lidar,"_sample",terrain)
    if obstacle == "ends":
        kw["cross"]["direct"][:] = False
    before,[old],_ = h.resolve(*args,axes=kw["axes"],route=xy)
    assert old["status"] == "open"
    result,[row],_ = h.resolve(*args,**kw)
    if obstacle:
        assert row == old and np.array_equal(before,result)
    else:
        assert row["selected"] == "cross" and np.allclose(result,50.)


def test_no_extra_sampling_for_already_resolved_stations(monkeypatch):
    args, kw = ramp(monkeypatch, width=13)
    args[1]["support"][:] = 1.
    monkeypatch.setattr(lidar,"cross_heights",lambda *a: pytest.fail("unnecessary DTM access"))
    _,[row],_ = h.resolve(*args,**kw)
    assert row["status"] == "auto" and row["selected"] != "cross"


def test_full_terrain_support_cannot_erase_a_sharp_crest(monkeypatch):
    (z,e,xy,protected),kw = ramp(monkeypatch,width=6)
    # Removing a 4 m peak over 50 m either side changes consecutive grades by 16 pp.
    z = 50 + .02*xy[:,0] + np.maximum(0,(10-abs(np.arange(len(z))-40))*.4)
    before,[first],_ = h.resolve(z,e,xy,protected)
    checked,[row],_ = h.resolve(z,e,xy,protected,**kw)
    assert first["status"] == "open" and row == first and np.array_equal(before,checked)
    # Confirm the patch would otherwise qualify and is subject to the shared confidence gate.
    monkeypatch.setattr(h,"REVIEW_THRESHOLD",70)
    _,[row],_ = h.resolve(z,e,xy,protected,**kw)
    assert row["selected"] == "cross" and row["decisionConfidence"] == 70
