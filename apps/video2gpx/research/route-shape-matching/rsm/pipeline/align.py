# SPDX-License-Identifier: AGPL-3.0-or-later
"""Dense heading alignment on the fixed path (refine step).

Once the streets are fixed (route search + local pass), only the timing along the path is open. The HMM gives it in cells of 40-80 m and with a node kink:
the map heading of a junction turn sits in one transition while the video spreads the turn over 20-30 m, so a hairpin split by a junction node is passed
late and then taken in 3 s; a roundabout passed straight nets zero inside one step; between curve anchors the smoother falls back to the global distance scale.

Here every 4 m nominal video sample is aligned to the path on a 2 m grid by a monotone Viterbi: advance ~ Normal(4 kappa, rel), emission Student-t of the video
heading increment against the path heading change over the advance, with the path heading smoothed ALONG THE PATH (across nodes, so a junction turn is a
curve like in the video). Gaps between tracks advance by their measured distance (standstills) or anything up to vmax x duration.
Heavy tail (K1, ALIGN_JUMP_ON): besides the Normal advance a sample may jump forward by anything up to ALIGN_JUMP_M at the fixed cost ALIGN_JUMP_LOGP (its
heading increment scored as on a straight). The odometry is the weaker witness: a scene cut the detector missed or a misread speed leaves the video short of
the map, and the curves after it must be able to place the position there instead of the advance prior spreading the shortfall over minutes.
Prototype: work/fable_timing/dp1d.py (FINDINGS "Timing in town").
"""
from __future__ import annotations

import numpy as np
from scipy.ndimage import gaussian_filter1d

from . import config as C


def meas_mode(P: dict) -> str:
    """the alignment measurement mode of a run: `--align-mode` (params key `align_mode`), else the config default"""
    m = P.get("align_mode")
    return m if m in C.ALIGN_MEAS_MODES else C.ALIGN_MEAS_MODE


def path_heading(xy: np.ndarray, smooth_m: float) -> np.ndarray:
    """heading (rad, counter-clockwise, unwrapped) of a path sampled every 1 m, smoothed along each connected piece (never across a disconnected cut jump)"""
    xy = np.asarray(xy, float)
    n = len(xy)
    if n < 2:
        return np.zeros(n)
    br = np.flatnonzero(np.hypot(*np.diff(xy, axis=0).T) > 5.0) + 1
    if len(br) > 0:
        edges = [0] + [int(x) for x in br] + [n]
        return np.concatenate([path_heading(xy[a:b], smooth_m) for a, b in zip(edges[:-1], edges[1:])])
    phi = np.unwrap(np.arctan2(np.gradient(xy[:, 1]), np.gradient(xy[:, 0])))
    return gaussian_filter1d(phi, smooth_m, mode="nearest")


def select_measurements(al: dict, xy: np.ndarray, s_prior_t=None, s_prior_s=None, mode: str | None = None,
                        info: dict | None = None) -> list[tuple[float, float, float, float | None]]:
    """Select (t, s, sd_m, huber_c) position measurements from an alignment dict for RTS fusion.
    In `posterior` mode: admits samples with posterior sd <= ALIGN_POST_MAX_SD_M (sharp curves) OR gentle bends with sd <= ALIGN_POST_BEND_MAX_SD_M
    where the smoothed path turns by at least ALIGN_POST_BEND_DEG over +-ALIGN_TURN_HALF_M (keeping straight valleys out), gated against s_prior if given;
    a sample beyond the gate is kept when its stretch is consistent (K3, consistent_far; needs al["piece"]).
    In `turns` mode: admits samples where the smoothed path turns by >= ALIGN_TURN_DEG.
    huber_c (K2): ALIGN_SHARP_HUBER_C for a sharp sample (posterior sd <= ALIGN_SHARP_SD_M, or every turn sample), else None (the fusion's default).
    info (optional): receives `used` (per sample: not dropped by the gate), `far_kept` and `far_dropped`."""
    mode = C.ALIGN_MEAS_MODE if mode is None else mode
    phs = path_heading(xy, C.ALIGN_SMOOTH_M)
    hw = int(C.ALIGN_TURN_HALF_M)
    sgi = np.clip(np.rint(al["s"]).astype(int), 0, len(phs) - 1)
    turn = np.degrees(np.abs(phs[np.minimum(sgi + hw, len(phs) - 1)] - phs[np.maximum(sgi - hw, 0)]))
    keep: list[tuple[float, float, float, float | None]] = []
    last = -1e9
    far = np.zeros(len(al["t"]), bool)
    if mode == "posterior" and "s_sd" in al:
        sdm = np.sqrt(al["s_sd"] ** 2 + C.ALIGN_POST_FLOOR_M ** 2) * C.ALIGN_POST_INFL
        if s_prior_t is not None and s_prior_s is not None:
            s_ref = np.interp(al["t"], s_prior_t, s_prior_s)
            far = np.abs(al["s"] - s_ref) > C.ALIGN_POST_GATE_M
            rescued = (consistent_far(al["s"], s_ref, al["s_sd"], al["piece"], phs) if C.ALIGN_CONSIST_ON and "piece" in al
                       else np.zeros(len(far), bool))
            if info is not None:
                info["far_dropped"] = int((far & ~rescued).sum()); info["far_kept"] = int((far & rescued).sum())
            far = far & ~rescued
        for t_, s_, sd_, raw, tu, f_ in zip(al["t"], al["s"], sdm, al["s_sd"], turn, far):
            ok_sd = (raw <= C.ALIGN_POST_MAX_SD_M) or (raw <= C.ALIGN_POST_BEND_MAX_SD_M and tu >= C.ALIGN_POST_BEND_DEG)
            if not f_ and ok_sd and s_ - last >= C.ALIGN_MEAS_EVERY_M:
                keep.append((float(t_), float(s_), float(sd_), C.ALIGN_SHARP_HUBER_C if raw <= C.ALIGN_SHARP_SD_M else None))
                last = float(s_)
    else:
        for t_, s_, tu in zip(al["t"], al["s"], turn):
            if tu >= C.ALIGN_TURN_DEG and s_ - last >= C.ALIGN_MEAS_EVERY_M:
                keep.append((float(t_), float(s_), float(C.ALIGN_MEAS_SD_M), C.ALIGN_SHARP_HUBER_C))
                last = float(s_)
    if info is not None:
        info["used"] = ~far
    return keep


def _tlog(r, s, nu):
    return -(nu + 1) / 2 * np.log1p((r / s) ** 2 / nu) - np.log(s)


def observations(tracks, a_ang: float, gap_nom: list | None):
    """-> list of (t, dth or None, gap seconds, measured gap nominal metres or None); dth None marks the jump over a gap (also before the first track)"""
    obs = []
    prev_t = None
    for i, k in enumerate(tracks):
        t, th = np.asarray(k["t"], float), a_ang * np.asarray(k["th"], float)
        g = gap_nom[i] if gap_nom is not None and i < len(gap_nom) else None
        obs.append((float(t[0]), None, 0.0 if prev_t is None else float(t[0] - prev_t), g))
        dth = np.diff(th)
        obs.extend((float(a), float(b), 0.0, None) for a, b in zip(t[1:], dth))
        prev_t = float(t[-1])
    return obs


def align(sg: np.ndarray, xy: np.ndarray, tracks, kappa: float, a_ang: float, s_prior_t, s_prior_s, gap_nom=None, ds_nom: float = 4.0) -> dict | None:
    """-> dict(t, s) per video sample (monotone in s) or None. sg / xy: path on a 1 m arc grid; s_prior_*: a rough s(t) (the HMM route) for the start only."""
    if not tracks:
        return None
    ph_full = path_heading(xy, C.ALIGN_SMOOTH_M)
    DS = C.ALIGN_DS
    grid = np.arange(0.0, sg[-1], DS)
    N = len(grid)
    if N < 10:
        return None
    ph = np.interp(grid, sg, ph_full)
    obs = observations(tracks, a_ang, gap_nom)
    step = ds_nom * kappa
    amax = int(np.ceil(step * 2.2 / DS))
    if amax > 250:
        return None
    adv = np.arange(amax + 1)
    lp = -0.5 * ((adv * DS - step) / (C.ALIGN_REL * step)) ** 2
    v_med = float(np.median(np.concatenate([np.diff(k["s"]) / np.maximum(np.diff(k["t"]), 1e-3) for k in tracks]))) * kappa
    vmax = max(C.ALIGN_VMAX, 2.5 * v_med)
    sig0, beta, nu = np.radians(C.ALIGN_SIG0_DEG), C.ALIGN_BETA, C.ALIGN_NU
    s0 = float(np.interp(obs[0][0], s_prior_t, s_prior_s))
    a = -0.5 * ((grid - s0) / 60.0) ** 2
    NEG = -1e18
    bp = np.zeros((len(obs), N), np.uint8)
    bp_gap = {}
    bp_jump = {}                                        # j -> (cells, advance) where the best move into the cell is a jump (bp = JUMP there)
    WJ = jump_cells(DS)
    # path heading change for every advance, once
    dphi = [np.zeros(N)] + [np.concatenate([np.zeros(d), ph[d:] - ph[:-d]]) for d in adv[1:]]
    sd = [sig0 + beta * np.abs(x) for x in dphi]
    for j in range(1, len(obs)):
        tj, dth, gap, gmeas = obs[j]
        best = np.full(N, NEG)
        if dth is None:
            arg = np.zeros(N, np.int32)
            if gmeas is not None:                       # measured gap (standstill): advance ~ Normal(kappa x measured, 30 % + 10 m)
                mu = gmeas * kappa
                sdg = 0.3 * mu + 10.0
                W = int(np.ceil((mu + 4 * sdg) / DS))
                for d in range(W + 1):
                    c = np.full(N, NEG)
                    c[d:] = a[:N - d] - 0.5 * ((d * DS - mu) / sdg) ** 2
                    u = c > best; best[u] = c[u]; arg[u] = d
            else:                                       # unmeasured: anything up to vmax x duration
                W = int(np.ceil(gap * vmax / DS)) + 1
                best, arg = _window_max(a, W)
            bp_gap[j] = arg
            a = best
            continue
        arg = np.zeros(N, np.uint8)
        for i, d in enumerate(adv):
            c = np.full(N, NEG)
            c[d:] = a[:N - d] + lp[i] + _tlog(dth - dphi[i][d:], sd[i][d:], nu)
            u = c > best; best[u] = c[u]; arg[u] = d
        if WJ > amax:
            sh = amax + 1                               # jumps only beyond the normal advance: amax + 1 .. WJ cells
            a_sh = np.full(N, NEG)
            a_sh[sh:] = a[:N - sh]
            jb, ja = _window_max(a_sh, WJ - sh)
            ja = ja + sh
            jb = jb + C.ALIGN_JUMP_LOGP + _tlog(dth, sig0, nu)
            u = jb > best
            if u.any():
                best[u] = jb[u]; arg[u] = JUMP
                cells = np.flatnonzero(u)
                bp_jump[j] = (cells, ja[cells].astype(np.int32))
        a = best - best.max()
        bp[j] = arg
    c = int(np.argmax(a))
    path = np.zeros(len(obs), np.int64)
    path[-1] = c
    jumps = []                                          # (sample index after the jump, jump in m beyond the Normal advance)
    for j in range(len(obs) - 1, 0, -1):
        if j in bp_gap:
            d = bp_gap[j][path[j]]
        elif bp[j][path[j]] == JUMP:
            cells, ja = bp_jump[j]
            d = ja[np.searchsorted(cells, path[j])]
            jumps.append((j, float(d * DS - step)))
        else:
            d = bp[j][path[j]]
        path[j - 1] = path[j] - int(d)
    out = dict(t=np.array([o[0] for o in obs]), s=grid[path], n_obs=len(obs), n_gaps=len(bp_gap), n_gaps_measured=int(sum(o[3] is not None for o in obs)),
               n_jumps=len(jumps), jumps=sorted(jumps))
    if C.ALIGN_POST_BAND_M > 0:
        a0 = -0.5 * ((grid - s0) / 60.0) ** 2
        out["s_mean"], out["s_sd"] = band_posterior(ph, obs, path, a0, DS, step, kappa, vmax, amax, sig0, beta, nu, int(round(C.ALIGN_POST_BAND_M / DS)))
    return out


def band_posterior(ph, obs, path, a0, DS, step, kappa, vmax, amax, sig0, beta, nu, B):
    """How sure the alignment is at each sample: forward-backward on the same lattice as align(), restricted to +-B grid cells around the Viterbi path.
    In a curve the heading pins the position (narrow posterior); on a straight every shift fits about equally well and the posterior widens to what the advance
    prior allows between the curves on both sides. -> (mean m, sd m) per observation. Mass beyond the band is cut off, so the sd is at most about B x DS / 2."""
    N, J = len(ph), len(obs)
    WJ = jump_cells(DS)
    off = np.arange(-B, B + 1)
    idx = path[:, None] + off[None, :]
    valid = (idx >= 0) & (idx < N)
    idc = np.clip(idx, 0, N - 1)

    def trans(j):
        _, dth, gap, gmeas = obs[j]
        d = idx[j][:, None] - idx[j - 1][None, :]                       # advance in cells, target i x source k
        if dth is None:
            if gmeas is not None:
                mu = gmeas * kappa
                L = -0.5 * ((d * DS - mu) / (0.3 * mu + 10.0)) ** 2
            else:
                L = np.where(d <= int(np.ceil(gap * vmax / DS)) + 1, 0.0, -np.inf)
            L = np.where(d >= 0, L, -np.inf)
        else:
            dp = ph[idc[j]][:, None] - ph[idc[j - 1]][None, :]
            L = -0.5 * ((d * DS - step) / (C.ALIGN_REL * step)) ** 2 + _tlog(dth - dp, sig0 + beta * np.abs(dp), nu)
            L = np.where((d >= 0) & (d <= amax), L, -np.inf)
            if WJ > amax:                                               # K1: the forward jump of align()
                Lj = np.where((d > amax) & (d <= WJ), C.ALIGN_JUMP_LOGP + _tlog(dth, sig0, nu), -np.inf)
                L = np.maximum(L, Lj)
        L[~valid[j], :] = -np.inf
        L[:, ~valid[j - 1]] = -np.inf
        return L

    def lse(M, axis):
        m = M.max(axis=axis, keepdims=True)
        m = np.where(np.isfinite(m), m, 0.0)
        with np.errstate(divide="ignore"):
            return (np.log(np.exp(M - m).sum(axis=axis, keepdims=True)) + m).squeeze(axis)

    fa = np.empty((J, len(off)))
    fa[0] = np.where(valid[0], a0[idc[0]], -np.inf)
    fa[0] -= fa[0].max()
    for j in range(1, J):
        f = lse(trans(j) + fa[j - 1][None, :], 1)
        mx = f.max()
        fa[j] = f - mx if np.isfinite(mx) else np.where(valid[j], 0.0, -np.inf)    # band lost the path (should not happen): restart flat
    mean, sd = np.empty(J), np.empty(J)
    bk = np.where(valid[J - 1], 0.0, -np.inf)
    for j in range(J - 1, -1, -1):
        lp = fa[j] + bk
        lp = lp - lp.max() if np.isfinite(lp.max()) else np.where(valid[j], 0.0, -np.inf)
        w = np.exp(lp)
        w /= w.sum()
        x = idx[j] * DS
        mean[j] = float((w * x).sum())
        sd[j] = float(np.sqrt(max((w * (x - mean[j]) ** 2).sum(), 0.0)))
        if j > 0:
            b = lse(trans(j) + bk[:, None], 0)
            mx = b.max()
            bk = b - mx if np.isfinite(mx) else np.where(valid[j - 1], 0.0, -np.inf)
    return mean, sd


def consistent_far(s: np.ndarray, s_ref: np.ndarray, s_sd: np.ndarray, piece: np.ndarray, phs: np.ndarray) -> np.ndarray:
    """K3: which alignment samples beyond ALIGN_POST_GATE_M from the HMM route are kept anyway. The HMM route takes its distance from the odometry, so a
    gate against it drops exactly the curve evidence that would correct a misread speed or a missed cut. A run of consecutive far samples is kept when
      - it lies inside one piece between scene cuts and starts after a sample within the gate in the same piece (a wrong start of the alignment has
        nothing before it and stays dropped),
      - it never leaves the HMM route by more than ALIGN_CONSIST_MAX_M,
      - its sharp samples (posterior sd <= ALIGN_POST_MAX_SD_M) span at least ALIGN_CONSIST_MIN_TURN_DEG of path heading change (phs: path heading per metre,
        rad): several curves agree on the shift, not one,
      - and it is bracketed by a sample within the gate after it in the same piece; or it runs to the end of its piece (missed cuts shortly before a
        detected one: nothing after it can confirm it), and then its sharp samples span at least ALIGN_CONSIST_END_TURN_DEG while the HMM route over the
        same samples turns at most ALIGN_CONSIST_END_REF_SHARE of that: the video's curves lie on the alignment's path and not on the HMM route.
    s, s_ref, s_sd, piece: per sample (alignment position, HMM route position, posterior sd, piece index). -> bool mask (True = a far sample to keep)"""
    s, s_ref, s_sd, piece = (np.asarray(x) for x in (s, s_ref, s_sd, piece))
    off = np.abs(s - s_ref)
    far = off > C.ALIGN_POST_GATE_M
    keep = np.zeros(len(s), bool)
    i, n = 0, len(s)
    while i < n:
        if not far[i]:
            i += 1
            continue
        j = i
        while j < n and far[j] and piece[j] == piece[i]:
            j += 1
        before = i > 0 and not far[i - 1] and piece[i - 1] == piece[i]
        after = j < n and not far[j] and piece[j] == piece[i]
        to_end = j == n or piece[j] != piece[i]
        sharp = np.flatnonzero(s_sd[i:j] <= C.ALIGN_POST_MAX_SD_M) + i
        if before and (after or to_end) and off[i:j].max() <= C.ALIGN_CONSIST_MAX_M and len(sharp) >= 2:
            turn = _turn_deg(phs, s[sharp])
            if after and turn >= C.ALIGN_CONSIST_MIN_TURN_DEG:
                keep[i:j] = True
            elif to_end:
                t_al, t_ref = _turn_steps_deg(phs, s[sharp], s_ref[sharp])
                if t_al >= C.ALIGN_CONSIST_END_TURN_DEG and t_ref <= C.ALIGN_CONSIST_END_REF_SHARE * t_al:
                    keep[i:j] = True
        i = j
    return keep


def _turn_deg(phs: np.ndarray, s: np.ndarray) -> float:
    """path heading change (deg, absolute, summed per metre) of the map line between the smallest and the largest of the positions s"""
    a = int(np.clip(np.rint(s.min()), 0, len(phs) - 1)); b = int(np.clip(np.rint(s.max()), 0, len(phs) - 1))
    return float(np.degrees(np.sum(np.abs(np.diff(phs[a:b + 1]))))) if b > a else 0.0


def _turn_steps_deg(phs: np.ndarray, s: np.ndarray, s_ref: np.ndarray) -> tuple[float, float]:
    """path heading change (deg, absolute) of the map line along two paths over the same samples, summed over consecutive samples; a step in which
    either path moves more than ALIGN_POST_GATE_M is a jump (a cut, or the HMM route interpolated across one) and counts for neither"""
    hd = lambda x: np.degrees(np.concatenate([[0.0], np.cumsum(np.abs(np.diff(phs)))]))[np.clip(np.rint(x).astype(int), 0, len(phs) - 1)]
    d_al, d_ref = np.abs(np.diff(hd(s))), np.abs(np.diff(hd(s_ref)))
    ok = (np.abs(np.diff(s)) <= C.ALIGN_POST_GATE_M) & (np.abs(np.diff(s_ref)) <= C.ALIGN_POST_GATE_M)
    return float(d_al[ok].sum()), float(d_ref[ok].sum())


JUMP = 255                 # backpointer marker of a jump (align() returns None for amax > 250, so 255 is never a normal advance)


def jump_cells(DS: float) -> int:
    """K1: the widest forward jump of one sample in grid cells (0 = off)"""
    return int(np.ceil(C.ALIGN_JUMP_M / DS)) if C.ALIGN_JUMP_ON and C.ALIGN_JUMP_M > 0 else 0


def _window_max(a: np.ndarray, W: int):
    """best[i] = max(a[i-W .. i]), arg[i] = i - argmax position (the advance), exact, O(N log W)"""
    N = len(a)
    val, pos = a.copy(), np.arange(N)
    span = 1
    while span <= W:
        sh = min(span, W + 1 - span)
        if sh <= 0:
            break
        v2 = np.full(N, -np.inf); p2 = np.zeros(N, np.int64)
        v2[sh:] = val[:-sh]; p2[sh:] = pos[:-sh]
        u = v2 > val
        val = np.where(u, v2, val); pos = np.where(u, p2, pos)
        span += sh
    return val, (np.arange(N) - pos).astype(np.int32)
