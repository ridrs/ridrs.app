# SPDX-License-Identifier: AGPL-3.0-or-later
"""Compare review policies against a frozen, offline set of 5 m targets. Never imported by the app.

python tools/compare_elevation_decisions.py targets.json old_profile.json new_profile.json comparison.csv
"""
import argparse
import csv
import json
from pathlib import Path

import numpy as np


def policy(row, base, mode):
    if row["status"] in ("manual", "auto", "kept") or mode == "original":
        return base
    if mode == "previous":
        if row["status"] != "proposed":
            return base
        return np.array(max(row["lines"], key=lambda c: c["score"])["z"])
    kind = row.get("recommendation") if mode == "recommended" else mode
    for line in row["lines"]:
        if line["kind"] == kind:
            return np.array(line["z"])
    return base


def compare(target, previous, current):
    if target["step_m"] != 5 or any(p["ds"] != 5 or p["s0"] != 0 for p in (previous, current)):
        raise ValueError("Expected the same 5 m grid")
    cases = target["sections"]
    if len(cases) != len(previous["sections"]) or len(cases) != len(current["sections"]):
        raise ValueError("The set of review intervals has changed")
    for case, old, new in zip(cases, previous["sections"], current["sections"]):
        l, r = new["left"], new["right"]
        for section in (new, old):
            if (section["shape"] != case["shape"] or section["left"]*5 != case["start_m"]
                    or section["right"]*5 != case["end_m"]):
                raise ValueError(f"Geometry mismatch at {case['start_m']} m")
        base = np.array(previous["z"][l:r+1])
        new_base = np.array(current["z"][l:r+1])
        target_z = case["heights_m"]
        for mode in ("original", "previous", "curve", "lidar", "recommended"):
            y = policy(new, new_base, mode) if mode in ("recommended", "curve", "lidar") else policy(old, base, mode)
            row = dict(start_m=l*5, end_m=r*5, target=case["decision"], method=mode,
                       changed=not np.array_equal(y,base), grade_mae_pp=None, height_mae_m=None)
            if target_z is not None:
                # The same 50 m difference as the UI. Include unchanged approaches on both
                # sides so a 30 m interval is scored and bad joins count against a proposal.
                if len(target_z) != len(base):
                    raise ValueError("Target length mismatch")
                err = y-np.asarray(target_z)
                extended = np.pad(err,5)
                row.update(grade_mae_pp=float(2*np.mean(abs(extended[10:]-extended[:-10]))),
                           height_mae_m=float(np.mean(abs(err))))
            yield row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("target", "previous", "current", "csv"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    rows = list(compare(*(json.loads(path.read_text()) for path in (args.target,args.previous,args.current))))
    if not rows:
        raise ValueError("Empty evaluation")
    with args.csv.open("w",encoding="utf-8-sig",newline="") as stream:
        writer = csv.DictWriter(stream,fieldnames=rows[0],delimiter=";")
        writer.writeheader()
        writer.writerows(rows)
    for label in dict.fromkeys(r["target"] for r in rows):
        for method in dict.fromkeys(r["method"] for r in rows):
            sub = [r for r in rows if r["target"]==label and r["method"]==method]
            print(label, method, sum(r["changed"] for r in sub), "/", len(sub), "changed",
                  *(f"{key}={np.mean(values):.3f}" for key in ("grade_mae_pp","height_mae_m")
                    if (values:=[r[key] for r in sub if r[key] is not None])))


if __name__ == "__main__":
    main()
