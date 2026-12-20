# SPDX-License-Identifier: AGPL-3.0-or-later
"""Metric camera from adjacent image tracks and the matched road (ADR 0236)."""
import cv2 as cv
import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import spsolve
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation

from . import camera_frames as frames


def rays(K, points):
    return np.column_stack(((points-K[:2, 2])/K.diagonal()[:2], np.ones(len(points))))


def residual(x, y, Q, v, f):
    # x in the second camera, v points along the travel direction there.
    a = x@Q.T
    normal = np.cross(y, v)
    cross = np.cross(a, y)
    scale = f/np.maximum(np.linalg.norm(normal[:, :2], axis=1), .03)
    err = (a*normal).sum(axis=1)*scale
    J = np.column_stack((np.cross(a, normal), cross[:, :2]))*scale[:, None]
    return err, J


def refine(x, y, Q, v, f):
    # Robustly minimise the point-to-epipolar-line distance in pixels.
    for width in (2., .9, .55, .4, .4):
        e, J = residual(x, y, Q, v, f)
        W = J.T/(1+(e/width)**2)
        step = np.linalg.solve(W@J+np.eye(5)*1e-6, -W@e)
        Q = cv.Rodrigues(step[:3])[0]@Q
        v[:2] += step[3:]
    return Q, v


def motion(K, pts):
    """Rotation to the next view and unit displacement in the current camera."""
    if pts is None or pts.shape[1] < 30:
        return None
    fit = ~frames.control_tiles(K, pts[0])
    x, y = [rays(K, p[fit]) for p in (pts[0], pts[-1])]
    if len(x) < 20:
        return None
    f = K[0, 0]
    try:
        E, mask = cv.findEssentialMat(x[:, :2].copy(), y[:, :2].copy(), np.eye(3),
                                      method=cv.RANSAC, prob=.999, threshold=.8/f, maxIters=300)
        if E is None or E.shape != (3, 3):
            return None
        n, Q, v, _ = cv.recoverPose(E, x[:, :2].copy(), y[:, :2].copy(), np.eye(3), mask=mask)
    except cv.error:
        return None
    if n < max(14, .25*len(x)) or v[2, 0] > -.65:
        return None
    Q, v = refine(x, y, Q, v.ravel()/v[2, 0], f)
    e, _ = residual(x, y, Q, v, f)
    good = abs(e) < 1.8
    if good.sum() < max(.45*len(x), 16) or np.linalg.norm(v) > 1.5 or np.trace(Q) < 2.7:
        return None
    return Q, Q.T@v/np.linalg.norm(v)


def calibrate(K, pairs):
    """Eliminate per-pair motion from the normal equations for two shared focal lengths."""
    samples = []
    for pts in pairs:
        obs = motion(K, pts)
        if obs is None:
            continue
        Q, d = obs
        v = Q@d
        fit = ~frames.control_tiles(K, pts[0])
        samples.append((pts[:, fit], Q, v/v[2]))
    if len(samples) < 8:
        return K
    initial = K.diagonal()[:2]
    K = K.copy()
    for _ in range(5):
        log = np.log(K.diagonal()[:2]/initial)
        H = np.diag([100., 100.])+np.array([[1., -1.], [-1., 1.]])*400
        rhs = -H@log
        for i, (p, Q, v) in enumerate(samples):
            x, y = [rays(K, z) for z in p]
            f = K[0, 0]
            Q, v = refine(x, y, Q, v, f)
            samples[i] = p, Q, v
            e, J = residual(x, y, Q, v, f)
            # Derivative of (Qx) dot (y cross v) wrt log(fx), log(fy).
            normal = np.cross(y, v)
            G = -(x*(normal@Q)+y*np.cross(v, x@Q.T))[:, :2]
            G *= (f/np.maximum(np.linalg.norm(normal[:, :2], axis=1), .03))[:, None]
            # Include the pixel scale and the epipolar line normalisation.
            norm2 = np.maximum((normal[:, :2]**2).sum(axis=1), .03**2)
            G += (e/norm2)[:, None]*(normal[:, :2]**2+(y[:, :2]-v[:2])*y[:, :2])
            W = J.T/(1+(e/.5)**2)
            G -= J@np.linalg.solve(W@J+np.eye(5)*1e-6, W@G)
            A = G.T/(1+(e/.5)**2)
            H += A@G
            rhs -= A@e
        delta = np.linalg.solve(H, rhs)
        K[0, 0], K[1, 1] = initial*np.exp(np.clip(log+delta, -.22, .22))
    return K


def depth_links(K, pts, Q, direction):
    """Distances in units of one camera step on either side of a shared view."""
    if not np.isfinite(direction).all():
        return None
    fit = ~frames.control_tiles(K, pts[0])
    x, y = pts[0, fit], pts[-1, fit]
    u, v = rays(K, x), rays(K, y)@Q
    a = np.cross(u, v)
    z = (np.cross(direction, v)*a).sum(axis=1)/np.maximum((a*a).sum(axis=1), 1e-10)
    X = z[:, None]*u-direction
    err = np.linalg.norm(frames.project(K, X, np.zeros(3), Q)-y, axis=1)
    # Close to the focus of expansion a few pixels can mimic a depth change.
    good = (z > 1.5) & (z < 22) & (err < 1.5) & (np.linalg.norm(a, axis=1)*K[0, 0] > 4.)
    return x[good], y[good], z[good], (X@Q[2])[good]


def ratio(prev, curr):
    if prev is None or curr is None or len(prev[1]) < 6:
        return np.nan
    distance, i = cKDTree(prev[1]).query(curr[0])
    use = distance < 3.
    if use.sum() < 5:
        return np.nan
    log = np.log(prev[3][i[use]]/curr[2][use])
    middle = np.median(log)
    if abs(middle) < .35 and np.median(abs(log-middle)) < .07:
        return middle
    return np.nan


def unit(v):
    return v/np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-10)


def initial_axes(Q, v, target):
    """Align the integrated optical path to local down and the road in long windows."""

    def blur(x):
        return gaussian_filter1d(x, 14, axis=0, mode="nearest")
    B = [np.eye(3)]
    for rot in Q:
        B.append(B[-1]@rot.T)
    B = np.asarray(B)
    down = unit(blur(B[:, :, 1]))
    forward = (B@v[:, :, None])[:, :, 0]
    side = unit(np.cross(down, forward))
    raw = np.stack((side, down, np.cross(side, down)), axis=2)
    right = unit(np.cross([0, -1, 0], target))
    local = np.stack((right, np.cross(target, right), target), axis=2)
    # Closest proper rotation to the weighted mean.
    u, _, vt = np.linalg.svd(blur(local@raw.transpose(0, 2, 1)))
    u[:, :, 2] *= np.linalg.det(u@vt)[:, None]
    return (u@vt)@B


def skew(x):
    return np.cross(x[:, None, :], np.eye(3))


def align(t, base, arc, xyz, h, Q, v, ratios):
    """Solve for world centres, orientations, station and per-pair metric displacements."""
    n = len(t)

    def line(s):
        return np.column_stack([np.interp(s, arc, a) for a in xyz.T])+[0, h, 0]
    def derivative(s, width=3.):
        return (line(s+width)-line(s-width))/np.maximum(np.minimum(arc[-1], s+width)-np.maximum(0, s-width), .1)[:,None]

    ok = np.isfinite(v[:, 0])
    if ok.sum() < max(3, len(ok)*.35):
        return None

    def fill(a):
        return np.column_stack([np.interp(t[:-1], t[:-1][ok], c[ok]) for c in a.T])
    v = unit(fill(v))
    Q = Rotation.from_rotvec(fill(Rotation.from_matrix(Q).as_rotvec())).as_matrix()
    s, C = base.copy(), line(base)
    B = initial_axes(Q, np.vstack([v, v[-1]]), unit(derivative(s, 7.)))
    length = np.maximum(np.linalg.norm(np.diff(C,axis=0),axis=1), .2)
    dt = np.diff(t)
    # Eight unknowns per knot, grouped so a banded factorisation stays small.
    idx = np.arange(n*8).reshape(n, 8)
    pos, angle, station, step = idx[:, :3], idx[:, 3:6], idx[:, 6], idx[:-1, 7]
    for _ in range(10):
        row, col, values, rhs = [], [], [], []
        count = 0

        def add(res, sigma, *blocks):
            nonlocal count
            weight = np.broadcast_to(1/np.asarray(sigma), res.shape)
            rhs.append((-res*weight).ravel())
            ids = np.arange(count, count+res.size).reshape(res.shape)
            count += res.size
            for index, coefficient in blocks:
                if index.ndim > res.ndim:
                    r, c, val = np.broadcast_arrays(ids[..., None], index, coefficient*weight[..., None])
                else:
                    r, c, val = np.broadcast_arrays(ids, index, coefficient*weight)
                row.append(r.ravel())
                col.append(c.ravel())
                values.append(val.ravel())

        # The map is a soft, metre-scale observation. Let the road match move
        # along its tangent while fitting a continuous visual path through turns.
        # A normal match is accurate to a few metres. Downweight a conflict
        # with visual motion, keeping a finite station constraint on straights.
        add(s-base, np.minimum(6., np.hypot(2., (s-base)*.55)), (station, 1))
        offset = C-line(s)
        add(offset, [1.1, .10, 1.1], (pos, 1), (station[:, None], -derivative(s)))
        add(np.zeros((n, 3)), .22, (angle, 1))
        add(B[:, 1, 0], .04, (angle, skew(B[:, :, 0])[:, 1]))
        D = (B[:-1]@v[:, :, None])[:, :, 0]
        delta = D*length[:, None]
        strength = np.where(ok, 1., 18.)[:, None]
        add(np.diff(C, axis=0)-delta, .012*strength, (pos[1:], 1), (pos[:-1], -1),
            (step[:, None], -D), (angle[:-1, None, :], -skew(delta)))
        drift = Rotation.from_matrix(B[1:]@Q@B[:-1].transpose(0, 2, 1)).as_rotvec()
        add(drift, .0015*strength, (angle[1:], 1), (angle[:-1], -1))
        scale = np.isfinite(ratios)
        factor = np.where(scale, np.exp(ratios), dt[1:]/dt[:-1])
        add(length[1:]-length[:-1]*factor, np.where(scale, .014*length[:-1], .1),
            (step[1:], 1), (step[:-1], -factor))
        speed = length/dt
        add(np.diff(speed), .19, (step[1:], 1/dt[1:]), (step[:-1], -1/dt[:-1]))
        add(np.diff(speed, 2), .12, (step[2:], 1/dt[2:]), (step[1:-1], -2/dt[1:-1]), (step[:-2], 1/dt[:-2]))
        A = coo_matrix((np.concatenate(values), (np.concatenate(row), np.concatenate(col))),
                       shape=(count, 8*n-1)).tocsr()
        dx = np.r_[spsolve(A.T@A, A.T@np.concatenate(rhs)), 0.]
        C += dx[pos]
        B = Rotation.from_rotvec(dx[angle]).as_matrix()@B
        s = np.clip(s+dx[station], 0, arc[-1])
        length = np.maximum(length+dx[step], .05)
        if abs(dx).max() < .001:
            break
    if not np.isfinite(C).all() or not np.isfinite(B).all():
        return None
    return s, C, B.transpose(0, 2, 1), ok
