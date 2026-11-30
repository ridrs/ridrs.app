# SPDX-License-Identifier: AGPL-3.0-or-later
"""Curves over speed (K1-K4, A34): where the curves of video and map run apart, the curves overrule the odometry.
K1: the alignment may jump forward and the smoother concentrates the jump in one process step; K2: sharp curve measurements keep their weight longer;
K3: far alignment samples of a consistent stretch survive the gate against the HMM route; K4: the curve lag of video against map is measured."""
import numpy as np
import pytest
from scipy.ndimage import gaussian_filter1d

from rsm.fusion import rts
from rsm.pipeline import align as AL, config as C, insight, steps_c as SC

L_PATH = 3000.0
SKIP_AT, SKIP_M = 1200.0, 200.0      # a scene cut the detector missed: the video leaves out 200 m of road


def _path():
    """a winding road on a 1 m grid whose curves never repeat (a periodic road would let the alignment slip by whole periods)"""
    sg = np.arange(0.0, L_PATH + 1.0, 1.0)
    h = gaussian_filter1d(np.random.default_rng(7).normal(size=len(sg)), 25.0)
    hdg = np.radians(40.0) * h / np.abs(h).max()
    xy = np.column_stack([np.cumsum(np.cos(hdg)), np.cumsum(np.sin(hdg))])
    return sg, xy, hdg


def _video_with_missed_cut(hdg, v=8.0, ds=4.0):
    """one continuous track: nominal 4 m samples at 8 m/s, the true position skips SKIP_M at SKIP_AT; heading = the road's at the true position"""
    s_nom = np.arange(0.0, L_PATH - SKIP_M - 50.0, ds)
    s_true = np.where(s_nom < SKIP_AT, s_nom, s_nom + SKIP_M)
    th = np.interp(s_true, np.arange(len(hdg), dtype=float), hdg)
    return dict(t=s_nom / v, s=s_nom, th=th), s_true


def _align(monkeypatch, jump_on: bool):
    monkeypatch.setattr(C, "ALIGN_JUMP_ON", jump_on)
    sg, xy, hdg = _path()
    tr, s_true = _video_with_missed_cut(hdg)
    al = AL.align(sg, xy, [tr], 1.0, 1.0, tr["t"], tr["s"])          # the HMM route: the odometry alone (no knowledge of the skip)
    return al, s_true


def _near_skip(al):
    """the samples within 20 s of the skip, without the 2 s at it"""
    dt = np.abs(al["t"] - SKIP_AT / 8.0)
    return (dt >= 2.0) & (dt <= 20.0)


def test_k1_alignment_jumps_over_a_missed_cut(monkeypatch):
    al, s_true = _align(monkeypatch, True)
    assert al["n_jumps"] == 1
    j, m = al["jumps"][0]
    assert abs(float(al["t"][j]) - SKIP_AT / 8.0) <= 1.0
    assert abs(m - SKIP_M) <= 10.0
    assert np.abs(al["s"] - s_true)[_near_skip(al)].max() <= 10.0


def test_k1_without_the_jump_the_alignment_spreads_the_shortfall(monkeypatch):
    al, s_true = _align(monkeypatch, False)
    assert al.get("n_jumps", 0) == 0
    assert np.abs(al["s"] - s_true)[_near_skip(al)].max() > 50.0


def test_k1_slow_odometry_drift_is_no_jump(monkeypatch):
    """the odometry 10 % short over the whole ride (no cut): the alignment follows with the Normal advance and never jumps; at the first jump cost
    of -12 nats it jumped 54 m at 72 s (like Pontaix 917 s, A34)"""
    monkeypatch.setattr(C, "ALIGN_JUMP_ON", True)
    sg, xy, hdg = _path()
    s_nom = np.arange(0.0, (L_PATH - 60.0) * 0.9, 4.0)
    s_true = s_nom / 0.9
    tr = dict(t=s_nom / 8.0, s=s_nom, th=np.interp(s_true, np.arange(len(hdg), dtype=float), hdg))
    al = AL.align(sg, xy, [tr], 1.0, 1.0, tr["t"], tr["s"])
    assert al["n_jumps"] == 0
    assert np.median(np.abs(al["s"] - s_true)) <= 5.0


def _fuse_jump(jumps):
    """odometry 8 m/s on a 1 s grid, curve measurements every 5 s on the true position, which jumps 200 m at t = 100 s (a missed cut);
    jumps: the confirmed jumps of the alignment, as steps_c.refine passes them (t, sd m)"""
    t = np.arange(0.0, 201.0)
    dm = np.full(len(t), 8.0)
    dg = np.zeros(len(t))
    s_true = 8.0 * t + np.where(t >= 100.0, 200.0, 0.0)
    meas = [rts.Meas(float(x), float(s_true[int(x)]), 5.0 ** 2, "align") for x in t[::5]]
    fp = rts.FuseParams()
    SC.jump_process(t, dg, jumps, fp.gap_rel)
    out = rts.fuse(t, dm, dg, meas, 0.0, fp)
    return np.abs(out["xs"][:, 0] - s_true), t


def test_k1_confirmed_jump_breaks_the_odometry_in_one_step():
    err, t = _fuse_jump([(100.0, C.ALIGN_JUMP_FUSE_SD_X * 200.0 + C.ALIGN_JUMP_FUSE_SD_M)])
    assert err.max() <= 2.0


def test_k1_without_the_break_the_smoother_spreads_the_jump():
    err, t = _fuse_jump([])
    assert err[np.abs(t - 100.0) >= 3.0].max() > 50.0


def test_k2_measurement_keeps_its_weight_up_to_its_own_huber_constant():
    t = np.arange(0.0, 61.0)
    dm, dgap = np.full(len(t), 8.0), np.zeros(len(t))
    base = [rts.Meas(float(x), 8.0 * x, 3.0 ** 2, "anchor") for x in t[::10] if x != 30.0]

    def w_of(c):
        m = rts.Meas(30.0, 8.0 * 30.0 + 25.0, 5.0 ** 2, "align", c)
        out = rts.fuse(t, dm, dgap, base + [m], 0.0, rts.FuseParams())
        return float(out["w"][-1]), float(abs(out["r"][-1]))

    w_default, r = w_of(None)
    w_sharp, _ = w_of(C.ALIGN_SHARP_HUBER_C)
    assert 1.5 < r < C.ALIGN_SHARP_HUBER_C
    assert w_default < 1.0
    assert w_sharp == pytest.approx(1.0)


def _phs_winding():
    _, xy, _ = _path()
    return AL.path_heading(xy, C.ALIGN_SMOOTH_M)


def _far_run(off=200.0, n_far=40, before=True, after=True, sd_far=2.0):
    """samples every 5 m: within the gate, then n_far samples off by `off`, then within the gate again"""
    n_b, n_a = (10 if before else 0), (10 if after else 0)
    s = 500.0 + 5.0 * np.arange(n_b + n_far + n_a)
    s_ref = s.copy()
    s_ref[n_b:n_b + n_far] -= off
    s_sd = np.full(len(s), 2.0)
    s_sd[n_b:n_b + n_far] = sd_far
    return s, s_ref, s_sd, np.zeros(len(s), int), slice(n_b, n_b + n_far)


def test_k3_bracketed_consistent_stretch_is_kept():
    s, s_ref, s_sd, piece, far = _far_run()
    keep = AL.consistent_far(s, s_ref, s_sd, piece, _phs_winding())
    assert keep[far].all()
    assert not keep[:far.start].any() and not keep[far.stop:].any()


def test_k3_wrong_start_without_a_sample_before_stays_dropped():
    s, s_ref, s_sd, piece, far = _far_run(before=False)
    assert not AL.consistent_far(s, s_ref, s_sd, piece, _phs_winding()).any()


def test_k3_too_far_or_without_sharp_curves_stays_dropped():
    s, s_ref, s_sd, piece, _ = _far_run(off=C.ALIGN_CONSIST_MAX_M + 50.0)
    assert not AL.consistent_far(s, s_ref, s_sd, piece, _phs_winding()).any()
    s, s_ref, s_sd, piece, _ = _far_run(sd_far=C.ALIGN_POST_MAX_SD_M + 1.0)
    assert not AL.consistent_far(s, s_ref, s_sd, piece, _phs_winding()).any()
    s, s_ref, s_sd, piece, _ = _far_run()
    assert not AL.consistent_far(s, s_ref, s_sd, piece, np.zeros(int(L_PATH) + 1)).any()     # a straight: no curves agree on the shift


def test_k3_and_k2_in_select_measurements():
    _, xy, _ = _path()
    s, s_ref, s_sd, piece, far = _far_run()
    t = np.arange(len(s), dtype=float)
    al = dict(t=t, s=s, s_sd=s_sd, piece=piece)
    info: dict = {}
    keep = AL.select_measurements(al, xy, t, s_ref, mode="posterior", info=info)
    kept_t = {round(k[0]) for k in keep}
    assert any(far.start <= x < far.stop for x in kept_t)
    assert info["far_kept"] == far.stop - far.start and info["far_dropped"] == 0
    assert info["used"].all()
    assert all(k[3] == C.ALIGN_SHARP_HUBER_C for k in keep)                                  # sd 2 m <= ALIGN_SHARP_SD_M: sharp

    al.pop("piece")                                                                            # no pieces: no consistency gate
    info = {}
    AL.select_measurements(al, xy, t, s_ref, mode="posterior", info=info)
    assert info["far_dropped"] == far.stop - far.start
    assert not info["used"][far].any()


def test_k4_curve_lag_finds_the_shift_of_the_map_curves():
    t = np.arange(0.0, 300.0)
    v = np.full(len(t), 8.0)
    k_v = 0.02 * np.sin(2 * np.pi * t / 20.0)
    k_m = 0.02 * np.sin(2 * np.pi * (t - 3.0) / 20.0)           # the map curve comes 3 s later
    lag, sm = insight.curve_lag(t, k_v, k_m, v, np.zeros(len(t), bool))
    assert sm["n_windows"] > 10
    assert sm["p50_abs_s"] == pytest.approx(3.0, abs=0.3)
    assert np.nanmedian(lag) == pytest.approx(3.0, abs=0.3)
    _, sm0 = insight.curve_lag(t, k_v, k_v, v, np.zeros(len(t), bool))
    assert sm0["max_abs_s"] == pytest.approx(0.0, abs=0.1)
    _, smn = insight.curve_lag(t, np.zeros(len(t)), np.zeros(len(t)), v, np.zeros(len(t), bool))
    assert smn == dict(n_windows=0)                                # straights have no lag
