# SPDX-License-Identifier: AGPL-3.0-or-later
"""A37 (2026-11-30): traffic that wins a clean road fit, found where the road-flow yaw contradicts the far yaw, and the re-pick of those pairs."""
from __future__ import annotations

import csv

import numpy as np

from rsm.pipeline import yawtraffic as YT
from rsm.pipeline.vmsx import motion as M

DT = 1 / 60


def _row(i, s, rms=0.2, alts="", yaw=0.1):
    return [i, f"{i * DT:.4f}", 300, 200, 150, f"{rms:.4f}", f"{s:.4e}", "0.0000e+00", f"{yaw:.4f}", "0.0000", "0.000e+00", "2.000", f"{s / DT:.6e}", alts, ""]


def _write(path, rows):
    with open(path, "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(M.COLUMNS)
        w.writerows(rows)


def _read(path):
    with open(path, newline="") as fh:
        return list(csv.DictReader(fh))


# ------------------------------------------------------------------ the yaw flag


def test_flag_needs_an_absolute_and_a_relative_contradiction():
    far = np.array([5.0, 5.0, 60.0, 60.0, 5.0, np.nan, 0.0])
    vms = np.array([-25.0, 30.0, 100.0, 140.0, 10.0, 80.0, 20.0])
    # |e| 30 / 25 / 40 / 80 / 5 / nan / 20; limit max(23, 1.5 * max(|far|, 11)) = 23 / 23 / 90 / 90 / 23 / - / 23
    assert YT.flagged(far, vms).tolist() == [True, True, False, False, False, False, False]


def test_flag_in_a_tight_curve_stays_quiet():
    """a hairpin: both yaws large, the road fit 20 % off the far yaw (the focus-of-expansion cue flagged these)"""
    far = np.full(20, 180.0)
    vms = far * 1.2
    assert not YT.flagged(far, vms).any()


def test_spans_drop_single_windows_and_extend_the_end():
    ta = np.arange(10) * 0.25
    tb = ta + 0.25
    f = np.array([0, 1, 0, 0, 1, 1, 1, 0, 0, 1], bool)
    assert YT.spans(ta, tb, f) == [(1.0, 1.75 + YT.EXTEND_S)]


def test_suspects_at_handles_overlapping_spans():
    t = np.array([0.5, 1.0, 1.9, 2.5, 3.2, 4.1])
    sus = YT.suspects_at(t, [(1.0, 3.0), (1.5, 2.0), (4.0, 4.2)])
    assert sus.tolist() == [False, True, True, True, False, True]
    assert not YT.suspects_at(t, []).any()


# ------------------------------------------------------------------ the re-pick


def _pickup_csv(tmp_path):
    """a crawl at s; pairs 100-199 a vehicle in the road area: it wins a clean fit at 3 x s (no candidates, rms below ALT_TRIGGER), except
    pairs 140-159 where the rms trigger gave candidates, the road one among them"""
    s = 1.0e-4
    rows = [_row(i, s) for i in range(1, 301)]
    for i in list(range(100, 140)) + list(range(160, 200)):
        rows[i] = _row(i + 1, 3 * s, rms=0.4)
    for i in range(140, 160):
        alts = ";".join([M._alt_text([3 * s, 0, 0.1, 0, 0], 40, 0.7), M._alt_text([1.03 * s, 0, 0.1, 0, 0], 25, 0.3)])
        rows[i] = _row(i + 1, 3 * s, rms=0.7, alts=alts)
    f = tmp_path / "motion.csv"
    _write(f, rows)
    return f, s


def test_without_suspects_the_vehicle_pulls_the_reference(tmp_path):
    f, s = _pickup_csv(tmp_path)
    M.pick_alternatives(str(f))
    out = _read(f)
    assert all(r["pick"] == "0" for r in out[140:150])                    # the clean vehicle pairs are the reference: the vehicle is "the road"


def _sus():
    sus = np.zeros(300, bool)
    sus[100:200] = True
    return sus


def test_suspects_leave_the_reference_and_a_vehicle_fit_is_dropped(tmp_path):
    f, s = _pickup_csv(tmp_path)
    sus = _sus()
    rows = _read(f)
    for i in list(range(100, 140)) + list(range(160, 200)):                                              # a re-pick fitted them with candidates: the plain one only (none found)
        r = rows[i]
        r["alts"] = M._alt_text([3 * s, 0, 0.1, 0, 0], 150, 0.4)
    _write(f, [[r[c] for c in M.COLUMNS] for r in rows])
    st = M.pick_alternatives(str(f), suspects=sus)
    out = _read(f)
    assert st["suspects"] == 100 and st["vehicle"] == 80
    for r in out[100:140] + out[160:200]:
        assert r["pick"] == "-2" and r["rel_speed"] == "" and r["s"] == "" and r["yaw"] == "" and r["alts"] != "" and r["rms_px"] == "0.4000"
    for r in out[140:160]:                                                 # the road candidate, from the crawl on both sides
        assert r["pick"] == "1" and abs(float(r["rel_speed"]) * DT / s - 1.03) < 1e-3


def test_pick_is_the_same_on_a_rerun(tmp_path):
    f, s = _pickup_csv(tmp_path)
    sus = _sus()
    M.pick_alternatives(str(f), suspects=sus)
    once = f.read_bytes()
    st = M.pick_alternatives(str(f), suspects=sus)
    assert f.read_bytes() == once and st["restored"] == 20


def test_restore_drops_the_candidates_a_repick_added(tmp_path):
    f, s = _pickup_csv(tmp_path)
    rows = _read(f)
    rows[110]["alts"] = M._alt_text([3 * s, 0, 0.1, 0, 0], 150, 0.4)                                   # forced: below ALT_TRIGGER
    rows[110]["pick"] = "-2"
    rows[200]["alts"] = M._alt_text([s, 0, 0.1, 0, 0], 150, 0.9)                                       # forced: no candidate at all
    rows[200]["pick"] = "0"
    head = list(M.COLUMNS)
    raw = [[r[c] for c in head] for r in rows]
    n = M.restore_plain(raw, head, M.frame_interval(raw, head))
    assert n == 2
    assert raw[110][head.index("alts")] == "" and raw[110][head.index("pick")] == "" and raw[110][head.index("s")] == f"{3 * s:.4e}"
    assert raw[200][head.index("alts")] == ""
    assert raw[150][head.index("alts")] != ""                              # the motion step's own candidates stay


def test_first_pick_leaves_rows_without_a_pick_alone(tmp_path):
    """the motion step's pick: nothing was picked before, so nothing is restored and the plain rows stay byte for byte"""
    f, s = _pickup_csv(tmp_path)
    before = _read(f)
    st = M.pick_alternatives(str(f))
    assert "restored" not in st
    after = _read(f)
    assert [r["rel_speed"] for r in before[:140]] == [r["rel_speed"] for r in after[:140]]


def test_wide_reference_when_suspects_take_out_the_near_pairs(tmp_path):
    """3 s of suspects around a pair with candidates: within ALT_REF_S no clean pair, within ALT_REF_S_WIDE the crawl on both sides"""
    s = 1.0e-4
    rows = [_row(i, s) for i in range(1, 601)]
    alts = ";".join([M._alt_text([3 * s, 0, 0.1, 0, 0], 40, 0.7), M._alt_text([0.98 * s, 0, 0.1, 0, 0], 25, 0.3)])
    rows[300] = _row(301, 3 * s, rms=0.7, alts=alts)
    f = tmp_path / "motion.csv"
    _write(f, rows)
    t = np.array([float(r[1]) for r in rows])
    sus = np.abs(t - t[300]) <= 1.6
    sus[300] = False
    st = M.pick_alternatives(str(f), suspects=sus)
    out = _read(f)
    assert out[300]["pick"] == "1" and st["replaced"] == 1


def test_wide_reference_follows_a_braking_inside_the_suspects(tmp_path):
    """A38: Amalfi 2493 s. Clean pairs at s before a 4 s suspect run and at 0.7 s after it; in the middle the road fit reads 0.3 s (many inliers) and
    the vehicle's candidate reads 0.8 s, close to the line between the two sides. The road fit wins; a candidate the speed cannot reach (3 s) does not."""
    s = 1.0e-4
    rows = [_row(i, s if i <= 300 else 0.7 * s) for i in range(1, 601)]
    road, car = M._alt_text([0.3 * s, 0, 0.1, 0, 0], 45, 0.3), M._alt_text([0.8 * s, 0, 0.1, 0, 0], 20, 0.35)
    rows[300] = _row(301, 0.3 * s, rms=0.3, alts=";".join([road, car]))
    rows[301] = _row(302, 3 * s, rms=0.35, alts=";".join([M._alt_text([3 * s, 0, 0.1, 0, 0], 50, 0.35), M._alt_text([2.9 * s, 0, 0.1, 0, 0], 30, 0.3)]))
    f = tmp_path / "motion.csv"
    _write(f, rows)
    t = np.array([float(r[1]) for r in rows])
    sus = np.abs(t - t[300]) <= 2.0
    st = M.pick_alternatives(str(f), suspects=sus)
    out = _read(f)
    assert out[300]["pick"] == "0" and abs(float(out[300]["rel_speed"]) - 0.3 * s / DT) < 1e-9
    assert out[301]["pick"] == "-2" and out[301]["rel_speed"] == ""
    assert st["tube"] == 2
