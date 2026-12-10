# SPDX-License-Identifier: AGPL-3.0-or-later
"""Writes the test route of tests/features/world/route-terrain.feature and its terrain, with video2gpx route-terrain (ADR 0163).

The route: 2 km due north from 46.5 N, 10 E, climbing 5 % from 1000 m, a point every 5 m. The terrain: a valley along it whose sides
rise 20 % on either side, 15 m of trees on it, a tunnel from 0.9 to 1.1 km, a bridge from 1.5 to 1.6 km. Zooms 12 (+-3 km), 13 (+-1.5 km), 15 (+-400 m).
The world (ADR 0168): three buildings and a row of trees, as tests/features/world/route-world-file.feature describes them.

  cd apps/video2gpx/research/route-shape-matching && .venv/bin/python ../../../../tests/fixtures/terrain/make-fixture.py
"""
import json
import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path.cwd()))
from rsm.pipeline import routeterrain as T  # noqa: E402

HERE = Path(__file__).resolve().parent
LAT0, LON0, M = 46.5, 10.0, T.M_PER_DEG

s = np.arange(0.0, 2000.0 + 1e-6, 5.0)
lat, lon, ele = LAT0 + s / M, np.full(len(s), LON0), 1000.0 + 0.05 * s
pts = "\n".join(f'<trkpt lat="{a:.7f}" lon="{b:.7f}"><ele>{z:.1f}</ele></trkpt>' for a, b, z in zip(lat, lon, ele))
(HERE / "route.gpx").write_text(f'<?xml version="1.0"?>\n<gpx version="1.1" creator="make-fixture.py"><trk><name>Terrain test</name><trkseg>\n{pts}\n</trkseg></trk></gpx>\n')
(HERE / "elevation.json").write_text(json.dumps({"tunnels": [[0.9, 1.1]], "bridges": [[1.5, 1.6]]}))


def heights(la, lo, zoom):
    east = (lo - LON0) * M * math.cos(math.radians(LAT0))
    north = (la - LAT0) * M
    return 1000.0 + 0.05 * north + 0.2 * np.abs(east) + 15.0, (["glo30", "test_dtm"] if zoom >= 13 else ["glo30"])


rep = T.route_terrain(HERE / "route.gpx", HERE / "terrain.pmtiles", heights=heights, report_in=HERE / "elevation.json",
                      zooms=((12, 3000.0), (13, 1500.0), (15, 400.0)),
                      attributions={"glo30": "Copernicus test", "test_dtm": "DTM test, CC BY 4.0"},
                      licences={"glo30": "Copernicus", "test_dtm": "CC-BY-4.0"})
(HERE / "elevation.json").unlink()
print(json.dumps({k: rep[k] for k in ("tiles", "size", "per_zoom")}))

# ------------------------------------------------------------------ the world (ADR 0168), with video2gpx route-world
from rsm.pipeline import routeworld as W  # noqa: E402

K = M * math.cos(math.radians(LAT0))


def at(north, east):
    return LAT0 + north / M, LON0 + east / K


# buildings: (osm id, centre north, centre east, width east-west, depth north-south, nDSM height, tags)
BUILDINGS = [(101, 300.0, 30.0, 10.0, 12.0, 8.0, {"building": "house", "roof:shape": "hipped"}),
             (102, 600.0, -40.0, 20.0, 40.0, 6.0, {"building": "industrial"}),
             (103, 1000.0, 1500.0, 10.0, 10.0, 7.0, {"building": "house"})]
TREES = [(n, 15.0) for n in range(1200, 1401, 10)] + [(1300, 450.0)]
nodes, ways = [], []
for osm_id, n0, e0, wd, dp, _h, tags in BUILDINGS:
    refs = []
    for k, (dn, de) in enumerate(((-dp / 2, -wd / 2), (-dp / 2, wd / 2), (dp / 2, wd / 2), (dp / 2, -wd / 2))):
        la, lo = at(n0 + dn, e0 + de)
        nodes.append(f'<node id="{osm_id * 10 + k}" version="1" lat="{la:.8f}" lon="{lo:.8f}"/>')
        refs.append(osm_id * 10 + k)
    nd = "".join(f'<nd ref="{r}"/>' for r in refs + refs[:1])
    tg = "".join(f'<tag k="{k}" v="{v}"/>' for k, v in tags.items())
    ways.append(f'<way id="{osm_id}" version="1">{nd}{tg}</way>')
osm = HERE / "world.osm"
osm.write_text('<?xml version="1.0"?>\n<osm version="0.6" generator="make-fixture.py">\n' + "\n".join(nodes + ways) + "\n</osm>\n")


def ndsm(la, lo):
    north, east = (la - LAT0) * M, (lo - LON0) * K
    z = np.zeros(len(la))
    for _id, n0, e0, wd, dp, h, _t in BUILDINGS:
        z[(np.abs(north - n0) <= dp / 2) & (np.abs(east - e0) <= wd / 2)] = h
    for n0, e0 in TREES:   # crowns 20 m high, their top 1 m in radius, 4 m wide
        z = np.maximum(z, 20.0 - 5.0 * np.maximum(0.0, np.hypot(north - n0, east - e0) - 1.0))
    return z


try:
    rep = W.route_world(HERE / "route.gpx", HERE / "world.pmtiles", osm, ndsm,
                        [{"name": "test_dsm", "attribution": "DSM test, CC BY 4.0", "licence": "CC-BY-4.0"}])
finally:
    osm.unlink()
print(json.dumps({k: rep[k] for k in ("buildings", "trees", "tiles", "size")}))
