# SPDX-License-Identifier: AGPL-3.0-or-later
"""Tests for partially-valid binned gap measurement (Option A) and gentle-bend alignment admission (Option B)."""
from types import SimpleNamespace

import numpy as np

from rsm.hmm import seq
from rsm.odometry import gating
from rsm.odometry.calib import CAMERA_HEIGHT_M
from rsm.pipeline import align as AL, config as C, odofail as OF, tracks as T


def _make_pairs(t, v_nom, bad_mask, dt=1.0 / 30.0, high_rms_mask=None, cut_mask=None):
    """Build a synthetic Pairs-like namespace with nominal speed v_nom (m/s) and gating flags."""
    k = C.F360 * CAMERA_HEIGHT_M
    s = np.asarray(v_nom, float) * dt / k
    fl = np.zeros(len(t), np.int32)
    fl[bad_mask] |= gating.NO_FIT
    if high_rms_mask is not None:
        fl[high_rms_mask] |= gating.HIGH_RMS
    if cut_mask is not None:
        fl[cut_mask] |= gating.CUT
    return SimpleNamespace(time=np.asarray(t, float), s=s, dt=float(dt), rms_px=np.full(len(t), 0.3)), fl


def _track(t0, t1, v=8.0, ds=4.0):
    s = np.arange(0.0, v * (t1 - t0), ds)
    return dict(t=t0 + s / v, s=s, th=np.zeros(len(s)))


def test_binned_gap_recovers_cruising_speed_before_slowdown():
    """Amalfi Maiori pattern: 18 s smooth-asphalt gap (55 % NO_FIT) cruising at 8 m/s until the last 3 s, followed by a 2 m/s traffic slowdown.
    The 0.5 * (v_before + v_after) fallback gives ~90 m; binned estimation recovers ~130 m and preserves within-gap cruising timing."""
    dt = 1.0 / 30.0
    t = np.arange(dt / 2, 100.0, dt)
    v = np.full(len(t), 8.0)
    # Braking only in the last 3 s of the gap [35..38] and slow [38..60]
    m_brake = (t >= 35.0) & (t < 38.0)
    v[m_brake] = 8.0 - 6.0 * (t[m_brake] - 35.0) / 3.0
    v[t >= 38.0] = 2.0

    bad = np.zeros(len(t), bool)
    # Inside gap [20..38]: 55 % NO_FIT overall, plus a corrupt near-zero edge burst in [20..22] (only 4/60 pairs good at 0.05 m/s)
    rng = np.random.default_rng(7)
    m_gap = (t > 20.0) & (t < 38.0)
    bad[m_gap] = rng.random(int(m_gap.sum())) < 0.55
    m_edge = (t > 20.0) & (t < 22.0)
    bad[m_edge] = True
    edge_idx = np.flatnonzero(m_edge)[:4]
    bad[edge_idx] = False
    v[edge_idx] = 0.05

    p, fl = _make_pairs(t, v, bad, dt=dt)
    tr = [_track(0.0, 20.0, v=8.0), _track(38.0, 60.0, v=2.0)]
    gn, profs = T.gap_nominal_from_pairs(p, fl, tr, return_profiles=True)
    assert gn[0] is None and gn[1] is not None
    # True distance in [20..38] is 15 * 8 + 3 * 5 = 135 m (side-speed average would give 0.5*(8+2)*18 = 90 m)
    assert 122.0 <= gn[1] <= 145.0
    assert profs[1] is not None
    tg, cg = profs[1]
    # Distance covered in the first 15 s [20..35] should be ~115-125 m (cruising ~8 m/s, not uniform 83 % of 90 m = 75 m)
    d15 = float(np.interp(35.0, tg, cg))
    assert 110.0 <= d15 <= 130.0

    # Equal-distance sub-steps in seq.make_steps + shape_steps must keep the within-gap cruising timing
    st = seq.make_steps(tr, d0=15.0, gap_nom=gn, gap_profiles=profs)
    st2 = OF.shape_steps(st, [(22.0, 37.0)], d0=15.0)
    cum = np.concatenate([[0.0], np.cumsum(st2.mu[1:])])
    d_at_35 = float(np.interp(35.0, st2.t, cum) - np.interp(20.0, st2.t, cum))
    assert d_at_35 >= 105.0


def test_binned_gap_rejects_glare_collapse():
    """Gotthard glare pattern: both sides drive at 10 m/s, inside the gap 35 % of pairs are fl == 0 but read 0.05 * v (0.5 m/s).
    The glare guard must reject those near-zero bins and return None (falling back to side speeds)."""
    dt = 1.0 / 30.0
    t = np.arange(dt / 2, 100.0, dt)
    v = np.full(len(t), 10.0)
    bad = np.zeros(len(t), bool)
    rng = np.random.default_rng(1)
    m_gap = (t > 30.0) & (t < 60.0)
    bad[m_gap] = rng.random(int(m_gap.sum())) < 0.65
    v[m_gap] = 0.5  # glare collapse
    p, fl = _make_pairs(t, v, bad, dt=dt)
    tr = [_track(0.0, 30.0, v=10.0), _track(60.0, 90.0, v=10.0)]
    gn = T.gap_nominal_from_pairs(p, fl, tr)
    assert gn[1] is None


def test_binned_gap_preserves_clean_standstill():
    """A clean standstill (>= 70 % good fitted near-zero pairs) still uses the high-share measured path (~0 m)."""
    dt = 1.0 / 30.0
    t = np.arange(dt / 2, 80.0, dt)
    v = np.full(len(t), 8.0)
    tr = [_track(0.0, 25.0, v=8.0), _track(45.0, 75.0, v=8.0)]
    m_stop = (t > tr[0]["t"][-1]) & (t < tr[1]["t"][0])
    v[m_stop] = 0.02
    bad = np.zeros(len(t), bool)
    p, fl = _make_pairs(t, v, bad, dt=dt)
    gn = T.gap_nominal_from_pairs(p, fl, tr)
    assert gn[1] is not None and gn[1] < 2.0


def test_align_select_measurements_admits_gentle_bends_not_straights():
    """Option B: posterior mode keeps sharp curves (sd <= 5 m) and gentle bends (5 < sd <= 15 m with turn >= 8 deg),
    while continuing to drop straights (turn < 8 deg) and uncertain samples (sd > 15 m)."""
    # Build a synthetic path: straight [0..480], +14 deg bend over 40 m [480..520] (peaks at ~9 deg smoothed over +-20 m), straight [520..900]
    sg = np.arange(0.0, 901.0, 1.0)
    hdg = np.zeros_like(sg)
    m_b = (sg >= 480.0) & (sg <= 520.0)
    hdg[m_b] = np.radians(14.0) * (sg[m_b] - 480.0) / 40.0
    hdg[sg > 520.0] = np.radians(14.0)
    xy = np.column_stack([np.cumsum(np.cos(hdg)), np.cumsum(np.sin(hdg))])

    # Alignment samples:
    # - s=100: sharp curve prior (sd=3.5 m, straight) -> kept (sd <= 5 m)
    # - s=250: Roanne-like straight (sd=10.0 m, turn ~0 deg) -> DROPPED
    # - s=500: Maiori-like +14 deg bend (sd=11.0 m, turn ~8.8 deg >= 8 deg) -> KEPT with inflated sd
    # - s=525: bend with sd=20.0 m (> 15 m) -> DROPPED
    # - s=750: straight (sd=12.0 m, turn ~0 deg) -> DROPPED
    s_al = np.array([100.0, 250.0, 500.0, 525.0, 750.0])
    t_al = s_al / 8.0
    sd_al = np.array([3.5, 10.0, 11.0, 20.0, 12.0])
    al = dict(t=t_al, s=s_al, s_sd=sd_al)

    keep = AL.select_measurements(al, xy, t_al, s_al, mode="posterior")
    kept_s = [round(s, 1) for _, s, _, _ in keep]
    assert 100.0 in kept_s
    assert 500.0 in kept_s
    assert 250.0 not in kept_s
    assert 525.0 not in kept_s
    assert 750.0 not in kept_s
    # Check weight at the gentle bend reflects its ~11 m posterior sd
    sd_bend = [sd for _, s, sd, _ in keep if abs(s - 500.0) < 1.0][0]
    assert abs(sd_bend - np.hypot(11.0, C.ALIGN_POST_FLOOR_M) * C.ALIGN_POST_INFL) < 1e-6
