# SPDX-License-Identifier: AGPL-3.0-or-later
import json

import numpy as np
import pytest

from rsm.pipeline import lidar, world_landscape as world


def test_local_lidar_only(tmp_path):
    lat, lon = np.array([40., 40.001]), np.array([14., 14.])
    with pytest.raises(ValueError, match="LiDAR"):
        world.build(lat, lon, tmp_path)
    folder = tmp_path / lidar.NAME
    folder.mkdir()
    bounds = [[13.998, 39.998, 14.002, 40.002, .00002, .00002]]
    h = np.full((200, 200), 42., np.float32)
    h[:, 130:] = np.nan
    np.savez(folder / "tiles.npz", bounds=bounds, tile0=h)
    result = world.build(lat, lon, tmp_path)
    json.dumps(result, allow_nan=False)
    assert result["sources"] == [lidar.SOURCE["attribution"]]
    assert result["route"][0] == [0, 0, 0]
    assert result["route"][-1][2] == pytest.approx(-111.2, abs=.05)
    assert {v for t in result["tiles"] for v in t["heights"]} == {42., None}


def test_long_route_bounds_grid():
    x = np.arange(0., 180_000., 5.)
    step, origins = world.grid(x, -x)
    assert step > 2
    assert len(origins) * (world.CELLS + 1)**2 <= world.BUDGET


def test_road_samples_profile_by_station_and_reads_laser_edges(tmp_path, monkeypatch):
    from rsm.pipeline import export
    (tmp_path / "refine").mkdir()
    sg = np.arange(101.)
    xy = np.column_stack((sg, np.zeros_like(sg)))
    np.savez(tmp_path / "refine/result.npz", sg=sg, xy=xy, oneway=sg < 0, bridge=sg == 40)
    (tmp_path / "project.json").write_text(json.dumps({"effective": {"offset_m": 1.5, "traffic_side": "right"}}))
    profile = dict(z=list(range(100, 121)), ds=5., s0=0., tunnel=[6], attribution="abc")
    monkeypatch.setattr(export, "current_profile", lambda *_: profile)
    a = np.arange(21.)
    lat, lon = 40 + a * 0, 14 + a * .00006
    monkeypatch.setattr(export, "path_lonlat", lambda *_: (lat, lon))
    monkeypatch.setattr(world.lidar, "cache", lambda *_: None)
    monkeypatch.setattr(world, "build", lambda *_: {"sources": []})
    monkeypatch.setattr(world, "lift_tiles", lambda data: {})
    def scan(directory, lat, lon, normal):
        # A sustained wide shelf can influence the model. A single bank cannot.
        samples = np.zeros((len(lat), 11))
        samples[:, [0, -1]] = 5
        samples[10, :] = np.nan
        return samples
    monkeypatch.setattr(world, "cross_sections", scan)
    data = world.project(tmp_path, tmp_path, with_horizon=False)
    assert data["road"][6][-1] == -1
    assert data["road"][8][-1] == 1
    assert data["road"][10][0] == 110
    assert data["road"][10][1] == pytest.approx(1.5)
    assert 3.25 < data["road"][10][2] <= 3.75
    assert data["road"][10][3] == pytest.approx(0)
    assert data["sources"] == ["abc"]
    json.dumps(data, allow_nan=False)


def test_official_width_uses_only_the_containing_road_and_falls_back(tmp_path, monkeypatch):
    import shapely as sh
    from rsm.pipeline import road_axis
    from pyproj import Transformer

    # Route heads east. The adjacent road within the same cross section is a different hairpin leg.
    x, y = 460000., 4500000.
    sg = np.arange(301.)
    xy = np.column_stack((x + sg, np.full_like(sg, y)))
    (tmp_path / "refine").mkdir()
    np.savez(tmp_path / "refine/result.npz", sg=sg, xy=xy, crs="EPSG:25833",
             width=np.full_like(sg, 6.), oneway=sg < 0, bridge=sg == 70)
    (tmp_path / "project.json").write_text(json.dumps({"effective": {"offset_m": 1.5, "traffic_side": "right"}}))
    lon, lat = Transformer.from_crs(25833, 4326, always_xy=True).transform(*xy[::5].T)
    profile = dict(z=[83.] * len(lat), ds=5., s0=0., tunnel=[6], attribution="abc")
    monkeypatch.setattr(world.export, "current_profile", lambda *_: profile)
    monkeypatch.setattr(world.export, "path_lonlat", lambda *_: (lat, lon))
    monkeypatch.setattr(world, "build", lambda *_: {"sources": []})
    monkeypatch.setattr(world, "lift_tiles", lambda data: {})
    monkeypatch.setattr(world, "cross_sections", lambda *args: np.full((len(lat), 11), np.nan))
    monkeypatch.delenv("RSM_DEM_SOURCES", raising=False)
    initial = world.project(tmp_path, tmp_path, with_horizon=False)
    assert all(row[2] == 3. for row in initial["road"])
    folder = tmp_path / road_axis.NAME
    folder.mkdir()
    path = folder / "carriageways.npz"
    path.write_bytes(b"partial")
    assert world.project(tmp_path, tmp_path, with_horizon=False) == initial

    # Wide plaza, narrow strip, offset alignment and an isolated plausible measurement.
    polys = [sh.box(x-5, y-4, x+100, y+4), sh.box(x-5, y+6, x+100, y+11),
             sh.box(x+105, y-8, x+150, y+8), sh.box(x+155, y-1.5, x+200, y+1.5),
             sh.box(x+205, y-.5, x+250, y+7), sh.box(x+268, y-5, x+272, y+5)]
    payload = "\n".join(sh.to_wkb(polys, hex=True)).encode("ascii")
    np.savez(path, polygons=np.frombuffer(payload, np.uint8))
    result = world.project(tmp_path, tmp_path, with_horizon=False)
    assert result["road"][10] == [83., 1.5, 4., 0., 0, 1.]
    for station in (6, 14, 25, 35, 45, 54, 60):
        assert result["road"][station][:5] == initial["road"][station]
        assert result["road"][station][5] == 0
    assert "Campania" in " ".join(result["sources"])
    json.dumps(result, allow_nan=False)
    monkeypatch.setenv("RSM_DEM_SOURCES", "cop_flm")
    assert world.project(tmp_path, tmp_path, with_horizon=False) == initial


def test_world_fills_only_missing_heights_and_keeps_laser_scans(tmp_path):
    from tests.test_demsrc import write_tiff
    from rsm.pipeline import dem, demsrc

    lat, lon = np.array([40.5, 40.501]), np.array([14.5, 14.5])
    folder = tmp_path / lidar.NAME
    folder.mkdir()
    bounds = [[14.498, 40.498, 14.502, 40.502, .00002, .00002]]
    h = np.full((200, 200), 42., np.float32)
    h[:, 100:] = np.nan
    np.savez(folder / "tiles.npz", bounds=bounds, tile0=h)

    tin = demsrc.SOURCES["it_tinitaly"]
    x, y = demsrc.transformer(tin.epsg).transform(lon[0], lat[0])
    path = tin.path(tmp_path, tin.key_of([x], [y])[0])
    path.parent.mkdir()
    dtm = np.full((100, 100), 23., np.float32)
    dtm[:, 60:] = 0  # TINITALY nodata, even in older caches
    np.savez(path, z=dtm, x00=x-500, y00=y+500, res=10.)
    write_tiff(tmp_path / f"{dem.tile_name(40, 14)}.tif", np.zeros((16, 16), np.float32),
               14.49, 40.51, .002, epsg=4326)

    data = world.build(lat, lon, tmp_path)
    assert set(data["sources"]) == {lidar.SOURCE["attribution"], tin.attribution, dem.ATTRIB_DEM}
    assert {v for t in data["tiles"] for v in t["heights"]} == {42., 23., 0.}
    for t in data["tiles"]:
        assert t.get("fallback", "0"*len(t["heights"])) == "".join("0" if v == 42 else "1" for v in t["heights"])
    values = next(t["heights"] for t in data["tiles"] if (t["x"], t["z"]) == (0, 0))
    assert values[0] == 23
    scans = world.cross_sections(tmp_path, lat, lon, np.array([[1., 0.], [1., 0.]]))
    assert np.isnan(scans[:, 5:]).all()
    json.dumps(data, allow_nan=False)


def test_copernicus_only_does_not_invent_zero_for_uncached_neighbour(tmp_path):
    from tests.test_demsrc import write_tiff
    from rsm.pipeline import dem

    lat, lon = np.array([40.5, 40.501]), np.array([14., 14.])
    write_tiff(tmp_path / f"{dem.tile_name(40, 14)}.tif", np.full((16, 16), 17., np.float32),
               14., 40.51, .002, epsg=4326)
    result = world.build(lat, lon, tmp_path)
    assert result["sources"] == [dem.ATTRIB_DEM]
    assert {v for t in result["tiles"] for v in t["heights"]} == {17., None}
    json.dumps(result, allow_nan=False)


def test_width_does_not_span_the_other_leg_or_accept_overlapping_surfaces():
    import shapely as sh
    # One U-shaped pavement. At x=0 a second polygon makes the road ambiguous.
    pavement = sh.union_all([sh.box(-10, -4, 30, 4), sh.box(-10, 7, 30, 13), sh.box(20, 0, 30, 10)])
    polygons = np.array([pavement, sh.box(-2, -3, 2, 3)])
    axis = np.array([[0., 0.], [5., 0.], [10., 0.], [15., 0.]])
    widths = world.official_widths(polygons, axis, np.zeros(4), np.zeros(4))
    np.testing.assert_allclose(widths, [np.nan, 8, 8, 8])


def test_width_tapers_into_the_exact_fallback_without_blending_across_a_gap():
    measured = np.r_[np.full(5, 10.), np.nan, np.full(5, 8.)]
    half, weight = world.correct_widths(np.full(11, 3.), measured)
    np.testing.assert_allclose(weight, [1, 1, .75, .5, .25, 0, .25, .5, .75, 1, 1])
    np.testing.assert_allclose(half, [5, 5, 4.5, 4, 3.5, 3, 3.25, 3.5, 3.75, 4, 4])


def test_laser_tile_off_the_route_takes_priority_over_coarser_terrain(tmp_path):
    from tests.test_demsrc import write_tiff
    from rsm.pipeline import dem

    lat, lon = np.array([40.5, 40.501]), np.array([14.5, 14.5])
    folder = tmp_path / lidar.NAME
    folder.mkdir()
    # Entire tile lies more than .001 degrees east of the line, inside the preview.
    bounds = [[14.502, 40.499, 14.504, 40.501, .00002, .00002]]
    np.savez(folder / "tiles.npz", bounds=bounds, tile0=np.full((100, 100), 42., np.float32))
    write_tiff(tmp_path / f"{dem.tile_name(40, 14)}.tif", np.full((16, 16), 17., np.float32),
               14.49, 40.51, .002, epsg=4326)
    result = world.build(lat, lon, tmp_path)
    assert {v for t in result["tiles"] for v in t["heights"]} == {42., 17.}


def tiles(height):
    """Two neighbouring 2 m tiles of 32 cells, heights from a function of (x, z)."""
    out = []
    for ox in (0, 64):
        x, z = np.meshgrid(ox+np.arange(33)*2., np.arange(33)*2.)
        out.append(dict(x=ox, z=0, heights=height(x, z).ravel().tolist()))
    return dict(cells=32, step=2, tiles=out)


def test_terrain_interpolates_across_tiles_with_x_east_and_z_south():
    terrain = world.Terrain(tiles(lambda x, z: .1*x+.02*z))
    x, z = np.array([1., 63., 65., 100.3]), np.array([3., 10., 40.5, 61.])
    assert np.allclose(terrain(x, z), .1*x+.02*z)
    assert np.isnan(terrain(np.array([200.]), np.array([5.]))[0])


def test_the_carriageway_follows_the_profile_between_its_edges_and_the_terrain_beyond():
    data = tiles(lambda x, z: np.full_like(x, 5.))
    # A straight road along +x at z = 30, 10 m above the terrain, 3 m to either side, driving line 1 m off the axis.
    data["route"] = [[float(i), float(i), 30.] for i in range(0, 60, 5)]
    data["road"] = [[15., 1., 3., 0., 0] for _ in data["route"]]
    land = world.surface(data)
    nz = land.sections[0, 3]
    on = land(np.array([20., 20.]), np.array([30., 30.+nz*1.5]))
    off = land(np.array([20.]), np.array([30.+nz*3.5]))
    assert np.allclose(on, 15., atol=.1) and np.allclose(off, 5.)


def test_the_tiles_are_lifted_onto_the_road_near_it_and_keep_their_shape():
    data = tiles(lambda x, z: 10+.1*x)      # well above sea level: the shore rule stays out
    # The road profile lies 1 m above the terrain along the whole route, a bridge in the middle 3 m.
    data["route"] = [[float(i), float(i), 30.] for i in range(0, 60, 5)]
    data["road"] = [[10+.1*i+(3. if i == 30 else 1.), 0., 3., 0., 1 if i == 30 else 0] for i in range(0, 60, 5)]
    before = world.Terrain(data)
    summary = world.lift_tiles(data)
    after = world.Terrain(data)
    assert summary["gapMedian"] == pytest.approx(1., abs=.01)           # the bridge is left out
    near = np.array([20., 20., 60.]), np.array([45., 15., 2.])          # up to 28 m off the road
    assert np.allclose(after(*near)-before(*near), 1., atol=.02)
    assert np.allclose(np.gradient(after.grid, axis=1)[10:20, 5:50], .2, atol=.01)   # 0.1 per metre, 2 m cells, centimetre heights


def test_ground_near_sea_level_is_lifted_less_and_beyond_the_fade_not_at_all():
    data = tiles(lambda x, z: np.where(x < 40, 1.5, 20.))
    data["route"] = [[float(i), float(i), 0.] for i in range(0, 120, 5)]
    data["road"] = [[float(np.where(i < 40, 2.5, 21.)), 0., 3., 0., 0] for i in range(0, 120, 5)]
    raised = world.Raised(data, world.Terrain(data))
    y = np.array([1.5, 20.])
    lift = raised.lift(np.array([10., 100.]), np.array([20., 20.]), y)
    assert lift[0] == pytest.approx(.5, abs=.05)                     # 1.5 m above the sea: half
    assert lift[1] == pytest.approx(1., abs=.05)
    assert raised.lift(np.array([100.]), np.array([world.LIFT_FADE+10.]), np.array([20.]))[0] == 0


def test_horizon_rasters_cover_far_beyond_the_corridor_and_are_read_back(tmp_path):
    from tests.test_demsrc import write_tiff
    from rsm.pipeline import dem

    # Copernicus only: a slope rising to the east, 0.002 degree cells.
    z = np.tile(np.linspace(0., 900., 501, dtype=np.float32), (501, 1))
    write_tiff(tmp_path / f"{dem.tile_name(40, 14)}.tif", z, 14., 41., .002, epsg=4326)
    data = dict(route=[[0., 0., 0.], [100., 100., 0.]])
    info = world.horizon(data, 40.5, 14.5, tmp_path, tmp_path / "world/horizon.npz", near_m=200., far_m=3000.)
    assert info["sources"] == [dem.ATTRIB_DEM]
    assert info["far"]["step"] == world.FAR_STEP and info["near"]["step"] == world.NEAR_STEP
    hz = world.Horizon(tmp_path / "world" / info["file"])
    east, west = hz(np.array([2500.]), np.array([0.])), hz(np.array([-2500.]), np.array([0.]))
    assert east[0] > west[0] + 30
    assert np.isnan(hz(np.array([50000.]), np.array([0.]))[0])


def test_shore_heights_move_with_the_lifted_vertices():
    data = tiles(lambda x, z: np.full_like(x, 10.))
    data["route"] = [[float(i), float(i), 30.] for i in range(0, 60, 5)]
    data["road"] = [[11., 0., 3., 0., 0] for _ in range(0, 60, 5)]
    i = 15*33+10                                  # vertex (20, 30), on the route
    data["tiles"][0]["bank"] = [i, 10.4, i+1, 1.5]
    world.lift_tiles(data)
    bank = data["tiles"][0]["bank"]
    assert bank[0::2] == [i, i+1]
    assert bank[1] == pytest.approx(11.4, abs=.02)    # well above the sea: the full metre
    assert bank[3] == pytest.approx(2., abs=.02)      # half the lift at 1.5 m


def test_the_video_clock_maps_matched_time_to_route_distance(monkeypatch, tmp_path):
    (tmp_path / "refine").mkdir()
    np.savez(tmp_path / "refine/result.npz", x=0)
    (tmp_path / "project.json").write_text('{"steps": {"route_search": {"summary": {"f_eff": 400}}}}')
    t = np.arange(0., 400., 1.)
    grid = {"t": t, "s": t*2, "extrap": t > 350}
    monkeypatch.setattr(world.export, "out_grid", lambda result: grid)
    monkeypatch.setattr(world.export, "cut_plan", lambda out: {"times": [100.5], "intro_end": 10})
    lat = 46+np.arange(200)*world.dem.SAMPLE_M/world.M_PER_DEG
    lon = np.full(200, 11.)
    route = [[i*5., 0., -i*5.] for i in range(200)]
    data = {"route": route, "road": [[100.+i*.5, 0, 3, 0, 0] for i in range(200)]}
    v = world.video_track(tmp_path, data, lat, lon, True)
    s = np.array(v["samples"])
    assert s[0, 0] == 10 and s[-1, 0] < world.PREVIEW_SECONDS and s[:, 1].max() <= 995
    assert len(set(s[:, 2])) == 2                                   # the cut starts a new shot
    i = int(np.flatnonzero(s[:, 0] == 50)[0])
    assert s[i, 1] == pytest.approx(100., abs=.5) and s[i, 3] == pytest.approx(110., abs=.3)
    assert v["lens"][0] == 400 and v["poses"] == []


def test_the_horizon_rings_are_block_means_in_decimetres(tmp_path):
    near = np.arange(100., dtype=np.float32).reshape(10, 10)
    near[0, 0] = np.nan
    far = np.full((30, 30), 5., np.float32)
    np.savez(tmp_path / "h.npz", near_x0=0., near_z0=0., near_step=2., near_heights=near,
             far_x0=-100., far_z0=-100., far_step=20., far_heights=far)
    n, f = world.horizon_mesh(tmp_path / "h.npz")
    assert (n["step"], n["cols"], n["rows"]) == (20., 1, 1) and n["x0"] == 9.
    assert n["heights"] == [int(round(np.nanmean(near)*10))]
    assert (f["step"], f["cols"], f["rows"], f["heights"][0]) == (100., 6, 6, 50)


def test_coarse_heights_join_the_laser_without_a_step():
    laser = np.full((60, 60), np.nan, np.float32)
    laser[:, :30] = 100.
    coarse = np.full((60, 60), 104., np.float32)            # a surface model 4 m above the ground
    out = world.harmonize(laser, coarse, 20.)
    assert (out[:, :30] == 100.).all()                     # laser kept as it is
    assert abs(out[30, 30]-100.) < .2                       # no step at the edge
    assert out[30, 59] > out[30, 31]                        # the offset fades out away from the laser
    assert np.isnan(world.harmonize(laser, np.full_like(coarse, np.nan), 20.)[0, 59])


def test_corridor_cells_without_laser_take_the_harmonized_heights():
    data = tiles(lambda x, z: np.full_like(x, 5.))
    data["tiles"][0]["fallback"] = "1" + "0"*(33*33-1)
    info = world.align_fallback(data, lambda x, z: np.full(np.shape(x), 3.))
    assert data["tiles"][0]["heights"][0] == 3. and data["tiles"][0]["heights"][1] == 5.
    assert info == {"cells": 1, "medianM": 2.0, "maxM": 2.0}
