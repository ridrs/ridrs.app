# SPDX-License-Identifier: AGPL-3.0-or-later
"""Rebuild street profiles before tile lift and check halfway between stations.

Run from the route matching environment with the same project and laser cache.
The source DTM is shared with the fit. This checks consistency, not survey accuracy.
"""
import argparse
import json
from pathlib import Path

import numpy as np

from rsm.pipeline import world_landscape as world, world_streets


def measure(streets, laser):
    a = np.concatenate([s[:-1] for s in streets])
    b = np.concatenate([s[1:] for s in streets])
    x, y, z, _ = ((a + b) / 2).T
    error = abs(laser(x, z) - y)
    valid = np.isfinite(error)
    stats = dict(samples=len(error), missing=int((~valid).sum()))
    if valid.any():
        worst = np.argmax(np.where(valid, error, -1.))
        median, p90, maximum = np.percentile(error[valid], [50, 90, 100])
        stats.update(medianM=median, p90M=p90, maxM=maximum,
                     overOneMetre=int((error[valid] > 1.).sum()), worstXZ=[x[worst], z[worst]])
    return stats


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--dem-dir', type=Path, required=True)
    parser.add_argument('--first-five', action='store_true')
    args = parser.parse_args()
    name = 'landscape-first-five.json' if args.first_five else 'landscape.json'
    data = json.loads((args.out / 'world' / name).read_text())
    lat, lon = world.route_inputs(args.out, args.first_five)
    streets = world_streets.profiles(data, args.out, args.dem_dir, lat[0], lon[0],
                                     world.cross_sections, world.PAD_M)
    stored = data.get('streets', [])
    if not streets or len(streets) != len(stored) or any(
        not np.array_equal(np.asarray(a)[:, [0, 2]], np.asarray(b)[:, [0, 2]])
        for a, b in zip(streets, stored)
    ):
        parser.error('No matching street axes. Rebuild the landscape with the same graph and laser cache.')

    laser = world.local_laser(args.dem_dir, lat[0], lon[0])
    print(json.dumps(measure(streets, laser), allow_nan=False, indent=2))


if __name__ == '__main__':
    main()
