# SPDX-License-Identifier: AGPL-3.0-or-later
"""Traffic that wins a clean road fit, found by the yaw (A37, 2026-11-30).

A vehicle that fills the road area can win the road-flow fit with a CLEAN rms: Amalfi LnUHU2pJVjA 3851.3-3853 s, an oncoming pickup at a
narrow bend while the car crawls, fitted at 0.36-0.47 px (below vmsx.motion.ALT_TRIGGER). The pair got no candidates, read 3-4 x the crawl and,
being clean, pulled the reference of the neighbouring picks onto the pickup too (speed 3.9 m/s instead of about 1, roll -24 deg).

The cue: the yaw of such a fit is the vehicle's, not the camera's, so it contradicts the yaw of the far features above the horizon (rotation
step). Per far window (k frames) the road-flow yaw as the motion step picked it (rebuilt from the csv: `vmsx.motion.write_plain`, then the pick) and
the far yaw, both in px per second at 360 rows; a window is flagged when |vms - far| > DEV_PX and > REL x max(|far|, FLOOR_PX). A run of at least
MIN_RUN flagged windows is a suspect span, extended by EXTEND_S after its end: the vehicle that disturbs the yaw is still in the road area a moment
later while its yaw happens to agree (the pickup: +7 against +6 deg/s from 3852.25 s on, the speed still wrong to 3853 s).

The picked yaw, not the plain one: where the rms trigger already gave a road candidate the pair carries the road's yaw and is left alone
(with the plain yaw Amalfi flagged 132 s instead of 71 s, mostly traffic the pick had already solved). On Amalfi (2026-11-30) 79 spans, 71 s before the extension; the 16 longest all show a vehicle close in the road area (oncoming cars, a bus,
motorcycles). The focus of expansion (-c / s) was tried first and dropped: it leaves its usual column in every tight curve too (429 s of the
speed moved, nearly all empty hairpins). The thresholds were 4 deg/s and 2 deg/s at Amalfi's f_eff 325 px, in image units 23 and 11 px/s.

The pairs inside the spans are re-picked (vmsx.interpret.repick): no clean pairs of the pick reference, candidates where they had none, and
`pick` -2 (fit emptied) where no candidate is at the road speed. Effect on Amalfi: the pickup read at the crawl; 39 s of the 1-s speed moved
more than 15 % in 46 stretches, distance -0.05 %; of the 10 largest other changes 8 remove a speed spike at a close vehicle.
"""
from __future__ import annotations

import numpy as np

DEV_PX = 23.0
REL = 1.5
FLOOR_PX = 11.0
MIN_RUN = 2
EXTEND_S = 1.0


def flagged(far_px_s: np.ndarray, vms_px_s: np.ndarray) -> np.ndarray:
    """bool per window: the road-flow yaw contradicts the far yaw (px/s at 360 rows; NaN where either is missing: not flagged)"""
    far, vms = np.asarray(far_px_s, float), np.asarray(vms_px_s, float)
    e = np.abs(vms - far)
    ok = np.isfinite(e)
    return ok & (np.where(ok, e, 0) > DEV_PX) & (np.where(ok, e, 0) > REL * np.maximum(np.abs(np.nan_to_num(far)), FLOOR_PX))


def spans(ta: np.ndarray, tb: np.ndarray, flag: np.ndarray) -> list[tuple[float, float]]:
    """the suspect spans (video seconds): runs of at least MIN_RUN flagged windows [ta, tb], the end extended by EXTEND_S"""
    f = np.asarray(flag, bool)
    e = np.diff(np.concatenate([[0], f.astype(np.int8), [0]]))
    out = []
    for a, b in zip(np.flatnonzero(e == 1), np.flatnonzero(e == -1)):
        if b - a >= MIN_RUN:
            out.append((float(ta[a]), float(tb[b - 1]) + EXTEND_S))
    return out


def suspects_at(t: np.ndarray, sp: list[tuple[float, float]]) -> np.ndarray:
    """bool per time t: inside one of the spans"""
    t = np.asarray(t, float)
    out = np.zeros(len(t), bool)
    if not sp:
        return out
    a = np.array([x[0] for x in sp])
    b = np.array([x[1] for x in sp])
    o = np.argsort(a)
    a, b = a[o], np.maximum.accumulate(b[o])
    j = np.searchsorted(a, t, side="right") - 1
    ok = j >= 0
    out[ok] = t[ok] <= b[j[ok]]
    return out


def of_series(S) -> tuple[np.ndarray, np.ndarray]:
    """(far, vms) yaw per window of a farrot series in px per second at 360 rows; far NaN where the window has no far fit"""
    wdt = float(S.meta["k"]) / float(S.meta["fps"])
    far = np.where(S.src == 0, S.dth_far, np.nan) * S.f / wdt
    vms = S.vms * S.f / wdt
    return far, vms
