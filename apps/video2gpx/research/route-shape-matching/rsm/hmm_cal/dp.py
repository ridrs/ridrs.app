# SPDX-License-Identifier: AGPL-3.0-or-later
"""Exact inference of the dense road HMM (numpy only): Viterbi (route), forward score (evidence), forward-backward (posterior per time).

Model. State x_j = cell of the grid at step j. Prior of x_0: uniform (no anchor). Per step j (distance step of rsm.hmm.seq):
  transition   x_{j-1} -> x_j along the road in k = 1..K cells: path length D (centre to centre) ~ Normal(mu_j, sd_j), mu_j = kappa * mu_nom * (1 + b max(v - 3, 0)),
               sd_j = sqrt((rel_j mu_j)^2 + (floor h)^2); a U-turn onto the reverse twin edge costs pen_uturn (nats); at nodes every out-edge is allowed.
  emission     (steps with vms data) a * dth_j  against  dphi = road heading change over the same path, residual r ~ Student-t(nu) with
               scale sd_e = sqrt(sig0^2 + (beta dphi)^2). INCREMENTS, so a slow heading offset or drift costs almost nothing.
  gap steps    no emission, wider advance window.
Nothing is pruned: every cell is alive at every step.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from rsm.hmm.grid import Grid, check_budget, ckpt_block
from rsm.hmm.seq import Steps
from . import _native as _N

NEG = np.float32(-np.inf)
STEP_OK_HOOK = None   # callable(grid, st, step_ok) -> step_ok with the user anchors merged in (rsm.pipeline.anchors.activate); None: off
FRAME_PRIOR_HOOK = None   # callable(grid) -> (start log prior, end log prior) per cell, each or None (rsm.pipeline.hints.activate_frame_cost, A30); None: off


@dataclass
class Par:
    a_ang: float = 1.0      # multiplies the vms heading increments (= 449 / f_eff for the stored tracks)
    kappa: float = 1.0      # nominal -> map distance
    b_speed: float = 0.0    # speed slope of the distance scale (v3)
    sig0: float = np.radians(2.5)
    beta: float = 0.2
    nu: float = 3.0
    floor_frac: float = 0.25  # distance noise floor as a fraction of the grid size
    rel: float = 0.2
    sv: float = np.radians(4.5)         # vms increment noise (rad), scaled by a_ang in the emission scale: sd_e^2 = (a sv)^2 + sig0^2 + (beta dphi)^2
    slot_bits: int = 10  # COPY of rsm.hmm.dp: 16-bit backpointers (group << 10 | slot) because K = 7 gives in-degrees above 63
    # U-turn without a video reversal (fix R1, rsm.pipeline.config UTURN_PAR): an entry whose path contains a U-turn (grid Group.ut) costs ut_extra nats MORE at
    # step j when the video heading range (max - min of the cumulative a * dth) over the steps within +-ut_win_m nominal metres of step j stays below
    # ut_video_deg. A window with a step without heading (NaN dth) is unknown: no extra cost. ut_extra 0 = off (the model before).
    ut_extra: float = 0.0
    ut_video_deg: float = 135.0
    ut_win_m: float = 60.0


class Prepared:
    """per-group static terms of the emission (scale and normalisation) for given (sig0, beta, nu)"""

    def __init__(self, grid: Grid, par: Par):
        self.grid, self.par = grid, par
        self.ls, self.is2, self.loc = [], [], []
        for gr in grid.groups:
            sd = np.sqrt((par.a_ang * par.sv) ** 2 + par.sig0 ** 2 + (par.beta * gr.dphi.astype(np.float64)) ** 2)
            self.ls.append((-np.log(sd)).astype(np.float32))
            self.is2.append((1.0 / (sd ** 2 * par.nu)).astype(np.float32))
            if len(gr.starts):
                loc = np.arange(gr.n) - gr.starts[gr.blk]
                if loc.max() >= (1 << par.slot_bits) - 1:
                    raise MemoryError(f"in-degree {loc.max()+1} > {1<<par.slot_bits}: backpointer slot does not fit")
                self.loc.append(loc.astype(np.uint16))
            else:
                self.loc.append(np.zeros(0, np.uint16))
        self.c1 = np.float32((par.nu + 1) / 2)
        sd = np.sqrt(par.sig0 ** 2)
        self.floor = par.floor_frac * grid.h


def ut_cost(par: Par, st: Steps) -> np.ndarray:
    """(T,) extra U-turn cost (nats, >= 0) of every step: par.ut_extra where the video does not reverse around the step, else 0"""
    out = np.zeros(st.T, np.float32)
    if par.ut_extra <= 0 or st.T < 2:
        return out
    dth = np.asarray(st.dth, np.float64).copy()
    dth[0] = 0.0
    nan = np.isnan(dth); nan[0] = False
    H = np.concatenate([[0.0], np.cumsum(np.where(nan, 0.0, par.a_ang * dth))])   # heading BEFORE step i is H[i], after it H[i + 1]
    mu = np.asarray(st.mu, np.float64).copy(); mu[0] = 0.0
    x = np.cumsum(mu)                                                         # nominal metres at the end of step i
    xc = x - 0.5 * mu
    lo = np.searchsorted(x, xc - par.ut_win_m, side="left")
    hi = np.searchsorted(x, xc + par.ut_win_m, side="right")
    cn = np.concatenate([[0], np.cumsum(nan)])
    thr = np.radians(par.ut_video_deg)
    for j in range(1, st.T):
        a, b = max(int(lo[j]), 1), min(max(int(hi[j]), j + 1), st.T)          # steps a..b-1 (always includes j)
        if cn[b] - cn[a] > 0:
            continue
        seg = H[a:b + 1]
        if seg.max() - seg.min() < thr:
            out[j] = par.ut_extra
    return out


def _step_terms(pre: Prepared, st: Steps, j: int):
    """-> (mu, sd, dth) of step j. Also sets pre._ute (the extra U-turn cost of this step, see ut_cost) for the _cand calls that follow (every caller,
    rsm.pipeline.steps_c and rsm.refine.post included, calls _step_terms(j) right before the _cand calls of step j)"""
    par = pre.par
    if par.ut_extra > 0:
        c = getattr(pre, "_ute_cache", None)
        if c is None or c[0] is not st:
            c = (st, ut_cost(par, st))
            pre._ute_cache = c
        pre._ute = float(c[1][j])
    else:
        pre._ute = 0.0
    mu = par.kappa * st.mu[j] * (1.0 + par.b_speed * max(st.v[j] - 3.0, 0.0))
    sd = np.sqrt((max(par.rel, st.rel[j]) * mu) ** 2 + pre.floor ** 2)
    dth = None if np.isnan(st.dth[j]) else np.float32(par.a_ang * st.dth[j])
    return mu, sd, dth


def _cand(pre: Prepared, gi: int, mu: float, sd: float, dth, a_src: np.ndarray, view: str = "f"):
    """log-weight of the entries of group gi (forward view: aligned with gr.src; backward: b_ arrays), WITHOUT the state score"""
    gr = pre.grid.groups[gi]
    D, dp, w = (gr.D, gr.dphi, gr.w) if view == "f" else (gr.b_D, gr.b_dphi, gr.b_w)
    z = (D - np.float32(mu)) / np.float32(sd)
    lt = -0.5 * z * z - np.float32(np.log(sd))
    lt += w
    ute = getattr(pre, "_ute", 0.0)
    if ute > 0:
        lt -= np.float32(ute) * (gr.ut if view == "f" else gr.b_ut)
    if dth is not None:
        ls, is2 = pre.ls[gi], pre.is2[gi]
        if view != "f":
            ls, is2 = pre.b_ls[gi], pre.b_is2[gi]
        r = dth - dp
        lt += ls - pre.c1 * np.log1p(r * r * is2)
    return lt


def _skip(gr, mu, sd) -> bool:
    if gr.n == 0:
        return True
    dmin = getattr(gr, "d_min", None)
    dmax = getattr(gr, "d_max", None)
    if dmin is None or dmax is None:
        return bool(gr.D.max() < mu - 6 * sd or gr.D.min() > mu + 6 * sd)
    return bool(dmax < mu - 6 * sd or dmin > mu + 6 * sd)


def _prep_border(pre: Prepared):
    """permutation from the dst-sorted view to the src-sorted view for every group"""
    pre._border = []
    pre.b_ls, pre.b_is2 = [], []
    for gi, gr in enumerate(pre.grid.groups):
        o = gr.border
        pre._border.append(o)
        pre.b_ls.append(pre.ls[gi][o]); pre.b_is2.append(pre.is2[gi][o])


def viterbi_scan(grid: Grid, base_par: Par, st: Steps, a_angs, start_ok=None, end_ok=None, step_ok: dict | None = None, threads: int = 3) -> np.ndarray | None:
    """native batched Viterbi scan (no backpointers) for a list of a_ang values on one Grid; returns None if native backend is unavailable"""
    if not _N.available():
        return None
    if STEP_OK_HOOK is not None:
        step_ok = STEP_OK_HOOK(grid, st, step_ok)
    s_lp, e_lp = FRAME_PRIOR_HOOK(grid) if FRAME_PRIOR_HOOK is not None else (None, None)
    return _N.viterbi_scan(grid, base_par, st, a_angs, start_ok=start_ok, end_ok=end_ok, step_ok=step_ok, s_lp=s_lp, e_lp=e_lp, threads=threads)


def _viterbi_step(pre: Prepared, grid: Grid, st: Steps, a: np.ndarray, j: int, is_jump, step_ok, need_code: bool):
    N = grid.N
    if is_jump is not None and is_jump[j]:
        best_prev = int(np.argmax(a))
        m_prev = a[best_prev]
        new = np.full(N, m_prev if np.isfinite(m_prev) else NEG, np.float32)
        if step_ok and j in step_ok:
            new = np.where(step_ok[j], new, NEG).astype(np.float32)
        return new, None, best_prev
    mu, sd, dth = _step_terms(pre, st, j)
    new = np.full(N, NEG, np.float32)
    code = np.full(N, 65535, np.uint16) if need_code else None
    for gi, gr in enumerate(grid.groups):
        if _skip(gr, mu, sd):
            continue
        cand = a[gr.src] + _cand(pre, gi, mu, sd, dth, a)
        m = np.maximum.reduceat(cand, gr.starts)
        if need_code:
            eq = cand == m[gr.blk]
            slot = np.minimum.reduceat(np.where(eq, pre.loc[gi], np.uint16(65535)), gr.starts)
            better = m > new[gr.ud]
            bu = gr.ud[better]
            code[bu] = (np.uint16(gi) << np.uint16(pre.par.slot_bits)) | slot[better]
            new[bu] = m[better]
        else:
            new[gr.ud] = np.maximum(new[gr.ud], m)
    if step_ok and j in step_ok:
        new = np.where(step_ok[j], new, NEG).astype(np.float32)
    return new, code, -1


def viterbi(pre: Prepared, st: Steps, backptr: bool = False, log_every: int = 0, start_ok=None, end_ok=None, step_ok: dict | None = None, block: int | None = None):
    """-> dict(score = best total log score, cell_path (T,) or None). Score has no initial prior constant.
    start_ok / end_ok (optional bool arrays over the cells): the path must start in / end in these cells (area hints). If no path satisfies them, score = -inf and cell_path None.
    step_ok (optional {step j: bool array over the cells}): the path must be in these cells at step j (anchors inside the video; j = 0 acts like start_ok).
    backptr=True uses sqrt(T) block checkpointing (O(N sqrt(T)) memory, bit-identical to full backpointer storage)."""
    grid = pre.grid
    if STEP_OK_HOOK is not None:
        step_ok = STEP_OK_HOOK(grid, st, step_ok)
    N, T = grid.N, st.T
    if backptr:
        check_budget(N, T, bp_bytes=2, forward_backward=False, checkpointed=True)
    s_lp, e_lp = FRAME_PRIOR_HOOK(grid) if FRAME_PRIOR_HOOK is not None else (None, None)
    if _N.available():
        return _N.viterbi_one(pre, st, backptr=backptr, start_ok=start_ok, end_ok=end_ok, step_ok=step_ok, s_lp=s_lp, e_lp=e_lp, block=block)
    a = np.zeros(N, np.float32) if start_ok is None else np.where(start_ok, np.float32(0), NEG).astype(np.float32)
    if step_ok and 0 in step_ok:
        a = np.where(step_ok[0], a, NEG).astype(np.float32)
    if s_lp is not None:
        a = (a + s_lp).astype(np.float32)
    B = ckpt_block(T) if block is None else max(1, int(block))
    use_ckpt = backptr and T > 2 and B < T - 1
    is_jump = st.jump
    jump_src = np.full(T, -1, np.int32) if backptr else None
    if use_ckpt:
        M = (T - 2) // B + 1
        ckpts = np.empty((M, N), np.float32)
        ckpts[0] = a
        bps = None
    else:
        ckpts = None
        bps = [] if backptr else None
    for j in range(1, T):
        a, code, jprev = _viterbi_step(pre, grid, st, a, j, is_jump, step_ok, need_code=bool(backptr and not use_ckpt))
        if backptr and jprev >= 0:
            jump_src[j] = jprev
        if use_ckpt:
            if j < T - 1 and j % B == 0:
                ckpts[j // B] = a
        elif backptr:
            bps.append(code)
    if end_ok is not None:
        a = np.where(end_ok, a, NEG).astype(np.float32)
    if e_lp is not None:
        a = (a + e_lp).astype(np.float32)
    c = int(np.argmax(a))
    if not np.isfinite(a[c]):
        return dict(score=float("-inf"), final_cell=-1, cell_path=None)
    # Jacobian: the data are the vms increments dth, the residual is a * dth - dphi, so every emitting step adds log a to the density of the data
    jac = float(np.count_nonzero(~np.isnan(st.dth[1:])) * np.log(pre.par.a_ang))
    out = dict(score=float(a[c]) + jac, final_cell=c, cell_path=None)
    if backptr:
        path = np.empty(T, np.int64)
        path[-1] = c
        mask = (1 << pre.par.slot_bits) - 1
        if use_ckpt:
            broken = False
            for b in range(M - 1, -1, -1):
                t0 = b * B
                t1 = min(t0 + B, T - 1)
                a_blk = ckpts[b]
                blk_bps = []
                for j in range(t0 + 1, t1 + 1):
                    a_blk, code, _ = _viterbi_step(pre, grid, st, a_blk, j, is_jump, step_ok, need_code=True)
                    blk_bps.append(code)
                for j in range(t1, t0, -1):
                    if jump_src[j] >= 0:
                        c = int(jump_src[j])
                        path[j - 1] = c
                        continue
                    cd = int(blk_bps[j - t0 - 1][c])
                    if cd == 65535:
                        path[:j] = -1
                        broken = True
                        break
                    gr = grid.groups[cd >> pre.par.slot_bits]
                    c = int(gr.src[gr.starts[gr.first[c]] + (cd & mask)])
                    path[j - 1] = c
                if broken:
                    break
        else:
            for j in range(T - 1, 0, -1):
                if jump_src[j] >= 0:
                    c = int(jump_src[j])
                    path[j - 1] = c
                    continue
                cd = int(bps[j - 1][c])
                if cd == 65535:
                    path[:j] = -1
                    break
                gr = grid.groups[cd >> pre.par.slot_bits]
                c = int(gr.src[gr.starts[gr.first[c]] + (cd & mask)])
                path[j - 1] = c
        out["cell_path"] = path
    return out


def _lse_reduce(cand, starts, blk):
    m = np.maximum.reduceat(cand, starts)
    ms = np.where(np.isfinite(m), m, np.float32(0))
    s = np.add.reduceat(np.exp(cand - ms[blk]), starts)
    return ms + np.log(np.maximum(s, np.float32(1e-38))), np.isfinite(m)


def _fb_fwd_step(pre: Prepared, fb_c, grid: Grid, st: Steps, a: np.ndarray, j: int, is_jump, step_ok):
    N = grid.N
    if is_jump is not None and is_jump[j]:
        mx_a = a.max()
        new = np.full(N, np.float32(-np.log(N)) if np.isfinite(mx_a) else NEG, np.float32)
    else:
        mu, sd, dth = _step_terms(pre, st, j)
        if fb_c is not None:
            new = fb_c.forward_step(a, mu, sd, dth)
        else:
            new = np.full(N, NEG, np.float32)
            for gi, gr in enumerate(grid.groups):
                if _skip(gr, mu, sd):
                    continue
                cand = a[gr.src] + _cand(pre, gi, mu, sd, dth, a)
                lse, ok = _lse_reduce(cand, gr.starts, gr.blk)
                lse = np.where(ok, lse, NEG)
                tmp = np.full(N, NEG, np.float32)
                tmp[gr.ud] = lse
                new = np.logaddexp(new, tmp)
    if step_ok and j in step_ok:
        new = np.where(step_ok[j], new, NEG).astype(np.float32)
    mx = new.max()
    c = mx + np.log(np.exp(new - mx).sum())
    return new - c, float(c)


def _fb_bwd_step(pre: Prepared, fb_c, grid: Grid, st: Steps, beta: np.ndarray, j: int, is_jump):
    N = grid.N
    if is_jump is not None and is_jump[j]:
        return np.zeros(N, np.float32) if np.isfinite(beta.max()) else np.full(N, NEG, np.float32)
    mu, sd, dth = _step_terms(pre, st, j)
    if fb_c is not None:
        nb = fb_c.backward_step(beta, mu, sd, dth)
    else:
        nb = np.full(N, NEG, np.float32)
        for gi, gr in enumerate(grid.groups):
            if _skip(gr, mu, sd):
                continue
            cand = beta[gr.b_dst] + _cand(pre, gi, mu, sd, dth, None, view="b")
            lse, ok = _lse_reduce(cand, gr.b_starts, gr.b_blk)
            lse = np.where(ok, lse, NEG)
            tmp = np.full(N, NEG, np.float32)
            tmp[gr.b_us] = lse
            nb = np.logaddexp(nb, tmp)
    return nb - nb.max()


def road_windows(grid: Grid, cell_path: np.ndarray, d_m: float, max_deg: float = 180.0) -> list:
    """R2 road confidence: for every step with a decoded cell, the cells of the decoded path within +-d_m of the decoded cell, measured ALONG the decoded path
    (so also on the edges before / after the Viterbi edge where the path passes a node), without the cells of the Viterbi edge itself (their mass is p_vit).
    STRAIGHT ON only: walking from the decoded cell forwards and backwards along the path, the window ends at the first cell whose heading differs by more than
    max_deg from the decoded cell's (a turn, or a U-turn onto the twin edge: there the posterior mass is real doubt about the route, as in p_vit).
    The path between two decoded cells on different edges is completed as in rsm.refine.pathctx.build_path. -> list (len T) of int arrays, None where no cell."""
    from rsm.refine.pathctx import _connect
    cp = np.asarray(cell_path)
    out = [None] * len(cp)
    js = np.flatnonzero(cp >= 0)
    if len(js) == 0 or grid.g is None:
        return out
    g = grid.g
    loc = {int(e): i for i, e in enumerate(grid.edges)}
    el = np.asarray(g.edge_len, float)
    outs = g.out_edges()
    occ = [int(grid.cell_edge[cp[js[0]]])]
    occ_of = np.zeros(len(js), np.int64)
    for k in range(1, len(js)):
        e = int(grid.cell_edge[cp[js[k]]])
        if e != occ[-1]:
            occ.extend(_connect(g, outs, occ[-1], e) or [])
            occ.append(e)
        occ_of[k] = len(occ) - 1
    start = np.concatenate([[0.0], np.cumsum(el[occ])])
    cells, arcs = [], []
    for o, e in enumerate(occ):
        li = loc.get(int(e))
        if li is None:
            continue                                  # a connecting edge outside the grid carries no mass
        cs = np.arange(grid.estart[li], grid.estart[li + 1])
        cells.append(cs); arcs.append(start[o] + grid.off[cs])
    cells, arcs = np.concatenate(cells), np.concatenate(arcs)
    o = np.argsort(arcs, kind="stable")
    cells, arcs = cells[o], arcs[o]
    s = start[occ_of] + grid.off[cp[js]]
    lo, hi = np.searchsorted(arcs, s - d_m, "left"), np.searchsorted(arcs, s + d_m, "right")
    ei = grid.cell_ei
    cmax = np.cos(np.radians(max_deg))
    mid = np.searchsorted(arcs, s, "left")
    for k, j in enumerate(js):
        a, b, m = int(lo[k]), int(hi[k]), int(mid[k])
        bad = np.cos(grid.phi[cells[a:b]] - grid.phi[cp[j]]) < cmax - 1e-9
        r = m - a                                      # cells[a:m] lie behind the decoded position, cells[m:b] ahead of it
        ahead, behind = np.flatnonzero(bad[r:]), np.flatnonzero(bad[:r])
        a2 = a + (int(behind[-1]) + 1 if len(behind) else 0)
        b2 = m + (int(ahead[0]) if len(ahead) else b - m)
        w = cells[a2:b2]
        out[j] = np.unique(w[ei[w] != ei[cp[j]]])
    return out


def forward_backward(pre: Prepared, st: Steps, cell_path: np.ndarray, cap_gb: float = 4.0, start_ok=None, end_ok=None, step_ok: dict | None = None, block: int | None = None,
                     road_m: float | None = None, road_cells: float = 0.0, road_deg: float = 180.0):
    """posterior per step (sqrt(T) block-checkpointed, O(N sqrt(T)) memory, bit-identical to full alpha storage).
    Returns dict(logev = log evidence (no prior constant), p_vit (mass of the Viterbi cell's directed edge), p_max (largest edge mass),
    e_max (edge with the largest mass, graph edge id), p_twin (mass on the Viterbi edge or its direction-reversed edges is NOT computed here), ent (edge entropy, nats),
    p_road (R2: p_vit plus the mass of the decoded path's cells within +-max(road_m, road_cells x h) along the path, straight on (heading within road_deg of
    the decoded cell), see road_windows; >= p_vit. The mass on the next edge of the same road is no doubt about the road. Equal to p_vit when road_m is None))."""
    grid = pre.grid
    if STEP_OK_HOOK is not None:
        step_ok = STEP_OK_HOOK(grid, st, step_ok)
    N, T = grid.N, st.T
    check_budget(N, T, bp_bytes=0, alpha_bytes=2, cap_gb=cap_gb, checkpointed=True)
    if not hasattr(pre, "_border"):
        _prep_border(pre)
    a = np.full(N, -np.log(N), np.float32) if start_ok is None else _log_uniform(start_ok)
    if step_ok and 0 in step_ok:
        a = _log_uniform(step_ok[0] if start_ok is None else (step_ok[0] & start_ok))
    a = start_prior(grid, a)
    B = ckpt_block(T) if block is None else max(1, int(block))
    use_ckpt = T > 1 and B < T
    logev = 0.0
    fb_c = _N.FBContext(pre) if _N.available() else None
    is_jump = st.jump
    if use_ckpt:
        M = (T + B - 1) // B
        ckpts = np.empty((M, N), np.float32)
        ckpts[0] = a
        for j in range(1, T):
            a, c = _fb_fwd_step(pre, fb_c, grid, st, a, j, is_jump, step_ok)
            logev += c
            if j % B == 0:
                ckpts[j // B] = a
        al = None
    else:
        al = np.empty((T, N), np.float16)
        al[0] = a
        for j in range(1, T):
            a, c = _fb_fwd_step(pre, fb_c, grid, st, a, j, is_jump, step_ok)
            logev += c
            al[j] = np.maximum(a, -60000).astype(np.float16)
    logev += float(np.count_nonzero(~np.isnan(st.dth[1:])) * np.log(pre.par.a_ang))
    es = grid.estart[:-1]
    p_vit = np.full(T, np.nan); p_max = np.zeros(T); e_max = np.zeros(T, np.int64); ent = np.zeros(T)
    win = road_windows(grid, cell_path, max(float(road_m), float(road_cells) * grid.h), float(road_deg)) if (road_m is not None and cell_path is not None) else None
    p_road = np.full(T, np.nan)
    beta = np.zeros(N, np.float32) if end_ok is None else np.where(end_ok, np.float32(0), NEG).astype(np.float32)
    e_lp = end_prior(grid)
    if e_lp is not None:
        beta = (beta + e_lp).astype(np.float32)

    def _emit_post(j: int, al_row: np.ndarray, b_vec: np.ndarray) -> np.ndarray:
        if step_ok and j in step_ok:
            b_vec = np.where(step_ok[j], b_vec, NEG).astype(np.float32)
        g_ = al_row.astype(np.float32) + b_vec
        mx = g_.max()
        p = np.exp(g_ - mx)
        p /= p.sum()
        em = np.add.reduceat(p, es)
        p_max[j] = em.max(); e_max[j] = grid.edges[int(np.argmax(em))]
        nz = em[em > 1e-12]
        ent[j] = float(-(nz * np.log(nz)).sum())
        if cell_path is not None and cell_path[j] >= 0:
            p_vit[j] = float(em[grid.cell_ei[cell_path[j]]])
            if win is not None and win[j] is not None:
                p_road[j] = min(1.0, p_vit[j] + float(p[win[j]].sum()))
        return b_vec

    if use_ckpt:
        block_al = np.empty((B, N), np.float16)
        for b in range(M - 1, -1, -1):
            t0 = b * B
            t1 = min(t0 + B, T)
            a_blk = ckpts[b]
            block_al[0] = a_blk if t0 == 0 else np.maximum(a_blk, -60000).astype(np.float16)
            for j in range(t0 + 1, t1):
                a_blk, _ = _fb_fwd_step(pre, fb_c, grid, st, a_blk, j, is_jump, step_ok)
                block_al[j - t0] = np.maximum(a_blk, -60000).astype(np.float16)
            for j in range(t1 - 1, t0 - 1, -1):
                beta = _emit_post(j, block_al[j - t0], beta)
                if j == 0:
                    break
                beta = _fb_bwd_step(pre, fb_c, grid, st, beta, j, is_jump)
    else:
        for j in range(T - 1, -1, -1):
            beta = _emit_post(j, al[j], beta)
            if j == 0:
                break
            beta = _fb_bwd_step(pre, fb_c, grid, st, beta, j, is_jump)
    return dict(logev=logev, p_vit=p_vit, p_max=p_max, e_max=e_max, ent=ent, p_road=p_road if win is not None else p_vit.copy())


def start_prior(grid, a: np.ndarray) -> np.ndarray:
    """the normalised log weight of the first cell: `a` plus the start frame cost (FRAME_PRIOR_HOOK, A30); `a` unchanged without it"""
    s_lp = FRAME_PRIOR_HOOK(grid)[0] if FRAME_PRIOR_HOOK is not None else None
    if s_lp is None:
        return a
    a = a + s_lp
    fin = np.isfinite(a)
    mx = a[fin].max()
    return np.where(fin, a - (mx + np.log(np.exp(a[fin] - mx).sum())), NEG).astype(np.float32)


def end_prior(grid):
    """the end frame cost (FRAME_PRIOR_HOOK, A30) or None"""
    return FRAME_PRIOR_HOOK(grid)[1] if FRAME_PRIOR_HOOK is not None else None


def _log_uniform(ok) -> np.ndarray:
    """log of the uniform distribution on the cells where ok (NEG elsewhere); the whole grid if ok is None"""
    n = int(np.count_nonzero(ok))
    return np.where(ok, np.float32(-np.log(max(n, 1))), NEG).astype(np.float32)


def prepare(grid: Grid, par: Par) -> Prepared:
    return Prepared(grid, par)
