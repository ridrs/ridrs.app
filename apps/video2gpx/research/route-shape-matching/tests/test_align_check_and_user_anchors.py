# SPDX-License-Identifier: AGPL-3.0-or-later
"""A35: the dense heading alignment is checked against the nearer of the Viterbi arc and the posterior mean (turns mode: loses only the stretches that leave it); user anchors are hard measurements
of the fusion (Passo Gardena TpAeayoL_Go, 2026-11-30)."""
import numpy as np

from rsm.fusion import rts
from rsm.pipeline import config as C
from rsm.pipeline import steps_c as SC


# ------------------------------------------------------------------ alignment check
def _al(n=1000, v=10.0):
    t = np.arange(n, dtype=float)
    return dict(t=t, s=t * v)


def test_alignment_far_from_the_reference_in_one_stretch_keeps_the_rest():
    al = _al()
    ref_s = al["s"].copy()
    ref_s[50:100] -= 600.0                                   # the reference lags 600 m for 50 of 1000 samples (Passo Gardena: s_vit at the start)
    chk = SC.check_alignment(al, al["t"], ref_s)
    assert chk["used"]
    assert chk["dev_max"] > C.ALIGN_MAX_DEV_M
    assert not chk["ok"][50:100].any() and chk["ok"][:50].all() and chk["ok"][100:].all()
    keep = [(t, s, 4.0) for t, s in zip(al["t"][::10], al["s"][::10])]
    kept = SC.drop_far_measurements(keep, al, chk["ok"])
    assert all(not (50 <= t < 100) for t, _, _ in kept)
    assert len(kept) == len(keep) - 5


def test_alignment_far_from_the_reference_most_of_the_time_is_rejected():
    al = _al()
    ref_s = al["s"] - 600.0 * (al["t"] < 500)               # half of the ride: the alignment is not trusted at all
    chk = SC.check_alignment(al, al["t"], ref_s)
    assert not chk["used"]


def test_alignment_close_to_the_reference_is_used_unchanged():
    al = _al()
    chk = SC.check_alignment(al, al["t"], al["s"] + 30.0)
    assert chk["used"] and chk["ok"].all() and chk["bad_share"] == 0.0


def test_reference_is_the_nearer_of_viterbi_and_posterior_mean_per_sample():
    """the alignment is judged against whichever HMM estimate it agrees with: the Viterbi arc lags at Passo Gardena's start (the posterior mean is
    right), the posterior mean is spread over parallel roads on the Nice Promenade (the Viterbi arc is right)"""
    t = np.arange(0.0, 10.0)
    al = dict(t=t, s=t * 10.0)
    t_step = np.array([0.0, 9.0])
    s_vit = np.array([-500.0, 90.0])                         # far at the start, exact at the end
    s_pm = np.array([0.0, 400.0])                            # exact at the start, far at the end
    ref = SC.nearest_reference(al, t_step, s_vit, s_pm)
    d_vit, d_pm = np.abs(al["s"] - np.interp(t, t_step, s_vit)), np.abs(al["s"] - np.interp(t, t_step, s_pm))
    assert np.allclose(np.abs(al["s"] - ref), np.minimum(d_vit, d_pm))
    assert np.allclose(ref[0], 0.0) and np.allclose(ref[-1], 90.0)


def test_reference_without_a_posterior_mean_is_the_viterbi_arc():
    t = np.arange(0.0, 5.0)
    al = dict(t=t, s=t * 10.0)
    ref = SC.nearest_reference(al, np.array([0.0, 4.0]), np.array([5.0, 45.0]), None)
    assert np.allclose(ref, np.interp(t, [0.0, 4.0], [5.0, 45.0]))


# ------------------------------------------------------------------ user anchors as measurements
def _hairpin():
    """1 m path: 200 m north, a hairpin, 200 m back south 20 m to the east (two passes past the same latitude)"""
    a = np.column_stack([np.zeros(200), np.arange(200.0)])
    th = np.linspace(np.pi, 0.0, 32)
    b = np.column_stack([10.0 + 10.0 * np.cos(th), 200.0 + 10.0 * np.sin(th)])
    c = np.column_stack([np.full(200, 20.0), 200.0 - np.arange(200.0)])
    xy = np.vstack([a, b, c])
    seg = np.r_[0.0, np.cumsum(np.hypot(*np.diff(xy, axis=0).T))]
    sg = np.arange(0.0, seg[-1])
    return sg, np.column_stack([np.interp(sg, seg, xy[:, 0]), np.interp(sg, seg, xy[:, 1])])


def test_user_anchor_becomes_the_arc_of_the_pass_nearest_to_the_reference():
    sg, xy = _hairpin()
    rect = (-5.0, 90.0, 25.0, 110.0)                         # covers both passes at y = 90..110
    t_ref, s_ref = np.array([0.0, 100.0]), np.array([0.0, 400.0])
    out = SC.user_anchor_meas(sg, xy, [dict(t=80.0, rect=rect)], t_ref, s_ref)   # reference at 80 s: 320 m, the way back
    assert len(out) == 1
    t, lo, hi = out[0]
    assert t == 80.0 and lo > 231 and 18.0 <= hi - lo <= 21.0               # the 20 m of the way back inside the frame
    for s in (lo, hi):
        assert 90 <= np.interp(s, sg, xy[:, 1]) <= 110 and np.interp(s, sg, xy[:, 0]) > 15


def test_user_anchor_the_path_does_not_pass_gives_no_measurement():
    sg, xy = _hairpin()
    assert SC.user_anchor_meas(sg, xy, [dict(t=10.0, rect=(500.0, 500.0, 520.0, 520.0))], np.array([0.0, 1.0]), np.array([0.0, 1.0])) == []


def _disagreeing_fusion_input():
    t = np.arange(0.0, 101.0)
    dm = np.r_[0.0, np.full(100, 10.0)]                      # 10 m/s
    meas = [rts.Meas(float(x), float(x * 10.0 + 30.0), 3.0 ** 2, "align") for x in t[::2]]   # everything says 30 m further than the user's frame
    return t, dm, meas


def test_user_frame_the_route_misses_pins_it_inside_against_many_measurements():
    t, dm, meas = _disagreeing_fusion_input()
    xs = SC.fuse_with_pins(t, dm, np.zeros_like(dm), meas, 0.0, rts.FuseParams(), [(50.0, 490.0, 510.0)])["xs"][:, 0]
    assert 490.0 <= xs[50] <= 510.0
    assert abs(xs[10] - 130.0) < 5.0 and abs(xs[90] - 930.0) < 5.0                       # far from the frame the measurements still decide


def test_user_frame_the_route_is_inside_changes_nothing():
    t, dm, meas = _disagreeing_fusion_input()
    a = rts.fuse(t, dm, np.zeros_like(dm), meas, 0.0)["xs"][:, 0]
    b = SC.fuse_with_pins(t, dm, np.zeros_like(dm), meas, 0.0, rts.FuseParams(), [(50.0, 520.0, 540.0)])["xs"][:, 0]
    assert np.array_equal(a, b)
