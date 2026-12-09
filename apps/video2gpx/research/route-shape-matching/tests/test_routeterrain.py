# SPDX-License-Identifier: AGPL-3.0-or-later
"""route-terrain (brief 20, ADR 0163): the terrain around a route as Terrain-RGB tiles in one PMTiles file, the road burned in.
Synthetic heights only, no network, no DEM directory."""
import json
import math
import zlib

import numpy as np
import pytest

pmtiles = pytest.importorskip("pmtiles")
from pmtiles.reader import MmapSource, Reader  # noqa: E402
from pmtiles.tile import zxy_to_tileid  # noqa: E402

from rsm.pipeline import routeterrain as T  # noqa: E402

M_PER_DEG = 111_195.0
LAT0, LON0 = 46.9, 11.0


def gpx_text(lat, lon, ele) -> str:
    pts = "\n".join(f'<trkpt lat="{a:.7f}" lon="{b:.7f}"><ele>{z:.1f}</ele></trkpt>' for a, b, z in zip(lat, lon, ele))
    return f'<?xml version="1.0"?><gpx version="1.1"><trk><name>Test</name><trkseg>{pts}</trkseg></trk></gpx>'


def north_line(length=2000.0, step=5.0, grade=0.05):
    """due north from LAT0, LON0 at 1000 m, climbing `grade`"""
    s = np.arange(0.0, length + 1e-6, step)
    return LAT0 + s / M_PER_DEG, np.full(len(s), LON0), 1000.0 + s * grade


def decode(png: bytes) -> np.ndarray:
    """heights of a Terrain-RGB PNG written by routeterrain (8-bit RGB, filter 0 rows)"""
    assert png[:8] == b"\x89PNG\r\n\x1a\n"
    pos, idat, w, h = 8, b"", 0, 0
    while pos < len(png):
        n = int.from_bytes(png[pos:pos + 4], "big"); kind = png[pos + 4:pos + 8]; data = png[pos + 8:pos + 8 + n]
        if kind == b"IHDR":
            w, h = int.from_bytes(data[:4], "big"), int.from_bytes(data[4:8], "big")
        elif kind == b"IDAT":
            idat += data
        pos += 12 + n
    raw = np.frombuffer(zlib.decompress(idat), np.uint8).reshape(h, 1 + 3 * w)
    assert (raw[:, 0] == 0).all()
    rgb = raw[:, 1:].reshape(h, w, 3).astype(np.int64)
    return -10000.0 + (rgb[..., 0] * 65536 + rgb[..., 1] * 256 + rgb[..., 2]) * 0.1


def test_the_line_is_the_road_views_line_and_leaves_a_straight_even_road_as_it_is():
    lat, lon, ele = north_line()
    line = T.smoothed_line(lat, lon, ele)
    assert abs(line["length"] - 2000.0) < 0.1
    assert line["s"][0] == 0 and line["s"][-1] == math.ceil(line["length"])
    assert np.allclose(np.diff(line["s"]), 1.0)          # every whole metre, as the road view's samples
    # a straight, even road is left as it is, up to its ends (point reflection, as the road view's line)
    assert np.allclose(line["lon"], LON0, atol=1e-9)
    assert np.allclose(line["z"], 1000.0 + line["s"] * 0.05, atol=0.02)
    assert np.allclose((line["lat"] - LAT0) * M_PER_DEG, line["s"], atol=0.5)


def test_the_line_rounds_a_corner_as_the_road_view_does():
    # 200 m north, then 200 m east: a right angle
    s = np.arange(0.0, 200.0 + 1e-6, 5.0)
    lat = np.concatenate([LAT0 + s / M_PER_DEG, np.full(40, LAT0 + 200 / M_PER_DEG)])
    lon = np.concatenate([np.full(len(s), LON0), LON0 + s[1:] / (M_PER_DEG * math.cos(math.radians(LAT0)))])
    line = T.smoothed_line(lat, lon, np.full(len(lat), 1000.0))
    # the corner is cut by a few metres (sigma 6 m), never more than 6 m
    x, y = T.to_metres(line["lat"], line["lon"], LAT0, LON0)
    corner = np.hypot(x - 0.0, y - 200.0).min()
    assert 1.0 < corner < 6.0


def test_tiles_cover_the_corridor_of_each_zoom():
    lat, lon, ele = north_line()
    line = T.smoothed_line(lat, lon, ele)
    tiles = T.tiles_along(line, ((13, 5000.0), (15, 1000.0)))
    by_zoom = {z: {(x, y) for zz, x, y in tiles if zz == z} for z in (13, 15)}
    assert by_zoom[13] and by_zoom[15]
    # every point within the corridor lies in a tile of that zoom
    for z, r in ((13, 5000.0), (15, 1000.0)):
        for dx in (-r * 0.99, 0.0, r * 0.99):
            for along in (0.0, 1000.0, 2000.0):
                la = LAT0 + along / M_PER_DEG
                lo = LON0 + dx / (M_PER_DEG * math.cos(math.radians(la)))
                x, y = T.tile_of(la, lo, z)
                assert (x, y) in by_zoom[z], (z, dx, along)
    # and not much beyond it: a 2 km line and 1 km either side is about 4 x 4 z15 tiles of 0.82 km
    assert len(by_zoom[15]) <= 25


def test_terrain_rgb_keeps_heights_to_a_tenth_of_a_metre():
    h = np.linspace(-50.0, 4800.0, 256 * 256).reshape(256, 256)
    assert np.abs(decode(T.encode_png(h)) - h).max() <= 0.05 + 1e-9


def test_the_road_is_burned_in_flat_and_blended_into_the_terrain():
    lat, lon, ele = north_line()
    line = T.smoothed_line(lat, lon, ele)
    burner = T.Burner(line, tunnels=[], bridges=[])
    # pixels across the road at 1000 m: the terrain is the road + 15 m (trees, a cutting) everywhere
    across = np.array([-40.0, -20.0, -5.0, -2.0, 0.0, 2.0, 5.0, 12.0, 25.0, 40.0])
    la = np.full(len(across), LAT0 + 1000.0 / M_PER_DEG)
    lo = LON0 + across / (M_PER_DEG * math.cos(math.radians(LAT0)))
    road = 1000.0 + 1000.0 * 0.05
    burned = burner.burn(la, lo, np.full(len(across), road + 15.0), flat=T.FLAT_M, blend=T.BLEND_M)
    flat = np.abs(across) <= T.FLAT_M
    assert np.allclose(burned[flat], road - T.BELOW_M, atol=0.05)
    beyond = np.abs(across) >= T.FLAT_M + T.BLEND_M
    assert np.allclose(burned[beyond], road + 15.0)
    between = ~flat & ~beyond
    assert ((burned[between] > road - T.BELOW_M) & (burned[between] < road + 15.0)).all()
    # rising away from the road, never falling
    right = across >= 0
    assert (np.diff(burned[right]) >= -1e-9).all()


def test_tunnels_and_bridges_are_not_burned_but_a_tunnel_s_cut_runs_into_it_to_its_portal():
    lat, lon, ele = north_line()
    line = T.smoothed_line(lat, lon, ele)
    burner = T.Burner(line, tunnels=[[0.9, 1.1]], bridges=[[1.5, 1.6]])

    def at(m):
        la = np.array([LAT0 + m / M_PER_DEG])
        return burner.burn(la, np.array([LON0]), np.array([1234.5]), flat=T.FLAT_M, blend=T.BLEND_M)[0]
    for m in (1000.0, 900.0 + T.PORTAL_M + 5, 1100.0 - T.PORTAL_M - 5, 1500.0, 1550.0, 1600.0):
        assert at(m) == 1234.5, m
    # the cut runs PORTAL_M into the tunnel at both ends, so its mouth lies in the open
    for m in (900.0 + T.PORTAL_M - 5, 1100.0 - T.PORTAL_M + 5, 1300.0):
        assert at(m) == pytest.approx(1000.0 + 0.05 * m - T.BELOW_M, abs=0.05), m


def haversine(lat, lon):
    p1, p2 = np.radians(lat[:-1]), np.radians(lat[1:])
    dl = np.radians(np.diff(lon))
    h = np.sin((p2 - p1) / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(dl / 2) ** 2
    return np.concatenate([[0.0], np.cumsum(2 * 6_371_008.8 * np.arcsin(np.sqrt(h)))])


def test_the_line_measures_its_distance_as_ridrs_does():
    # 60 km due east at 47 N, far from its UTM zone's central meridian: haversine, as ridrs' track
    lon = 12.0 + np.arange(0.0, 60000.0 + 1, 50.0) / (M_PER_DEG * math.cos(math.radians(47.0)))
    lat = np.full(len(lon), 47.0)
    line = T.smoothed_line(lat, lon, np.full(len(lon), 500.0))
    assert line["length"] == pytest.approx(haversine(lat, lon)[-1], abs=1e-6)


def test_tunnels_and_bridges_move_from_route_elevation_s_utm_km_to_the_line_s_km():
    lon = 12.0 + np.arange(0.0, 60000.0 + 1, 5.0) / (M_PER_DEG * math.cos(math.radians(47.0)))
    lat = np.full(len(lon), 47.0)
    line = T.smoothed_line(lat, lon, np.full(len(lon), 500.0))
    # route-elevation counts km along its UTM grid: the GPX's points every 5 m of it
    utm = T.utm_arc(lat, lon)
    k = 8000
    stretches = T.to_line_km([[utm[k] / 1000, utm[k + 100] / 1000]], lat, lon)
    hv = haversine(lat, lon)
    assert stretches[0][0] == pytest.approx(hv[k] / 1000, abs=0.0005)
    assert stretches[0][1] == pytest.approx(hv[k + 100] / 1000, abs=0.0005)
    assert abs(utm[k] - hv[k]) > 5          # the two measures differ by more than the road's width here


def test_route_terrain_writes_one_pmtiles_file_with_its_sources_and_the_road_burned_in(tmp_path):
    lat, lon, ele = north_line()
    gpx = tmp_path / "route.gpx"
    gpx.write_text(gpx_text(lat, lon, ele))
    report = tmp_path / "report.json"
    report.write_text(json.dumps({"tunnels": [[0.9, 1.1]], "bridges": []}))
    dest = tmp_path / "terrain.pmtiles"

    def heights(la, lo, zoom):
        # a valley rising 0.2 m per m to the east, trees of 15 m on it: GLO-30 everywhere, a DTM from z13 on
        east = (lo - LON0) * M_PER_DEG * math.cos(math.radians(LAT0))
        north = (la - LAT0) * M_PER_DEG
        h = 1000.0 + north * 0.05 + np.abs(east) * 0.2 + 15.0
        return h, (["glo30", "test_dtm"] if zoom >= 13 else ["glo30"])

    rep = T.route_terrain(gpx, dest, heights=heights, report_in=report, zooms=((10, 40000.0), (13, 5000.0), (15, 1000.0)),
                          attributions={"glo30": "Copernicus test", "test_dtm": "DTM test, CC BY 4.0"}, licences={"glo30": "Copernicus", "test_dtm": "CC-BY-4.0"})
    assert dest.is_file() and rep["tiles"] > 0
    with open(dest, "rb") as f:
        reader = Reader(MmapSource(f))
        header = reader.header()
        meta = reader.metadata()
        assert header["min_zoom"] == 10 and header["max_zoom"] == 15
        assert meta["format"] == "ridrs-route-terrain" and meta["version"] == 1
        assert meta["encoding"] == "terrain-rgb"
        assert meta["zooms"] == [{"zoom": 10, "corridor_m": 40000.0}, {"zoom": 13, "corridor_m": 5000.0}, {"zoom": 15, "corridor_m": 1000.0}]
        assert meta["burn"] == {"line_sigma_m": 6.0, "height_sigma_m": 25.0, "flat_m": T.FLAT_M, "blend_m": T.BLEND_M, "below_m": T.BELOW_M, "portal_m": T.PORTAL_M, "from_zoom": 13}
        assert np.allclose(meta["tunnels"], [[0.9, 1.1]], atol=0.002) and meta["bridges"] == []
        assert {s["name"] for s in meta["sources"]} == {"glo30", "test_dtm"}
        assert any("CC BY 4.0" in s["attribution"] for s in meta["sources"])
        # the z15 tile at 500 m of the road: the pixel nearest the road lies at the road's height, below the trees
        la, lo = LAT0 + 500.0 / M_PER_DEG, LON0
        x, y = T.tile_of(la, lo, 15)
        tile = reader.get(15, x, y)
        assert tile is not None
        h = decode(tile)
        px, py = T.pixel_of(la, lo, 15, x, y)
        assert h[py, px] == pytest.approx(1025.0 - T.BELOW_M, abs=0.3)
        # 300 m east: untouched terrain
        lo2 = LON0 + 300.0 / (M_PER_DEG * math.cos(math.radians(LAT0)))
        x2, y2 = T.tile_of(la, lo2, 15)
        px2, py2 = T.pixel_of(la, lo2, 15, x2, y2)
        assert decode(reader.get(15, x2, y2))[py2, px2] == pytest.approx(1025.0 + 60.0 + 15.0, abs=1.0)
        # in the tunnel the mountain stays
        la3 = LAT0 + 1000.0 / M_PER_DEG
        x3, y3 = T.tile_of(la3, LON0, 15)
        px3, py3 = T.pixel_of(la3, LON0, 15, x3, y3)
        assert decode(reader.get(15, x3, y3))[py3, px3] > 1050.0 + 10.0
        assert zxy_to_tileid(15, x, y) >= 0
