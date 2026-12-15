# SPDX-License-Identifier: AGPL-3.0-or-later
"""Compare changes of road grade with two estimates of pitch from the same video."""
from pathlib import Path
import zipfile

import numpy as np


def direction(road, far, valid):
    mean = (road + far)/2
    agree = valid & (road*far > 0) & (abs(far-road) <= 3) & (abs(mean) >= 1)
    return np.where(agree, np.sign(mean), 0).astype(int)


def change(z):
    """50 m ahead minus 50 m behind, in percentage points on the 5 m grid."""
    result = np.full(len(z), np.nan)
    result[10:-10] = 2*(z[20:] - 2*z[10:-10] + z[:-20])
    return result


def _sum(grid, position, *features):
    # Distribute angular increments to the two neighbouring stations, then integrate
    # with a triangular kernel (the difference of the two adjacent mean grades).
    q = (position-grid[0])/5
    use = np.isfinite(q) & (q >= 0) & (q < len(grid)-1)
    left = np.floor(q[use]).astype(int)
    frac = q[use]-left
    for feature in features:
        values = np.nan_to_num(feature[use])
        x = np.bincount(left, (1-frac)*values, minlength=len(grid))
        x += np.bincount(left+1, frac*values, minlength=len(grid))
        yield np.convolve(x, 1-abs(np.arange(-10, 11))/10, "same")


def signals(grid, result, series, windows):
    def arr(key):
        return np.asarray(series[key], float)

    f = float(series["f_eff"])
    if not series.get("scale_from_route") or not np.isfinite(f) or f <= 0:
        return None
    t, s = result["gx_t"], result["gx_s"]
    p = np.interp((windows["ta"]+windows["tb"])/2, t, s)
    a = windows["data"]
    usable = (windows["ok"] & (windows["n_inl"] >= 40) & (a[:,:,4] <= 1.2)
              & (a[:,:,5] <= 1.2) & (abs(a[:,:,3]) <= 54) & np.isfinite(a[:,:,1]))
    good = usable.any(axis=1)
    pitch = np.where(good, a[np.arange(len(p)), usable.argmax(axis=1), 1], 0)
    full, valid, far = _sum(grid, p, np.ones(len(p)), good, 100*pitch/f)
    time = arr("t")
    unsafe = ((arr("cut")+arr("in_gap")+arr("extrap") > 0) | ~(arr("conf") >= .9)
              | ~(arr("s_sd") <= 8) | ~np.isfinite(arr("yaw")))
    sec, road, yaw, slow, uncertain, share = _sum(
        grid, np.interp(time, t, s), np.ones(len(time)), np.radians(arr("pitch"))*100,
        abs(arr("yaw")), ~(arr("speed_fused") >= 3), unsafe, np.where(np.isfinite(arr("pitch")), arr("usable"), 0))
    keep = ((sec > 0) & (share > .7*sec) & (uncertain < .1*sec) & (slow < .1*sec)
            & (yaw < 45) & (valid > .7*full))
    keep[:10] = keep[-10:] = False
    if not keep.any():
        return None
    return dict(road=np.where(keep, road, np.nan), far=np.where(keep, far, np.nan), sign=direction(road, far, keep))


def measure(out, grid):
    if out is None or len(grid) < 21:
        return None
    from . import insight
    out = Path(out)
    rotation = out / "rotation/win_video_base.npz"
    if not rotation.is_file() or not (out / "motion/motion.csv").is_file():
        return None
    try:
        # Derive from the current result even when the Analyse tab has never been opened.
        with np.load(out / "refine/result.npz") as result, np.load(rotation) as windows:
            return signals(grid, result, insight.series(out), windows)
    except (OSError, EOFError, KeyError, TypeError, IndexError, ValueError, zipfile.BadZipFile):
        return None  # optional, e.g. projects predating the far-rotation windows
