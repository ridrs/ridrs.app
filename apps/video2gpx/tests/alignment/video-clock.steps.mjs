// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { After, Before, Given, Then, When } from "@cucumber/cucumber";

const cwd = fileURLToPath(new URL("../../research/route-shape-matching/", import.meta.url));
const py = (script, dir) => execFileSync(".venv/bin/python", ["-c", script, dir], { cwd, encoding: "utf8" });
Before(function () { this.dir = mkdtempSync(join(tmpdir(), "video-clock-")); });
After(function () { rmSync(this.dir, { recursive: true }); });

Given("a ten fps video with missing frames and a flash at two seconds", function () {
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=black:s=128x128:r=10:d=3",
    "-vf", "drawbox=color=white:t=fill:enable='gte(t,2)',select='not(between(n,7,15))'",
    "-fps_mode", "vfr", "-c:v", "libx264", join(this.dir, "input.mp4")]);
});
When("the motion extractor reads the recording", function () {
  this.flash = Number(py(`
import sys, pathlib
from rsm.pipeline.vmsx import extract
d = pathlib.Path(sys.argv[1])
m = extract.extract(str(d/'input.mp4'), d, workers=1, height=128, hwaccel=False)
z = extract.load(d)
print(z['idx'][z['diff'].argmax()] / m['fps'])
`, this.dir));
});
Then("the flash starts at video second {int}", function (expected) { assert.equal(this.flash, expected); });

Given("alternating turns measured over disjoint windows at NTSC frame rate", function () {
  this.fps = 30000 / 1001;
});
When("the route builder assigns the recorded pair midpoints to the turns", function () {
  this.misassigned = Number(py(`
from types import SimpleNamespace
import numpy as np
from rsm.pipeline.tracks import pair_rad
fps, k = ${this.fps}, 8
turns = np.tile([0.3, -0.5], 30)
edges = np.arange(len(turns) + 1) * k / fps
series = SimpleNamespace(ta=edges[:-1], tb=edges[1:], dth=turns, vms=turns, meta=dict(k=k, fps=fps))
midpoints = (np.arange(len(turns)*k) + 0.5) / fps
pairs = SimpleNamespace(time=np.round(midpoints, 4))
print(np.count_nonzero(pair_rad(series, pairs) != np.repeat(turns/k, k)))
`, this.dir));
});
Then("every turn contains exactly the frame pairs that measured it", function () {
  assert.equal(this.misassigned, 0);
});

Given("the first and last matched positions are inside a kilometre-long road", function () {
  this.cells = [14, 18];
});
When("the local refiner constructs the search corridor", function () {
  this.endpointErrors = JSON.parse(py(`
import json, numpy as np
from rsm.pipeline import config as C, local, osm
from rsm.hmm import grid
g = osm.build_graph([(1, {"highway":"primary"}, [1,2])], {1:(45.,5.), 2:(45.,5.015)})
G = grid.build(g, None, h=C.H, sm=10)
cells = np.array(${JSON.stringify(this.cells)})
xy = local.search_path(g, None, dict(kappa=1, step_cell=cells))
print(json.dumps(np.linalg.norm(xy[[0,-1]] - G.xy[cells], axis=1).tolist()))
`, this.dir));
});
Then("its endpoints are the matched positions rather than the road junctions", function () {
  assert.ok(this.endpointErrors.every((d) => d < 1), JSON.stringify(this.endpointErrors));
});

Given("alternating video turns and mapped turns with different local delays", function () {
  this.turnTimes = [18, 30, 55, 81];
});
When("the refiner snaps unambiguous turn landmarks", function () {
  this.snap = JSON.parse(py(`
import json, numpy as np
from rsm.pipeline.turnmarks import snap
t = np.arange(0., 100.01, .2); s = 10*t; sg = np.arange(1001.)
tv = np.arange(101.); vt = ${JSON.stringify(this.turnTimes)}; mt = [20, 28, 57, 82]
def turns(grid, centers, width):
    return sum(sign*.05*np.exp(-.5*((grid-c)/width)**2) for sign,c in zip([1,-1,1,-1],centers))
v = turns(tv, vt, 1.4); m = turns(sg, np.array(mt)*10, 14)
ok = (t<50)|(t>60)
out, marks = snap(t,s,tv,v,sg,m,ok)
print(json.dumps([np.interp(vt,t,out).tolist(), bool(np.all(np.diff(out)>0)),
                  bool(np.all(out[~ok]==s[~ok]) and out[0]==s[0] and out[-1]==s[-1])]))
`, this.dir));
});
Then("the filmed turns hit their mapped positions without changing the ends or a gap", function () {
  assert.deepEqual(this.snap, [[200, 280, 550, 820], true, true]);
});

Given("a refined straight drive with an intro and a backwards cut", function () {
  py(`
import sys, pathlib, numpy as np, json
from tests.test_pipeline import _fake_export_run
d = pathlib.Path(sys.argv[1])
_fake_export_run(d)
f = d/'refine/result.npz'
r = dict(np.load(f))
r['s'][60:] -= 300
np.savez(f, **r)
(d/'rotation').mkdir()
(d/'rotation/cuts.json').write_text(json.dumps(dict(cut_times=[10, 59.9], intro_end=10)))
(d/'refine/summary.json').write_text(json.dumps(dict(cut_spans=[[59,60]])))
`, this.dir);
});
When("the drive is exported for Incyclist", function () {
  execFileSync(".venv/bin/python", ["-m", "rsm.pipeline", "export", "--out", this.dir,
    "--dest", join(this.dir, "track.gpx"), "--summary", join(this.dir, "export.json"),
    "--start-time", "2000-01-01T00:00:00Z"], { cwd });
});
Then("the GPX omits the intro and keeps both sides of the cut at their video times", function () {
  const segments = JSON.parse(py(`
import json, sys, pathlib, xml.etree.ElementTree as ET
from datetime import datetime
from pyproj import Transformer
tr = Transformer.from_crs(4326, 32631, always_xy=True)
x0, y0 = tr.transform(5.5, 44.5)
def point(p):
    t = datetime.fromisoformat(p.findtext('{*}time')) - datetime.fromisoformat('2000-01-01T00:00:00Z')
    x,y = tr.transform(float(p.get('lon')), float(p.get('lat')))
    return [t.total_seconds(), x-x0, y-y0]
print(json.dumps([[point(p) for p in s] for s in ET.parse(pathlib.Path(sys.argv[1])/'track.gpx').findall('.//{*}trkseg')]))
`, this.dir));
  assert.equal(segments.length, 2);
  assert.deepEqual([segments[0][0][0], segments[0].at(-1)[0], segments[1][0][0]], [11, 59, 60]);
  // 8 m per second, except the nine stopped seconds; right-hand lane 1.5 m south.
  for (const [p, east] of [[segments[0].at(-1), 400], [segments[1][0], 108]]) {
    assert.ok(Math.hypot(p[1] - east, p[2] + 1.5) < 0.02, JSON.stringify(p));
  }
});
