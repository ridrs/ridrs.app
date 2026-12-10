<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Manual Check: The Road View Through a Video's Lens

How it came about: [ADR 0165](../../decisions/0165-the-road-view-seen-through-a-videos-lens.md), brief 21, stage 1.

Run in `apps/same-view`, for a downloaded route with its terrain and a video of it on the device (ffmpeg installed, and Godot's editor build in `tools/godot/Godot.app` beside the checkout or named by `RIDRS_GODOT`; Godot opens a small window while it draws):

```bash
pnpm same-view frames --route <media>/videos/<source>/<route> --video <media>/videos/<source>/<video> --out <run> --from 0 --to 2000
```

Segment the frames in video2gpx's `research/route-shape-matching`, in a venv with `requirements-world.txt`:

```bash
python -m rsm.world.segment --frames <run>/frames --out <run>/classes
```

Then fit the lens and open the gallery:

```bash
pnpm same-view compare --run <run>
pnpm same-view serve --run <run>
```

In the gallery at `http://127.0.0.1:4720/`, each frame has the video's skyline in yellow and the road view's in red. Score 20 pairs from 1 (nothing alike) to 5 (terrain, skyline and road where they are in the video), ignoring what Godot does not draw yet (houses, trees, guard rails), and save.

Record the video, the lens `compare` printed, the median skyline per pair, and which scores the pairs below and above which skyline distance got: the threshold of brief 21 is the skyline distance below which pairs score 4 or 5.

With a world file (`--world <world.pmtiles>`, else the route folder's `world.pmtiles`, [ADR 0168](../../decisions/0168-the-world-along-a-route-built-from-data.md)), `compare` also prints the class score: per class (sky, terrain, road, building, tree) the median overlap of the segmented frames and Godot's view. Record it beside a run without the world.
