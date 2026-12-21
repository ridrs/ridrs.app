#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-or-later
set -eu
here=$(cd "$(dirname "$0")" && pwd)
python="$here/../route-shape-matching/.venv/bin/python"
export PYTHONPATH="$here" PYTHONDONTWRITEBYTECODE=1
export OMP_NUM_THREADS=2 OPENBLAS_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=2
export FUSION_FRAMES=$(cd "${2:?Pass the camera-path frames directory}" && pwd)
test -s "$FUSION_FRAMES/index.json"
test -x "$python"
# The new directory is a sibling of the immutable reference runs.
cd "$(dirname "${1:?Pass a new experiment directory}")"
test -s hybrid-f5/run/manifest.json
test -s fusion-f5/work/ground.npz
name=$(basename "$1")
mkdir -- "$name"
cd -- "$name"
mkdir work parts export
for file in ../fusion-f5/work/{s[0-9]*.npz,refined.npz,path.json,road.json,height.npy,ground.npz,h*bin,v.bin,f.bin,classify.dylib};do
  test -s "$file"
  ln -s "../$file" work/
done
run_step() {
  local step=$1
  shift
  "$python" -u "$here/$step.py" "$@"
}
run_step rays
run_step inspect_train
run_step extend {0..19}
run_step fit
# The visibility pass measures the first fit before the final weld and fence adjustment.
for step in initial/bake recast bake finish seams audit conflicts validate sections masonry;do
  run_step "$step"
done
