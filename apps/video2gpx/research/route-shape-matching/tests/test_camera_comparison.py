# SPDX-License-Identifier: AGPL-3.0-or-later
import numpy as np
import pytest

from tools import compare_camera_frames as bench


def test_comparison_uses_common_pixels_on_the_same_clock(monkeypatch):
    clock = np.array([0., .05, .1, .15, .2])
    image = np.random.default_rng(42).integers(0, 256, (80, 120), dtype=np.uint8)
    monkeypatch.setattr(bench.frames, "decode", lambda *_: zip(clock, [image]*len(clock)))
    K = np.array([[100., 0, 60], [0, 100., 40], [0, 0, 1.]])
    origin = np.zeros((5, 3))
    moved = origin.copy()
    moved[1:4, 0] += .2
    rotation = np.repeat(np.eye(3)[None], 5, axis=0)
    pairs = {(0., .2): {(60., 40.): ([60., 40.], [0., 0., 10.])}}
    extra = {(0., .2): {**pairs[0., .2], (70., 40.): ([70., 40.], [1., 0., 10.])}}
    old = ([120, 80], K, clock, moved, rotation, extra)
    new = ([120, 80], K, clock, origin, rotation, pairs)
    result = bench.compare("synthetic", old, new)
    assert result["observations"] == 3
    assert result["withinPixel"] == [0., 1.]
    assert result["median"] == pytest.approx([2., 0.], abs=.01)
    with pytest.raises(ValueError, match="clock"):
        bench.compare("synthetic", old, (new[0], K, clock+.05, *new[3:]))


def test_next_view_uses_the_first_landmark_and_the_last_observation():
    clock = np.array([0., .25, .5])
    K = np.array([[100., 0, 60], [0, 100., 40], [0, 0, 1.]])
    positions = np.array([[0., 0., 0.], [1., 0., 0.], [2., 0., 0.]])
    rotations = np.repeat(np.eye(3)[None], 3, axis=0)
    # A different second triangulation must have no influence on the prediction.
    pairs = {(0., .25): {(60., 40.): ([50., 40.], [0., 0., 10.])},
             (.25, .5): {(50., 40.): ([40., 40.], [0., 0., 100.])}}
    old = ([120, 80], K, clock, positions, rotations, pairs)
    wrong = positions.copy()
    wrong[-1, 0] += .4
    other = ([120, 80], K, clock, wrong, rotations, pairs)
    result = bench.next_view(old, other)
    assert result["observations"] == 1
    assert result["median"] == pytest.approx([0., 4.])
    assert result["withinPixel"] == [1., 0.]
