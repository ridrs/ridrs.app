# SPDX-License-Identifier: AGPL-3.0-or-later
import numpy as np
import pytest
from rsm.pipeline import height_decisions as h


def example():
    s = np.arange(81)
    z = 50 + np.maximum(0, 5-abs(s-40)*.4)
    e = dict(conflict=np.where(abs(s-40) < 14, 1, 0), confidence=np.where(abs(s-40)<14,0,2),
             lidar=np.full(len(s), 50.), support=np.ones(len(s)), method=np.full(len(s),"axis"),
             pitch=dict(sign=np.ones(len(s)), road=np.ones(len(s))*1.2, far=np.ones(len(s))*1.3))
    return z,e,np.column_stack([s/20000, s/10000]),np.zeros(len(s),bool)


def test_candidates_are_local_and_protected_structures_need_review():
    z,e,xy,protected=example()
    protected[40]=True
    out, sections, skipped=h.resolve(z,e,xy,protected)
    r,=sections
    assert not skipped and np.array_equal(out,z) and r["status"]!="auto"
    assert {"original","curve","lidar","video","blend"} <= {c["kind"] for c in r["lines"]}
    assert all(c["z"][0]==50==c["z"][-1] and 0<=c["score"]<=100 for c in r["lines"])


def test_saved_decision_survives_new_evidence_but_not_local_geometry_change():
    z,e,xy,protected=example()
    _,[r],_=h.resolve(z,e,xy,protected)
    p=dict(sections=[r],revision="a")
    patch=[50.]*(r["right"]-r["left"]+1)
    edit=dict(key=r["key"],kind="manual",z=patch,revision="a",draft=dict(points=[],mode="linear"))
    records=h.decide(p,{},edit)
    e["conflict"][:]=0
    xy[1]+=1
    out,[s],skipped=h.resolve(z,e,xy,protected,records=records)
    assert not skipped and out[40]==50 and s["status"]=="manual"
    longer = np.vstack((xy[:5]-2,xy))
    moved = {k:np.pad(v,(5,0),mode="edge") for k,v in e.items() if k!="pitch"}
    out,[m],skipped=h.resolve(np.r_[np.full(5,50.),z],moved,longer,np.zeros(len(longer),bool),records=records)
    assert not skipped and out[45]==50 and m["start"]==r["start"]+5 and m["key"]==r["key"]
    xy[40]+=1
    out,sections,skipped=h.resolve(z,e,xy,protected,records=records)
    assert skipped==1 and not sections and out[40]==55
    assert not h.decide(p,records,dict(edit,kind="reset"))
    for bad in (dict(revision="b"), dict(z=[50]), dict(z=[50,99]+patch[2:]),dict(z=[51]+patch[1:])):
        with pytest.raises(ValueError):
            h.decide(p,{},edit|bad)


def test_only_independent_support_can_automatically_remove_a_false_crest():
    z,e,xy,protected=example()
    e["pitch"]["road"][:]=e["pitch"]["far"][:]=0
    e["pitch"]["sign"][:]=0
    out,[s],_=h.resolve(z,e,xy,protected)
    assert s["status"]=="auto" and out[40]==50
    record = h.decide(dict(sections=[s],revision="t"),{},dict(key=s["key"],kind="original",revision="t"))
    assert h.apply(s,record[s["key"]])==s["lines"][0]["z"] and s["status"]=="kept"
    assert h.apply(s,None)[40-s["left"]]==50 and s["status"]=="auto"
    del e["pitch"]
    out,[s],_=h.resolve(z,e,xy,protected)
    assert s["status"]!="auto" and out[40]==55
    rec=h.decide(dict(sections=[s],revision="v"),{},dict(key=s["key"],kind="original",revision="v"))
    assert h.resolve(z,e,xy,protected,records=rec)[1][0]["status"]=="kept"



def test_save_reset_and_stale_editor_on_current_profile(tmp_path, monkeypatch):
    from rsm.pipeline import export as X
    from rsm.pipeline.common import jdump, jload
    out = tmp_path / "out"
    out.mkdir()
    dest = out / "elevation_profile.json"
    z, evidence, xy, protected = example()
    protected[40] = True
    _, sections, _ = h.resolve(z, evidence, xy, protected)
    p = dict(z=z.round(1).tolist(), ds=5, sections=sections, pipeline_hash="test", revision="v",
             tiles=[], corrections=dict(sources_used=[]))
    jdump(dest,p)
    jdump(out / X.DIAG_FILE, {})
    monkeypatch.setattr(X,"current_profile",lambda *_:jload(dest))
    decision = dict(key=sections[0]["key"], kind="curve", revision="v")
    X.elevation_profile(out,dest,tmp_path,decision)
    saved = jload(dest)
    assert saved["z"][40]==50 and saved["sections"][0]["status"]=="manual"
    assert jload(out/X.DIAG_FILE)["max_grade_pct"]==0 and h.read(out)
    with pytest.raises(ValueError):
        X.elevation_profile(out,dest,tmp_path,decision)
    assert jload(dest)==saved
    X.elevation_profile(out,dest,tmp_path,dict(decision,revision=saved["revision"],kind="reset"))
    assert jload(dest)["z"]==p["z"] and h.read(out)=={}


def test_relative_grade_proposal_is_invariant_to_lidar_datum_and_needs_acceptance():
    z,e,xy,protected=example()
    del e["pitch"]
    variants = []
    for offset in (-4., 0., 8.):
        e["lidar"][:] = 50+offset
        out,[r],_ = h.resolve(z,e,xy,protected)
        assert r["recommendation"]=="relative" and r["status"]=="proposed"
        assert np.array_equal(out,z)
        line = next(c for c in r["lines"] if c["kind"]=="relative")
        assert line["z"][0]==line["z"][-1]==50
        assert line["z"][40-r["left"]]==50 and line["score"]>=75
        variants.append(line["z"])
    assert variants[0]==variants[1]==variants[2]


def test_constant_offset_is_not_a_bump_and_missing_support_cannot_erase_a_crest():
    z,e,xy,protected=example()
    del e["pitch"]
    for why in ("level","gap","structure","jump","sparse","drift"):
        e["support"][:] = 1
        e["lidar"][:] = 50
        protected[:] = False
        if why=="level":
            e["lidar"][:] = z+6
        if why=="gap":
            e["lidar"][36:46] = np.nan
        if why=="structure":
            protected[40]=True
        if why=="jump":
            e["lidar"][40:]+=5
        if why=="sparse":
            e["support"][28:54]=.1
        if why=="drift":
            e["lidar"][:] += np.arange(len(z))*.05
        out,[r],_ = h.resolve(z,e,xy,protected)
        assert r["recommendation"]=="original",why
        assert np.array_equal(out,z)


def test_offset_correction_preserves_a_real_valley_and_can_be_reversed():
    z,e,xy,protected=example()
    del e["pitch"]
    valley = -2*np.sin(np.linspace(0,np.pi,len(z)))**2
    z+=valley
    e["lidar"][:]=54+valley
    _,[r],_=h.resolve(z,e,xy,protected)
    assert r["recommendation"]=="relative"
    p=dict(sections=[r],revision="t")
    rec=h.decide(p,{},dict(revision="t",key=r["key"],kind="relative"))
    out,[saved],_=h.resolve(z,e,xy,protected,records=rec)
    assert abs(out[40]-48)<.15 and saved["status"]=="manual"
    assert h.apply(saved,None)==r["lines"][0]["z"]



def test_unequal_endpoints_are_fixed_for_every_variant():
    z,e,xy,protected=example()
    z += np.arange(len(z))*.25
    e["lidar"]+=np.arange(len(z))*.25+4
    _,[r],_=h.resolve(z,e,xy,protected)
    ends=z[[r["left"],r["right"]]].round(1)
    assert ends[1]>ends[0]+5
    for line in r["lines"]:
        assert [line["z"][0],line["z"][-1]] == ends.tolist(), line["kind"]


def test_uncertain_material_change_stays_open_but_minor_disagreements_do_not():
    z,e,xy,protected=example()
    protected[40]=True
    out,[s],_=h.resolve(z,e,xy,protected)
    assert s["status"]=="open" and s["decisionConfidence"] < h.REVIEW_THRESHOLD and s["alternative"]!="original"
    assert np.array_equal(out,z)
    z[:]=50.
    z[40]=50.3
    out,[s],_=h.resolve(z,e,xy,protected)
    assert s["status"]=="unchanged" and np.array_equal(out,z)


def test_default_profile_applies_supported_grades_without_writing_a_decision():
    z,e,xy,protected=example()
    del e["pitch"]
    z[:] = 50 + (z-50)*.5
    for offset in (-4.,0.,8.):
        e["lidar"][:] = 50+offset
        out,[r],_=h.resolve(z,e,xy,protected)
        assert r["status"]=="auto" and r["selected"]=="relative"
        assert r["decisionConfidence"]>=h.REVIEW_THRESHOLD
        assert np.allclose(out,50)
    rec=h.decide(dict(sections=[r],revision="v"),{},dict(key=r["key"],kind="original",revision="v"))
    kept,[row],_=h.resolve(z,e,xy,protected,records=rec)
    assert row["status"]=="kept" and kept[40]==52.5
    assert h.apply(row,None)[40-r["left"]]==50


def test_confidence_has_no_route_quota_and_preserves_a_risky_crest():
    z,e,xy,protected=example()
    del e["pitch"]
    for copies in (1,15):
        out,rows,_=h.resolve(np.tile(z,copies),{k:np.tile(v,copies) for k,v in e.items()},
                             np.vstack([xy+i for i in range(copies)]),np.tile(protected,copies))
        assert np.all(out[40::81]==55)
        assert len(rows)==copies
        assert all(r["decisionConfidence"]<h.REVIEW_THRESHOLD and r["status"]=="proposed" for r in rows)


def test_grade_disagreement_alone_can_trigger_review():
    original = dict(kind="original", score=55, z=[0.]*21)
    alt = dict(kind="path", score=67, z=[0.]*21)
    alt["z"][5],alt["z"][15]=-.6,.6
    result = h._assessment(original,alt)
    assert result["heightDelta"]==.6 and result["gradeDelta"]==2.4
    assert result["decisionConfidence"]<h.REVIEW_THRESHOLD
    alt["z"][5]=alt["z"][15]=0.
    assert h._assessment(original,alt)["decisionConfidence"]==100


def test_video_samples_do_not_change_the_lidar_offset_endpoints():
    z,e,xy,protected=example()
    e["lidar"][35]=np.nan
    e["pitch"]["road"][:35]=np.nan
    _,[r],_=h.resolve(z,e,xy,protected)
    assert all(0<=c["score"]<=100 for c in r["lines"])
