# SPDX-License-Identifier: AGPL-3.0-or-later
"""Synthetic terrain for the adaptive profile scenarios and regression tests."""
import numpy as np

from rsm.pipeline import dem as D


def cliff_road(grade):
    s = np.arange(0, 4005, 5)
    road = 100 + grade * s / 100
    # The terrain grid alternates between the bank below the road and the rock face above it.
    bank = 16 * np.sin((s - 2000) * np.pi / 800)
    cross = np.array([-10, -5, 0, 5, 10])
    cop = np.array(D.COP_OFFSETS)
    samples = dict(cop=dict(z=road[:, None] + 0.9 * cop, o=cop, sigma=2, dsm=True, px=30),
                   flm=np.zeros((len(s), 3), dtype=np.uint8),
                   land=dict(z=(road + bank)[:, None] + 0.7 * cross, o=cross, sigma=3.5, dsm=False, px=10, kind="dtm"))
    bridges = (abs(s - 1750) < 20) | (abs(s - 2000) < 20) | (abs(s - 2250) < 20)
    return s, samples, bridges, road
