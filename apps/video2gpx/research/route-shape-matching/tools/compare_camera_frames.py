# SPDX-License-Identifier: AGPL-3.0-or-later
"""Compare two frame archives on identical tracked control observations.

From the pipeline directory, run python -m tools.compare_camera_frames VIDEO OLD_DIR NEW_DIR.
This diagnostic deliberately retracks the source independently of the stored poses.
"""
import argparse
import json
from pathlib import Path

import cv2 as cv
import numpy as np

from rsm.pipeline import camera_frames as frames


def read(folder):
    meta = json.loads((folder/"index.json").read_text())
    times, centres, rotations, pairs = [], [], [], {}
    for file in meta["summary"]["chunks"]:
        with np.load(folder/file) as block:
            times.append(block["t"])
            centres.append(block["C"])
            rotations.append(block["R"])
            if "control" not in block:
                continue
            use = block["control"].astype(bool)
            t0, t1, uv, end, xyz = [block[k][use] for k in ("t0", "t1", "uv0", "uv1", "xyz")]
            for a, b, point, last, X in zip(t0, t1, uv, end, xyz):
                pairs.setdefault((a, b), {})[tuple(point)] = (last, X)
    return (meta["size"], np.asarray(meta["K"]), np.concatenate(times), np.concatenate(centres),
            np.concatenate(rotations), pairs)


def shared_tracks(images, left, right):
    """Match both timestamps and start pixels. Check the retracked endpoints in both archives."""
    keys = sorted(left.keys() & right.keys())
    if not keys:
        return None
    path = [np.asarray(keys, np.float32)]
    keep = np.ones(len(keys), bool)
    for first, last in zip(images, images[1:]):
        nxt, ok = frames.flow(first, last, path[-1])
        keep &= ok
        path.append(nxt)
    xyz = []
    for group in (left, right):
        ends, world = map(np.stack, zip(*(group[key] for key in keys)))
        keep &= np.linalg.norm(path[-1]-ends, axis=1) < .1
        xyz.append(world)
    if keep.any():
        return np.asarray(path)[1:-1, keep], [X[keep] for X in xyz]


def compare(video, old, new):
    size, _, clock = old[:3]
    if new[0] != size or not np.array_equal(new[2], clock):
        raise ValueError("Both archives must use the same video clock and tracking resolution.")
    pairs = sorted(old[-1].keys() & new[-1].keys())
    it = iter(pairs)
    pair = next(it, None)
    images, errors = [], []
    for i, (t, image) in enumerate(frames.decode(video, size, clock[-1]+.01)):
        if pair is None:
            break
        if i >= len(clock) or abs(t-clock[i]) > 1e-6:
            raise ValueError("The source clock does not match the archives.")
        if t < pair[0]:
            continue
        images.append(image)
        if t < pair[1]:
            continue
        if len(images) > 2:
            tracks = shared_tracks(images, old[-1][pair], new[-1][pair])
            if tracks is not None:
                observed, xyz = tracks
                ix = slice(i-len(images)+2, i)
                part = []
                for (_, K, _, C, R, _), X in zip((old, new), xyz):
                    cam = (X-C[ix, None])@R[ix].transpose(0, 2, 1)
                    projected = (cam@K.T)[:, :, :2]/np.maximum(cam[:, :, 2:], .01)
                    part.append(np.linalg.norm(projected-observed, axis=2).ravel())
                errors.append(np.stack(part, axis=1).astype(np.float32))
        pair = next(it, None)
        images = [image] if pair and t == pair[0] else []
    if pair or not errors:
        raise ValueError("Incomplete source or no common control tracks.")
    return summary(errors)


def next_view(old, new):
    """Project A–B landmarks into C. Link controls through their pixel in the shared view B."""
    from scipy.spatial import cKDTree
    if old[0] != new[0] or not np.array_equal(old[2], new[2]):
        raise ValueError("Both archives must use the same video clock and tracking resolution.")
    pairs = sorted(old[-1].keys() & new[-1].keys())
    errors = []
    for left, right in zip(pairs, pairs[1:]):
        if left[1] != right[0]:
            continue
        first, second = [sorted(old[-1][k].keys() & new[-1][k].keys()) for k in (left, right)]
        if not first or not second:
            continue
        shared, target = [], []
        for archive in (old, new):
            shared.append(np.stack([archive[-1][left][p][0] for p in first]))
            target.append(np.stack([archive[-1][right][p][0] for p in second]))
        distance, index = cKDTree(second).query(shared[0])
        keep = ((distance < .75) & (np.linalg.norm(shared[0]-shared[1], axis=1) < .1)
                & (np.linalg.norm(target[0]-target[1], axis=1)[index] < .1))
        if not keep.any():
            continue
        observed = target[0][index[keep]]
        part = []
        for _, K, t, C, R, points in (old, new):
            X = np.stack([points[left][key][1] for key in first])[keep]
            i = np.searchsorted(t, right[1])
            cam = (X-C[i])@R[i].T
            prediction = (cam@K.T)[:, :2]/np.maximum(cam[:, 2:], .01)
            part.append(np.linalg.norm(prediction-observed, axis=1))
        errors.append(np.stack(part, axis=1))
    if not errors:
        raise ValueError("No matching three-view observations.")
    return summary(errors)


def summary(errors):
    e = np.concatenate(errors)
    return dict(observations=len(e), withinPixel=(e <= 1).mean(axis=0).tolist(),
                median=np.median(e, axis=0).tolist(), p90=np.percentile(e, 90, axis=0).tolist())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video", type=Path, nargs="?")
    for name in ("old", "new"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--next-view", action="store_true", help="predict the next anchor using archived tracks only")
    args = parser.parse_args()
    if not args.video and not args.next_view:
        parser.error("Provide the original video for the intermediate-frame comparison.")
    cv.setNumThreads(3)
    old, new = read(args.old), read(args.new)
    report = next_view(old, new) if args.next_view else compare(args.video, old, new)
    print(json.dumps(report, indent=2))
