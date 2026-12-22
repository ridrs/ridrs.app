# SPDX-License-Identifier: AGPL-3.0-or-later
"""Compare the profile with and without LiDAR terraces against recorded rides. Offline, never used by the app.

python tools/compare_terrace_profile.py --dem-dir DIR ride.gpx [ride.gpx ...]

The rides need barometric heights. Their laser blocks must be cached. Prints the mean absolute difference of
the grades in percentage points, the ascent error per 5 km and the share of stations on the terrace.
"""
import argparse
from concurrent.futures import ProcessPoolExecutor
from functools import partial
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter1d

from rsm.pipeline import dem, export, routeele, terrace
from rsm.pipeline.routeterrain import haversine_arc


def grade(z, window):
    k = round(window / dem.SAMPLE_M)
    return (z[k:] - z[:-k]) / window * 100


def errors(z, ref):
    out = {f"g{w}": float(np.mean(abs(grade(z, w) - grade(ref, w)))) for w in (50, 100, 200)}
    pieces = [slice(a, a + 1000) for a in range(0, len(z) - 500, 1000)] or [slice(None)]
    out["ascent5km"] = float(np.mean([np.mean(np.abs(np.subtract(dem.ascent_descent(z[p]), dem.ascent_descent(ref[p])))) for p in pieces]))
    up, reference = dem.ascent_descent(z)[0], dem.ascent_descent(ref)[0]
    out["ascentPct"] = 100 * (up - reference) / max(1, reference)
    out["max50"] = float(np.max(abs(grade(z, 50))))
    return out


def ride(path):
    data = routeele.read_gpx(path)
    s = haversine_arc(data["lat"], data["lon"])
    keep = np.r_[True, np.diff(s) > .01]
    grid = np.arange(0, s[keep][-1], dem.SAMPLE_M)
    lat, lon, z = (np.interp(grid, s[keep], np.asarray(data[k])[keep]) for k in ("lat", "lon", "ele"))
    return grid, gaussian_filter1d(lat, 2), gaussian_filter1d(lon, 2), z


def compare(path, dem_dir, settings=None):
    grid, lat, lon, ref = ride(path)
    no = np.zeros(len(grid), bool)
    result = {}
    for name, values in {"without": dict(ENABLED=False), "terrace": {}, **(settings or {})}.items():
        saved = {k: getattr(terrace, k) for k in values}
        try:
            for k, v in values.items():
                setattr(terrace, k, v)
            z, _, st = export.corrected_elevation(dem_dir, lat, lon, grid, no, no)
        finally:
            for k, v in saved.items():
                setattr(terrace, k, v)
        result[name] = dict(errors(z, ref), share=st.get("terrace_share", 0.))
    return Path(path).stem, result


def run(paths, dem_dir, settings=None, workers=4):
    with ProcessPoolExecutor(workers) as pool:
        return list(pool.map(partial(compare, dem_dir=Path(dem_dir), settings=settings), paths))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("rides", nargs="+", type=Path)
    parser.add_argument("--dem-dir", type=Path, required=True)
    args = parser.parse_args()
    results = run(args.rides, args.dem_dir)
    for name, r in results:
        print(f"{name:26}", *(f"{k} {r['without'][k]:6.2f} > {r['terrace'][k]:6.2f} " for k in ("g50", "g200", "ascent5km", "ascentPct")),
              f"terrace {r['terrace']['share']:.0%}")
    for variant in ("without", "terrace"):
        print(f"{variant:26}", {k: round(float(np.mean([abs(r[variant][k]) for _, r in results])), 3) for k in results[0][1][variant]})


if __name__ == "__main__":
    main()
