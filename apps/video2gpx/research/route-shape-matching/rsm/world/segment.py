# SPDX-License-Identifier: AGPL-3.0-or-later
"""The classes of a route's video frames (brief 21, ADR 0165): a semantic segmentation folded into the
classes the world is compared in, written as one PNG of class indices per frame (sky = 0).

UperNet ConvNeXt-base trained on ADE20K (openmmlab/upernet-convnext-base, MIT), read from safetensors
only. Needs requirements-world.txt (torch, transformers), in a venv of its own.

    python -m rsm.world.segment --frames RUN/frames --out RUN/classes
"""
from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

MODEL = "openmmlab/upernet-convnext-base"

# The classes, in the order of their indices. Sky first: the skyline is where it ends. `distant` is
# ADE's mountain and hill: slopes far off, whatever grows on them, which the road view draws as terrain.
CLASSES = ("sky", "distant", "rock", "forest", "grass", "terrain", "building", "road", "water", "barrier",
           "pole_sign", "transient", "other")
FOLD = {
    "sky": ("sky",),
    "distant": ("mountain", "hill"),
    "rock": ("rock", "stone"),
    "forest": ("tree", "palm"),
    "grass": ("grass", "field", "plant", "flower"),
    "terrain": ("earth", "land", "sand", "dirt track"),
    "building": ("building", "house", "skyscraper", "hovel", "tower", "awning", "booth", "shop"),
    "road": ("road", "sidewalk", "path", "runway", "floor"),
    "water": ("water", "river", "sea", "lake", "waterfall"),
    "barrier": ("fence", "railing", "wall", "bannister", "guardrail"),
    "pole_sign": ("pole", "signboard", "streetlight", "traffic light", "flag", "street lamp"),
    "transient": ("car", "person", "truck", "bus", "van", "bicycle", "minibike", "motorbike"),
}
# MPS pools only when the feature map (the input / 32) divides by the PSP bins 1, 2, 3, 6.
INPUT = (1152, 576)


def fold_of(labels: dict[int, str]) -> list[int]:
    """Each ADE label's class index: by its first name or any of its names ("tree", "house, ..."), else other."""
    out = []
    for i in range(len(labels)):
        names = [n.strip() for n in labels[i].split(",")]
        found = next((c for c, keys in FOLD.items() if any(n in keys for n in names)), "other")
        out.append(CLASSES.index(found))
    return out


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--frames", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args(argv)
    import numpy as np
    import torch
    from PIL import Image
    from transformers import AutoImageProcessor, UperNetForSemanticSegmentation

    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    dev = "mps" if torch.backends.mps.is_available() else "cpu"
    proc = AutoImageProcessor.from_pretrained(MODEL)
    model = UperNetForSemanticSegmentation.from_pretrained(MODEL, use_safetensors=True).to(dev).eval()
    lut = np.array(fold_of({int(k): v for k, v in model.config.id2label.items()}), np.uint8)
    frames = sorted(p for p in Path(a.frames).iterdir() if p.suffix.lower() in (".jpg", ".jpeg", ".png") and not p.name.startswith("."))
    shares, t0 = [], time.time()
    for f in frames:
        img = Image.open(f).convert("RGB")
        with torch.no_grad():
            inp = proc(images=img.resize(INPUT, Image.BICUBIC), do_resize=False, return_tensors="pt").to(dev)
            seg = proc.post_process_semantic_segmentation(model(**inp), target_sizes=[img.size[::-1]])[0].cpu().numpy()
        cls = lut[seg]
        Image.fromarray(cls, mode="L").save(out / f"{f.stem}.png")
        shares.append({c: round(float((cls == i).mean()), 4) for i, c in enumerate(CLASSES)})
        print(f.name, {c: v for c, v in shares[-1].items() if v > 0.02}, flush=True)
    (out / "classes.json").write_text(json.dumps(dict(model=MODEL, classes=CLASSES, frames=len(frames), seconds=round(time.time() - t0, 1),
                                                      share_mean={c: round(sum(s[c] for s in shares) / max(1, len(shares)), 4) for c in CLASSES}), indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
