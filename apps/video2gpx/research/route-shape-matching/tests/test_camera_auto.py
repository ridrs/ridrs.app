# SPDX-License-Identifier: AGPL-3.0-or-later
import numpy as np
import pytest
from rsm.pipeline import camera_auto as auto


def test_overlapping_solves_stay_within_one_shot():
    t = np.arange(6000)/4
    shots = t >= 800
    spans = list(auto.sections(t, t*9, shots))
    assert np.array_equal(np.unique(np.concatenate(spans)), np.arange(len(t)))
    assert np.intersect1d(spans[0], spans[1]).size == 48
    assert all(len(span) <= 1200 and len(set(shots[span])) == 1 for span in spans)


def test_one_decode_never_tracks_through_cuts_stops_or_unmatched_frames(tmp_path, monkeypatch):
    recording = auto.Recording(tmp_path)
    clock = np.arange(201)/20
    grid = dict(t=clock, s=clock*8, in_still=(clock >= 3) & (clock <= 4), extrap=clock < 1)
    def track(images, _):
        assert not min(images) < 6 <= max(images)
        assert not any(3 <= t <= 4 or t < 1 for t in images)
        return np.ones((len(images), 35, 2))
    monkeypatch.setattr(auto.frames, "track_points", track)
    t, s, shot = auto.capture(zip(clock, clock), recording, grid, {"times": [6.]}, 10., lambda *_: None)
    assert len(list(auto.sections(t, s, shot))) == 3
    assert [r[0] for r in recording.source()] == list(clock)
    assert recording((1., 1.05, 1.10, 1.15, 1.20, 1.25)).shape == (6, 35, 2)
    assert recording((1., 1.05)) is None


def test_recording_uses_only_the_current_pair_and_a_partial_tail(tmp_path, monkeypatch):
    recording = auto.Recording(tmp_path)
    clock = np.arange(16)/20
    grid = dict(t=clock, s=clock*8, in_still=clock < 0, extrap=clock < 0)
    monkeypatch.setattr(auto.frames, "track_points", lambda images, _: np.ones((len(images), 30, 2)))
    t, _, _ = auto.capture(zip(clock, clock), recording, grid, {}, .76, lambda *_: None, max_station=4)
    assert t == pytest.approx([0., .25, .5])
    assert recording(clock[10:]).shape == (6, 30, 2)


def test_nearby_timestamp_never_advances_an_image_across_a_cut(tmp_path, monkeypatch):
    recording = auto.Recording(tmp_path)
    clock = np.arange(11)/10
    grid = dict(t=clock, s=clock*8, in_still=clock < 0, extrap=clock < 0)
    pts = np.arange(20)/20
    pts[12] = .596
    monkeypatch.setattr(auto.frames, "track_points", lambda images, _: np.ones((len(images), 30, 2)))
    t, _, _ = auto.capture(zip(pts[12:], pts[12:]), recording, grid, {"times": [.6]}, 1., lambda *_: None)
    assert t[0] >= .6
    assert .596 not in recording.files
