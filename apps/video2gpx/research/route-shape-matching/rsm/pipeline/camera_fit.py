# SPDX-License-Identifier: AGPL-3.0-or-later
"""F5 bundle of relative motion, road projection, distant skyline and vehicle dynamics.

All distances in metres, angles of the state in degrees. x east, y up, z south.
COLMAP contributes only relative transforms, with an independent scale per intact piece.
"""
import numpy as np
from scipy.optimize import least_squares
from scipy.sparse import coo_matrix
from scipy.spatial.transform import Rotation


def measure(mask):
    """Cityscapes road edges visible in the same row and continuous sky from the top."""
    road, moving = mask == 0, mask >= 11
    h, w = mask.shape
    left, right, clean = np.full(h, np.nan), np.full(h, np.nan), np.zeros(h, bool)
    last = None
    for v in range(h-1, -1, -1):
        edges = np.diff(np.r_[0, road[v].astype(np.int8), 0])
        a, b = np.flatnonzero(edges == 1), np.flatnonzero(edges == -1)
        if not len(a):
            if last is not None:
                break
            continue
        if last is None:
            i = np.argmax(b-a)
            if b[i]-a[i] < 20:
                continue
        else:
            overlap = np.minimum(b, last[1])-np.maximum(a, last[0])
            i = np.argmax(overlap)
            if overlap[i] <= 0:
                break
        j = i
        while i and moving[v, b[i-1]:a[i]].all():
            i -= 1
        while j+1 < len(a) and moving[v, b[j]:a[j+1]].all():
            j += 1
        l, r = a[i], b[j]
        if last is not None and r-l > 1.6*(last[1]-last[0])+6:
            break
        last = l, r
        left[v], right[v] = last
        clean[v] = (l > 2 and r < w-2 and r-l >= 3 and not moving[v, l-3:l].any()
                    and not moving[v, r:r+3].any())
    sky = mask == 10
    rows = np.argmax(~sky, axis=0).astype(float)
    rows[~sky[:2].all(axis=0) | sky.all(axis=0)] = np.nan
    return left, right, clean, rows.reshape(256, 2).mean(axis=1)


def landmark(s, seen, arc, heading):
    """Remove the unknown heading of the local model. Reject ambiguous/repeated bends."""
    if np.ptp(seen) < np.radians(12) or np.ptp(s) < 15:
        return None
    trial = np.arange(-30., 30.1, .5)
    delta = np.interp(s + trial[:, None], arc, heading) - seen
    rms = np.degrees(np.std(delta, axis=1))
    i = rms.argmin()
    if rms[i] > 4 or abs(trial[i]) >= 30 or np.ptp(trial[rms <= rms[i]+.5]) > 12:
        return None
    return trial[i]


def wrap(a):
    return (a+np.pi) % (2*np.pi)-np.pi


class Road:
    def __init__(self, data, arc):
        self.arc = arc
        _, self.x, self.z = np.asarray(data["route"]).T
        self.y, self.offset = np.asarray(data["road"]).T[:2]
        self.grid = np.arange(0., arc[-1]+.5, .5)
        self.heading = np.unwrap(self.direction(self.grid, 6))
        self.center, self.normal = self.line(self.grid)

    def direction(self, s, half=2):
        def chord(v):
            return np.interp(s+half, self.arc, v)-np.interp(s-half, self.arc, v)
        return np.arctan2(chord(self.z), chord(self.x))

    def line(self, s):
        a = self.direction(s)
        normal = np.column_stack((-np.sin(a), np.zeros_like(s), np.cos(a)))
        road = np.column_stack([np.interp(s, self.arc, v) for v in (self.x, self.y, self.z)])
        return road - normal*np.interp(s, self.arc, self.offset)[:, None], normal

    def poses(self, state, height):
        station, lateral, dh, yaw, pitch, roll = state.T
        axis, normal = self.line(station)
        C = axis + normal*lateral[:, None]
        C[:, 1] += height + dh
        az = self.direction(station)+np.radians(yaw)
        theta, phi = np.radians(pitch), np.radians(roll)[:, None]
        forward = np.column_stack((np.cos(az)*np.cos(theta), -np.sin(theta), np.sin(az)*np.cos(theta)))
        right = normal.copy()
        right[:, 0], right[:, 2] = -np.sin(az), np.cos(az)
        down = np.cross(forward, right)
        return C, np.stack((np.cos(phi)*right+np.sin(phi)*down, np.cos(phi)*down-np.sin(phi)*right, forward), axis=1)


def motion(t, station, road, pieces):
    """Turn landmarks and relative motion in the first camera's coordinates."""
    links, anchors, scales = [], [], []
    for times, centers, rotations in pieces:
        i = np.searchsorted(t, times-.06)
        keep = (i < len(t)) & (abs(t[i.clip(max=len(t)-1)]-times) < .06)
        if keep.sum() < 8:
            continue
        i, c, r = i[keep], centers[keep], rotations[keep]
        good = np.flatnonzero(np.diff(i) == 1)
        if len(good) < 6:
            continue
        # The rightward rotation about the local vertical is independent of world registration.
        up = -r[:, 1].mean(axis=0)
        up /= max(np.linalg.norm(up), 1e-8)
        right = np.cross(r[0, 2], up)
        right /= max(np.linalg.norm(right), 1e-8)
        seen = np.unwrap(np.arctan2(r[:, 2]@right, r[:, 2]@np.cross(up, right)))
        for start in range(0, len(i)-11, 6):
            sub = slice(start, start+25)
            shift = landmark(station[i[sub]], seen[sub], road.grid, road.heading)
            if shift is not None:
                anchors.append((i[sub][len(i[sub])//2], shift))
        step = np.linalg.norm(np.diff(c, axis=0)[good], axis=1)
        base = np.diff(station[i])[good]
        scale = np.median(base)/max(np.median(step), 1e-8)
        if scale <= 0:
            continue
        for k in good:
            links.append((i[k], r[k]@(c[k+1]-c[k]), r[k+1]@r[k].T, len(scales)))
        scales.append(scale)
    if not links:
        return None
    # Interpolate accepted landmarks. In their absence the decoded station remains the prior.
    prior = station.copy()
    if anchors:
        idx = np.unique([j for j, _ in anchors])
        values = [np.median([d for k, d in anchors if k == j]) for j in idx]
        prior += np.interp(t, t[idx], values)*np.clip(1-np.min(abs(t[:, None]-t[idx]), axis=1)/8, 0, 1)
        prior = np.maximum.accumulate(np.clip(prior, 0., road.arc[-1]))
    a, trans, rot, groups = map(np.asarray, zip(*links))
    return prior, a, trans, rot, groups, np.log(scales), len(anchors)


def sky_observations(C, R, sky, K, horizon):
    if horizon is None:
        return None
    # Sample the horizon around the optical axis with denser samples near the road.
    dist = np.geomspace(40., 25000., 390)
    az = np.arange(-85., 85.01, .2)
    curves, obs = [], []
    for i in np.flatnonzero(np.isfinite(sky).sum(axis=1) >= 20)[::2]:
        head = np.arctan2(R[i, 2, 2], R[i, 2, 0])
        angles = head+np.radians(az[:, None])
        h = horizon(C[i, 0]+np.cos(angles)*dist, C[i, 2]+np.sin(angles)*dist)
        elevation = np.degrees(np.arctan2(h-C[i, 1]-dist**2*.87/(2*6371000), dist))
        elevation[~np.isfinite(h) | (h <= 1.5)] = -90
        peak = elevation.argmax(axis=1)
        curve = elevation[np.arange(len(az)), peak]
        cols = np.flatnonzero(np.isfinite(sky[i]))[::2]
        ray = np.column_stack((2*cols+1, sky[i, cols], np.ones(len(cols))))@np.linalg.inv(K).T
        xyz = ray@R[i]
        degrees = np.degrees(wrap(np.arctan2(xyz[:, 2], xyz[:, 0])-head))
        j = np.clip(np.rint((degrees+85)*5).astype(int), 0, len(az)-1)
        far = (abs(degrees) < 80) & (dist[peak[j]] >= 300) & (curve[j] > -30)
        if far.sum() >= 10:
            obs.extend((i, v, head, len(curves), np.sqrt(2.5*min(1., 16/far.sum()))) for v in ray[far])
            curves.append(curve)
    if not obs:
        return None
    f, ray, head, index, weights = map(np.asarray, zip(*obs))
    return f, ray, head, index, weights, np.asarray(curves)


def road_observations(road, C, R, station, K, measurements):
    left, right, ok, _ = measurements
    obs = []
    for i in range(0, len(C), 2):
        a, b = np.searchsorted(road.grid, [station[i]-5, station[i]+110])
        ids = np.arange(a, b)
        cam = (road.center[ids]-C[i])@R[i].T
        dep = cam[:, 2]
        u, v = ((cam@K.T)/np.maximum(dep[:, None], .1))[:, :2].T
        cross = abs(road.normal[ids]@R[i, 0])
        last, highest = np.inf, np.inf
        for k in np.flatnonzero((dep > 4) & (dep < 90)):
            if v[k] > highest+1:
                break
            highest = min(highest, v[k])
            if not (cross[k] >= .6 and 0 <= u[k] < 512 and 1 <= v[k] < 286 and last-v[k] >= 2):
                continue
            row = int(v[k])
            if not ok[i, row:row+2].all():
                continue
            rr = np.arange(max(0, row-3), min(288, row+5))
            rr = rr[ok[i, rr]]
            mid = (left[i, rr]+right[i, rr])/2+.5
            slope = (rr-rr.mean())@mid/np.sum((rr-rr.mean())**2)
            obs.append((i, ids[k], v[k], np.interp(v[k], rr, mid), slope))
            last = v[k]
    if not obs:
        return None
    f, j, v, mid, slope = map(np.asarray, zip(*obs))
    return f, j, v, mid, slope, np.sqrt(np.minimum(1., 10/np.bincount(f)[f]))


def robust(r, d=1.5):
    return r*np.sqrt(2/(np.sqrt(1+(r/d)**2)+1))


def solve(road, t, station, height, K, measurements, pieces, horizon, vehicle):
    """Sparse joint adjustment. Reproject the road and skyline at every outer iteration."""
    links = motion(t, station, road, pieces)
    if links is None:
        return None
    prior, i, translations, rotations, groups, scales, marks = links
    n = len(t)
    # Road offsets at 10 m knots, local to the section.
    origin = prior.min()-10
    nb = int(np.ceil((prior.max()-origin)/10))+12
    global_start = 6*n+nb
    scale_start = global_start+4
    vehicle_prior = np.array([0., 1.5, .15 if vehicle != "car" else 0., 0.])
    initial = np.zeros((n, 6))
    initial[:, 0] = prior
    initial[:, 1] = np.interp(prior, road.arc, road.offset)
    initial[:, 4] = -np.degrees(np.arctan2(np.interp(prior+4, road.arc, road.y)
                                           -np.interp(prior-4, road.arc, road.y), 8))
    # SfM supplies the mount pitch even when the skyline is hidden.
    mount = np.degrees(np.arctan2(translations[:, 1], translations[:, 2]))
    initial[:, 4] -= np.clip(np.median(mount), -12, 12)
    x = np.r_[initial.ravel(), np.zeros(nb), vehicle_prior, scales]
    dt = np.diff(t)
    mid = (dt[:-1]+dt[1:])/2
    frames = np.arange(6*n).reshape(n, 6)
    pair = np.column_stack((frames[i], frames[i+1]))
    triple = np.column_stack((frames[:-2], frames[1:-1], frames[2:]))
    quad = np.column_stack((triple[:-1], frames[3:]))
    knots = 6*n+np.arange(nb)

    def weights(s):
        u = np.clip((s-origin)/10, 0, nb-1.00001)
        k = u.astype(int)
        return k, u-k

    def residual(z, pattern=False):
        P = z[:6*n].reshape(n, 6)
        shift = z[knots]
        yaw0, lever, gain, roll0 = z[global_start:scale_start]
        C, R = road.poses(P, height)
        values, rows, cols = [], [], []
        count = 0

        def add(term, *deps):
            nonlocal count
            values.append(term.ravel())
            if pattern:
                for dep in deps:
                    d = np.asarray(dep)
                    if d.ndim == 1:
                        d = d[:, None]
                    rr = np.arange(count, count+term.size).reshape(len(d), -1)
                    rows.append(np.repeat(rr, d.shape[1], axis=1).ravel())
                    cols.append(np.tile(d, (1, rr.shape[1])).ravel())
                count += term.size

        if sky is not None:
            f, rays, head, pi, w, profiles = sky
            d = np.einsum("ni,nij->nj", rays, R[f])
            az = np.degrees(wrap(np.arctan2(d[:, 2], d[:, 0])-head))
            el = np.degrees(np.arctan2(d[:, 1], np.hypot(d[:, 0], d[:, 2])))
            u = np.clip((az+85)*5, 0., profiles.shape[1]-1.001)
            k = u.astype(int)
            r = (profiles[pi, k]*(1-u+k)+profiles[pi, k+1]*(u-k)-el)/.3
            # Sky below the terrain is stronger evidence than trees occluding the ridge.
            add(w*np.where(r > 0, np.sqrt(np.log1p(r*r)), r/np.sqrt(1+r*r)), frames[f])

        if rows_fit is not None:
            f, j, v0, u0, slope, w = rows_fit
            k, a = weights(road.grid[j])
            delta = shift[k]*(1-a)+shift[k+1]*a
            d = road.center[j]+road.normal[j]*delta[:, None]-C[f]
            cam = np.einsum("nij,nj->ni", R[f], d)
            dep = np.maximum(cam[:, 2], .5)
            u, v = ((cam@K.T)/dep[:, None])[:, :2].T
            sigma = np.hypot(np.radians(.15), .4/dep)
            add(robust((u-u0-slope*(v-v0))/K[0, 0]/sigma, 2.)*w, frames[f], knots[k], knots[k+1])

        Ri = R[i]
        diff = R[i+1]@Ri.transpose(0, 2, 1)@rotations.transpose(0, 2, 1)
        add(robust(np.degrees(Rotation.from_matrix(diff).as_rotvec())/.15, 3), pair)
        pred = np.einsum("nij,nj->ni", Ri, C[i+1]-C[i])
        observed = translations*np.exp(np.clip(z[scale_start+groups], -15, 15))[:, None]
        sigma = .03+.03*np.linalg.norm(observed, axis=1, keepdims=True)
        add(robust((pred-observed)/sigma, 3), pair, scale_start+groups)
        add((z[scale_start:]-scales)/.2, scale_start+np.arange(len(scales)))

        # Longitudinal acceleration, jerk, heading acceleration, offset from course and lean.
        X = C[:, [0, 2]]
        velocity = np.diff(X, axis=0)/dt[:, None]
        mean = (X[2:]-X[:-2])/(2*mid[:, None])
        speed = np.linalg.norm(mean, axis=1)
        accel = (np.diff(velocity, axis=0)*mean).sum(axis=1)/np.maximum(speed, .1)/mid
        omega = wrap(np.diff(np.arctan2(velocity[:, 1], velocity[:, 0])))/mid
        head = np.unwrap(np.arctan2(R[:, 2, 2], R[:, 2, 0]))
        course = np.arctan2(mean[:, 1], mean[:, 0])
        lean = np.degrees(np.arctan(speed*(head[2:]-head[:-2])/(2*mid*9.81)))
        add(robust(accel/.7), triple)
        add(robust(np.diff(accel)/dt[1:-1]/2.5), quad)
        add(robust(np.degrees(np.diff(omega))/dt[1:-1]/25), quad)
        yaw = wrap(head[1:-1]-course+np.arctan(lever*omega/np.maximum(speed, 2.)))
        add(robust((np.degrees(yaw)-yaw0)/1.5), triple, np.array([[global_start, global_start+1]]))
        add(robust((P[1:-1, 5]-gain*lean-roll0)/1.5), triple, np.array([[global_start+2, global_start+3]]))
        add((z[global_start:scale_start]-vehicle_prior)/[3., 1., .1, 2.], global_start+np.arange(4))
        add(robust(np.degrees(np.diff(head, n=2))/1.5), triple)
        add(np.diff(P[:, [4, 5, 2]], n=2, axis=0)/[.5, .6, .05], triple)

        # Weak priors and a smooth, bounded correction to the mapped centre.
        k, a = weights(P[:, 0])
        lateral = shift[k]*(1-a)+shift[k+1]*a
        add(robust((P[:, 0]-prior)/3., 1.), frames)
        add((P[:, 1]-initial[:, 1]-lateral)/2, frames, lane_knots)
        add(P[:, 2]/.1, frames)
        add((P[:, 4]-initial[:, 4])/5, frames)
        add(shift/.6, knots)
        add(np.diff(shift, n=2)/.3, np.column_stack((knots[:-2], knots[1:-1], knots[2:])))
        add(np.maximum(np.abs(shift)-2., 0)/.05, knots)
        if pattern:
            r = np.concatenate(rows)
            return coo_matrix((np.ones(len(r)), (r, np.concatenate(cols))), shape=(count, len(z))).tocsr()
        return np.concatenate(values)

    for _ in range(3):
        state = x[:6*n].reshape(n, 6)
        k, _ = weights(state[:, 0])
        lane_knots = knots[np.clip(k[:, None]+np.arange(-2, 4), 0, nb-1)]
        C, R = road.poses(state, height)
        sky = sky_observations(C, R, measurements[3], K, horizon)
        rows_fit = road_observations(road, C, R, state[:, 0], K, measurements)
        if rows_fit is None and sky is None:
            return None
        fit = least_squares(residual, x, jac_sparsity=residual(x, True), x_scale="jac", max_nfev=60)
        x = fit.x
    state = x[:6*n].reshape(n, 6)
    C, R = road.poses(state, height)
    return state, C, R, dict(links=len(i), landmarks=marks, sky=0 if sky is None else len(sky[0]),
                              road=0 if rows_fit is None else len(rows_fit[0]))
