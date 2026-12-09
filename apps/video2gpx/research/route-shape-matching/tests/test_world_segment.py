# SPDX-License-Identifier: AGPL-3.0-or-later
"""rsm.world.segment folds ADE20K's labels into the world's classes, without torch."""
from rsm.world.segment import CLASSES, fold_of


def test_sky_is_class_zero():
    assert CLASSES[0] == "sky"


def test_labels_fold_by_any_of_their_names():
    labels = {0: "sky", 1: "mountain, mount", 2: "tree", 3: "house", 4: "fence, fencing", 5: "car, auto, automobile", 6: "ceiling", 7: "rock, stone"}
    folded = [CLASSES[i] for i in fold_of(labels)]
    assert folded == ["sky", "distant", "forest", "building", "barrier", "transient", "other", "rock"]
