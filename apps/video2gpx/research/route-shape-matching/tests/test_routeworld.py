# SPDX-License-Identifier: AGPL-3.0-or-later
"""route-world (brief 21 stage 2, ADR 0168): buildings and trees along a route as vector tiles in one PMTiles file.
Synthetic OSM and nDSM only, no network."""
import gzip
import json
import math

import numpy as np
import pytest

pytest.importorskip("mapbox_vector_tile")
pytest.importorskip("osmium")
import mapbox_vector_tile  # noqa: E402
from pmtiles.reader import MmapSource, Reader  # noqa: E402

from rsm.pipeline import routeworld as W  # noqa: E402

M = 111_195.0
LAT0, LON0 = 46.9, 11.0
K = M * math.cos(math.radians(LAT0))


def at(north, east):
    return LAT0 + north / M, LON0 + east / K


def write_route(path):
    s = np.arange(0.0, 1000.0 + 1e-6, 5.0)
    pts = "".join(f'<trkpt lat="{LAT0 + d / M:.7f}" lon="{LON0:.7f}"><ele>{1000 + 0.05 * d:.1f}</ele></trkpt>' for d in s)
    path.write_text(f'<?xml version="1.0"?><gpx version="1.1"><trk><name>T</name><trkseg>{pts}</trkseg></trk></gpx>')


# (id, north, east, width, depth, nDSM height, tags)
HOUSES = [(1, 200.0, 25.0, 10.0, 8.0, 9.0, {"building": "house", "roof:shape": "flat"}),
          (2, 500.0, -30.0, 12.0, 12.0, 0.0, {"building": "yes", "building:levels": "3"}),
          (3, 700.0, 30.0, 6.0, 6.0, 0.0, {"building": "shed"})]
TREES = [(300.0, 12.0), (300.0, 20.0), (800.0, -15.0), (205.0, 25.0)]   # the last stands in house 1


def write_osm(path):
    nodes, ways = [], []
    for i, n0, e0, w, d, _h, tags in HOUSES:
        refs = []
        for k, (dn, de) in enumerate(((-d / 2, -w / 2), (-d / 2, w / 2), (d / 2, w / 2), (d / 2, -w / 2))):
            la, lo = at(n0 + dn, e0 + de)
            nodes.append(f'<node id="{i * 10 + k}" version="1" lat="{la:.8f}" lon="{lo:.8f}"/>')
            refs.append(i * 10 + k)
        nd = "".join(f'<nd ref="{r}"/>' for r in refs + refs[:1])
        tg = "".join(f'<tag k="{k}" v="{v}"/>' for k, v in tags.items())
        ways.append(f'<way id="{i}" version="1">{nd}{tg}</way>')
    path.write_text('<?xml version="1.0"?><osm version="0.6">' + "".join(nodes + ways) + "</osm>")


def ndsm(la, lo):
    north, east = (la - LAT0) * M, (lo - LON0) * K
    z = np.zeros(len(la))
    for _i, n0, e0, w, d, h, _t in HOUSES:
        z[(np.abs(north - n0) <= d / 2) & (np.abs(east - e0) <= w / 2)] = h
    for n0, e0 in TREES:
        z = np.maximum(z, 18.0 - 5.0 * np.maximum(0.0, np.hypot(north - n0, east - e0) - 1.0))
    return z


@pytest.fixture
def world(tmp_path):
    write_route(tmp_path / "route.gpx")
    write_osm(tmp_path / "map.osm")
    rep = W.route_world(tmp_path / "route.gpx", tmp_path / "world.pmtiles", tmp_path / "map.osm", ndsm,
                        [{"name": "dsm", "attribution": "DSM test", "licence": "CC-BY-4.0"}])
    return tmp_path, rep


def decoded(path):
    from pmtiles.reader import all_tiles
    with open(path, "rb") as f:
        src = MmapSource(f)
        meta = Reader(src).metadata()
        out = {"buildings": [], "trees": []}
        for (z, x, y), data in all_tiles(src):
            for name, layer in mapbox_vector_tile.decode(gzip.decompress(data), default_options={"y_coord_down": True}).items():
                out[name] += [dict(f["properties"], id=f["id"], z=z) for f in layer["features"]]
    return meta, out


def test_buildings_take_their_height_from_the_ndsm_else_from_levels_else_a_default(world):
    path, rep = world
    meta, got = decoded(path / "world.pmtiles")
    by = {b["id"]: b for b in got["buildings"]}
    assert set(by) == {1, 2, 3}
    assert by[1]["height"] == pytest.approx(9.0, abs=0.2) and by[1]["roof"] == "flat"
    assert by[2]["height"] == pytest.approx(3 * W.LEVEL_M + W.LEVEL_M / 2) and by[2]["roof"] == "gable"
    assert by[3]["height"] == W.DEFAULT_HEIGHT_M
    assert all(b["z"] == W.BUILDINGS_ZOOM for b in got["buildings"])
    assert rep["roofs"] == {"gable": 2, "hip": 0, "flat": 1}


def test_trees_are_the_ndsm_peaks_clear_of_buildings(world):
    path, _rep = world
    _meta, got = decoded(path / "world.pmtiles")
    assert len(got["trees"]) == 3                       # not the one in house 1
    assert all(t["height"] == pytest.approx(18.0, abs=0.5) for t in got["trees"])
    assert all(W.CROWN_M[0] <= t["crown"] <= W.CROWN_M[1] for t in got["trees"])
    assert all(t["z"] == W.TREES_ZOOM for t in got["trees"])


def test_the_file_credits_osm_under_the_odbl_and_is_the_same_on_every_run(world, tmp_path):
    path, _rep = world
    meta, _got = decoded(path / "world.pmtiles")
    assert meta["format"] == "ridrs-route-world" and meta["version"] == 1 and meta["licence"] == "ODbL-1.0"
    assert [s["attribution"] for s in meta["sources"]] == ["© OpenStreetMap contributors", "DSM test"]
    assert [l["name"] for l in meta["layers"]] == ["buildings", "trees"]
    again = W.route_world(path / "route.gpx", path / "again.pmtiles", path / "map.osm", ndsm,
                          [{"name": "dsm", "attribution": "DSM test", "licence": "CC-BY-4.0"}])
    assert (path / "again.pmtiles").read_bytes() == (path / "world.pmtiles").read_bytes()
    assert again["trees"] == 3


class FakeModel:
    """a surface or terrain model over a box of longitudes, with data only east of `data_from` (NaN west of it)"""

    def __init__(self, name, lon_box, data_from, height):
        self.name, self.attribution, self.licence = name, f"{name} (c)", "CC0 1.0"
        self.box, self.data_from, self.height = lon_box, data_from, height

    def covers(self, lon, lat):
        return (np.asarray(lon) >= self.box[0]) & (np.asarray(lon) <= self.box[1])

    def open(self, _dir):
        return self

    def sample(self, lat, lon):
        lon = np.asarray(lon, float)
        return np.where(lon >= self.data_from, self.height, np.nan)


def test_the_surface_model_takes_the_next_pair_only_where_the_first_has_no_data(tmp_path):
    s = W.SurfaceModel(tmp_path, fetch=False)
    # the first pair's box reaches over the second's region but has data only east of 11.0, as BEV's 50 km files do
    s.pairs = [(FakeModel("a_dsm", (10.0, 12.0), 11.0, 105.0), FakeModel("a_dtm", (10.0, 12.0), 11.0, 100.0)),
               (FakeModel("b_dsm", (10.5, 11.5), 10.5, 208.0), FakeModel("b_dtm", (10.5, 11.5), 10.5, 200.0))]
    lon = np.array([10.2, 10.7, 11.2])
    z = s(np.full(3, 46.9), lon)
    assert np.isnan(z[0])                         # neither has data
    assert z[1] == pytest.approx(8.0)              # only the second
    assert z[2] == pytest.approx(5.0)              # the first wins where both have data
    assert [x["name"] for x in s.sources()] == ["a_dsm", "a_dtm", "b_dsm", "b_dtm"]
    only_first = W.SurfaceModel(tmp_path, fetch=False)
    only_first.pairs = s.pairs
    only_first(np.array([46.9]), np.array([11.2]))
    assert [x["name"] for x in only_first.sources()] == ["a_dsm", "a_dtm"]
