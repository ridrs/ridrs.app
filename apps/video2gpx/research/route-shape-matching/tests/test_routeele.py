# SPDX-License-Identifier: AGPL-3.0-or-later
"""route-elevation: GPX reading, snapping a coarse route line onto the road graph, figures (rsm/pipeline/routeele.py)."""
from __future__ import annotations

import json

import numpy as np

from rsm.network.graph import NetGraph
from rsm.pipeline import cli, routeele as RE

X0, Y0 = 500000.0, 5200000.0


def _graph(nodes, ways, tunnel_ways=()):
    nxy = np.array(nodes, float)
    eu, ev, elen, eway, eoff, egeom, ehw, etu = [], [], [], [], [0], [], [], []
    for wid, (chain, hw) in enumerate(ways, start=500):
        for u, v in zip(chain[:-1], chain[1:]):
            pts = np.vstack([nxy[u], nxy[v]])
            for a, b, g_ in ((u, v, pts), (v, u, pts[::-1])):
                eu.append(a); ev.append(b); elen.append(float(np.hypot(*(nxy[v] - nxy[u])))); eway.append(wid)
                egeom.append(g_); eoff.append(eoff[-1] + len(g_)); ehw.append(hw); etu.append(wid - 500 in tunnel_ways)
    n = len(eu)
    return NetGraph(
        crs="EPSG:32632", node_xy=nxy, node_osm=np.arange(1, len(nxy) + 1, dtype=np.int64),
        edge_u=np.array(eu, np.int32), edge_v=np.array(ev, np.int32), edge_len=np.array(elen, float), edge_way=np.array(eway, np.int64),
        edge_off=np.array(eoff, np.int64), edge_geom=np.vstack(egeom), edge_name=np.full(n, ""), edge_ref=np.full(n, ""),
        edge_highway=np.array(ehw), edge_tunnel=np.array(etu, bool), edge_bridge=np.zeros(n, bool), edge_oneway=np.zeros(n, bool),
    )


def _hairpin():
    """east leg y=0 (x 0..400), a hairpin bulging to x=415 (radius 15 m), west leg y=30 back to x=0; a 30 m footway shortcut at x=300;
    the west leg from x=200 to x=100 is a tunnel. Returns (graph, road polyline)."""
    east = [(X0 + x, Y0) for x in range(0, 401, 50)]
    ang = np.linspace(-np.pi / 2, np.pi / 2, 9)
    pin = [(X0 + 400 + 15 * np.cos(a), Y0 + 15 + 15 * np.sin(a)) for a in ang][1:-1]
    west = [(X0 + x, Y0 + 30) for x in range(400, -1, -50)]
    nodes = east + pin + west
    ne, npn = len(east), len(pin)
    road = list(range(ne + npn + len(west)))
    i300e = east.index((X0 + 300, Y0))
    i300w = ne + npn + west.index((X0 + 300, Y0 + 30))
    i200w = ne + npn + west.index((X0 + 200, Y0 + 30))
    i100w = ne + npn + west.index((X0 + 100, Y0 + 30))
    ways = [(road[: i200w + 1], "secondary"), (road[i200w: i100w + 1], "secondary"), (road[i100w:], "secondary"), ([i300e, i300w], "footway")]
    g = _graph(nodes, ways, tunnel_ways=(1,))
    return g, np.array(nodes, float)


def _coarse(poly, step=30.0):
    xy, _ = RE.resample(poly, step)
    return xy


def test_read_gpx_track_points_heights_and_repeats(tmp_path):
    f = tmp_path / "r.gpx"
    f.write_text('<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1"><metadata><name>Test &amp; Co</name></metadata>'
                 '<rte><rtept lat="1" lon="1"/><rtept lat="2" lon="2"/></rte>'
                 '<trk><trkseg><trkpt lat="47.0" lon="11.0"><ele>1000.5</ele></trkpt><trkpt lat="47.0" lon="11.0"><ele>1000.5</ele></trkpt>'
                 "<trkpt lat='47.001' lon='11.001'/><trkpt lat=\"47.002\" lon=\"11.002\"><ele>1010</ele></trkpt></trkseg></trk></gpx>")
    R = RE.read_gpx(f)
    assert len(R["lat"]) == 3                     # track points win, the repeat is dropped
    assert R["lat"][0] == 47.0 and R["ele"][0] == 1000.5 and np.isnan(R["ele"][1])
    assert R["name"] == "Test &amp; Co"


def test_match_follows_the_hairpin_not_the_shortcut_and_keeps_the_tunnel():
    g, road = _hairpin()
    coarse = _coarse(road)                        # 30 m chords: cut the hairpin corner like a downsampled route
    path, info = RE.match_line(g, coarse)
    L_road = float(RE.arc(road)[-1])
    assert abs(path.length - L_road) < 2.0, (path.length, L_road)
    from scipy.spatial import cKDTree
    d, _ = cKDTree(RE.resample(road, 1.0)[0]).query(path.xy)
    assert d.max() < 1.0                          # every matched point is on the road (the footway shortcut is not used)
    assert info["guides_unreachable"] == 0 and info["guides_no_road"] == 0
    # the tunnel stretch (west leg x 200..100) is flagged, and nothing else
    tun = np.asarray(path.tunnel, bool)
    on = path.xy[tun]
    assert len(on) > 90
    assert np.all((on[:, 0] >= X0 + 99) & (on[:, 0] <= X0 + 201) & (np.abs(on[:, 1] - (Y0 + 30)) < 1))


def test_figures_ascent_and_max_grade():
    grid = np.arange(0.0, 2000.0 + 1e-6, 5.0)
    z = np.where(grid < 1000, 500 + 0.08 * grid, 580.0)          # 8 % for 1 km, then flat
    z[300:311] += np.linspace(0, 5, 11)                           # a short steeper ramp at 1.5 km
    z[311:] += 5
    f = RE.figures(grid, z)
    assert 82.0 <= f["ascent_m"] <= 85.0   # 3 m hysteresis: the last step below 3 m is not counted
    assert f["descent_m"] == 0.0
    assert 9.0 < f["max_grade_pct"] < 11.0 and 1.45 <= f["max_grade_at_km"] <= 1.55


def test_cli_needs_a_gpx_and_a_dem_dir(tmp_path, capsys, monkeypatch):
    monkeypatch.delenv("RSM_DEM_DIR", raising=False)
    rc = cli.main(["route-elevation", "--gpx", str(tmp_path / "missing.gpx"), "--dest", str(tmp_path / "o.gpx"), "--dem-dir", str(tmp_path)])
    assert rc != 0
    msgs = [json.loads(x) for x in capsys.readouterr().out.splitlines() if x.startswith("{")]
    assert any(m.get("level") == "error" for m in msgs)
