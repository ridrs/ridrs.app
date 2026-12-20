# SPDX-License-Identifier: AGPL-3.0-or-later
import numpy as np
import pytest
from rsm.pipeline import camera_auto as auto, camera_fit as fit


def test_overlapping_windows_stop_at_edits_and_cover_the_tail():
    spans = auto.windows(53, {"intro_end": .3, "breaks": [29]})
    assert spans == [(.5, 20.5), (16.5, 29.), (29., 53.)]


def test_turn_landmarks_recover_a_station_error_without_matching_straights():
    arc = np.arange(300.)
    heading = .8*np.tanh((arc-150)/13)
    s = np.arange(80., 180., 2.)
    seen = np.interp(s+17, arc, heading) + 1.2
    assert fit.landmark(s, seen, arc, heading) == pytest.approx(17, abs=.5)
    assert fit.landmark(s, np.ones_like(s), arc, heading) is None


def test_road_and_sky_observations_do_not_use_a_vehicle_as_an_edge():
    mask = np.full((288, 512), 2, np.uint8)
    mask[:90] = 10
    mask[150:, 100:400] = 0
    mask[200, 97:100] = 13
    left, right, ok, sky = fit.measure(mask)
    assert (left[201], right[201]) == (100, 400) and ok[201] and not ok[200]
    assert np.all(sky == 90)


def test_segmentation_reuses_only_identical_decoded_images(tmp_path):
    from rsm.pipeline import camera_worker as worker
    (tmp_path/"rgb").mkdir()
    for name, pixels in zip(["a", "b", "c"], [b"same", b"changed", b"same"]):
        (tmp_path/"rgb"/name).write_bytes(pixels)
    import hashlib
    mask = np.array([[10, 0]], np.uint8)
    np.savez(tmp_path/"previous.npz", digests=[hashlib.sha256(b"same").hexdigest()], masks=[mask])
    digests, cached = worker.reusable(tmp_path, ["a", "b", "c"], tmp_path/"previous.npz")
    assert digests[0] == digests[-1] and digests[1] not in cached
    assert np.array_equal(cached[digests[0]], mask)
