# SPDX-License-Identifier: AGPL-3.0-or-later
import json

import numpy as np
from pyproj import Transformer

from rsm.network.graph import NetGraph
from rsm.pipeline import world_landscape as world
from rsm.pipeline.routeterrain import M_PER_DEG


def test_streets_use_laser_terraces_and_stop_at_gaps(tmp_path):
    # The graph contains the ride, a road in both directions, a bridge and a tunnel.
    xz = np.array([
        [0, 0], [90, 0], [0, 30], [90, 30], [0, 60], [90, 60], [0, 90], [90, 90]])
    lon = 14 + xz[:, 0] / (M_PER_DEG * np.cos(np.radians(40)))
    lat = 40 - xz[:, 1] / M_PER_DEG
    xy = np.column_stack(Transformer.from_crs(4326, 32633, always_xy=True).transform(lon, lat))
    edges = np.array([[0, 1], [2, 3], [3, 2], [4, 5], [6, 7]])
    nodes = np.arange(8)
    blank = np.full(5, '')
    g = NetGraph('EPSG:32633', xy, nodes, *edges.T, np.full(5, 90), np.array([1, 2, 2, 3, 4]),
                 np.arange(0, 11, 2), xy[edges.ravel()], blank, blank, np.full(5, 'residential'),
                 np.arange(5) == 4, np.arange(5) == 3, np.zeros(5, bool))
    (tmp_path / 'map').mkdir()
    g.save(tmp_path / 'map/graph_real.npz')
    data = dict(route=[[x, x, 0] for x in range(0, 91, 5)], road=[[70, 0, 3, 0, 0]] * 19)
    def laser(directory, lat, lon, normal):
        x = (lon - 14) * M_PER_DEG * np.cos(np.radians(40))
        across = np.arange(-5., 6.)
        h = 100 + x[:, None] * .06 + np.maximum(0, abs(across - 2) - 1) * 2
        h[(x > 35) & (x < 55)] = np.nan
        return h
    streets = world.world_streets.profiles(data, tmp_path, tmp_path, 40, 14, laser)
    assert len(streets) == 2
    for street in streets:
        x, y, z, width = np.asarray(street).T
        assert np.allclose(z, 32, atol=.1)
        assert np.allclose(y, 100 + x * .06, atol=.15)
        assert np.all(width > 1)
        assert x.max() <= 35 or x.min() >= 55
    json.dumps(streets, allow_nan=False)
    assert not world.world_streets.profiles(data, tmp_path, tmp_path, 40, 14,
                                             lambda d, a, b, n: np.full((len(a), 11), np.nan))


def test_follow_the_same_terrace_past_a_flatter_neighbour():
    from rsm.pipeline.world_streets import terrace_path
    # Another road, four metres down, provides the flatter strip for three stations.
    scans = np.tile([11., 11., 11., 11.1, 13., 14.8, 15., 15., 15., 15., 17.], (24, 1))
    scans[9:12, 6:10] += np.array([-.13, 0, .13, .26])
    scans[16] = np.nan
    offsets, level = terrace_path(scans, np.arange(len(scans)) * 4.)
    assert np.isnan(level[16])
    assert np.nanmin(level) > 14.7
    assert np.nanmax(abs(np.diff(offsets))) <= 1


def test_reject_continuous_steep_bank_and_genuine_step():
    from rsm.pipeline.world_streets import terrace_path
    scans = np.full((20, 11), 12.)
    scans[6:10] += np.arange(-5., 6.) * 1.4
    scans[12:] = 20.
    _, y = terrace_path(scans, np.arange(len(scans)) * 4.)
    assert np.isnan(y[6:10]).all()
    assert y[11] == 12 and y[12] == 20


def test_tagged_narrow_road_keeps_width_and_open_fields_do_not_widen_it():
    from rsm.pipeline.world_streets import mapped_width, fit_shelf
    assert mapped_width(2., 'residential', 0) == 2.
    assert mapped_width(np.nan, 'tertiary', 2) > mapped_width(np.nan, 'residential', 1)
    flat = np.ones((17, 11))
    shift, half = fit_shelf(flat, np.zeros(17), 2., True)
    assert np.allclose(half, 1.)
    assert np.allclose(shift, 0)
    _, half = fit_shelf(flat, np.zeros(17), 4.5, False)
    assert np.allclose(half, 2.25)


def test_persistent_shelf_limits_paving_but_an_isolated_obstacle_does_not():
    from rsm.pipeline.world_streets import fit_shelf
    # A three metre bench between two banks. A wider road with a single boulder.
    h = np.tile([5., 5., 5., 5., 5., 10., 10., 10., 14., 14., 14.], (25, 1))
    shift, half = fit_shelf(h, np.ones(25), 5.5, False)
    assert np.allclose(shift, 1.)
    assert np.all((half >= 1.4) & (half < 2.))
    h[:] = 10
    h[12, 4] = 15
    shift, half = fit_shelf(h, np.ones(25), 5.5, False)
    assert np.allclose(half, 2.75)
    assert np.allclose(shift, 1.)


def test_short_rough_terrace_needs_laser_support_along_the_predicted_grade():
    from rsm.pipeline.world_streets import terrace_path
    s = np.arange(32) * 4.
    z = 90 - .08 * s
    h = np.repeat(z[:, None], 11, axis=1)
    # A sole noisy cross slope, the same behind a 3 m step, a real void and a long slope.
    for a, b in ((4, 7), (10, 12), (21, 28)):
        h[a:b] += np.arange(-5., 6.) * .45
    h[10:12] += 3
    h[17] = np.nan
    shift, height = terrace_path(h, s)
    assert np.allclose(height[4:7], z[4:7])
    assert np.allclose(shift[4:7], 0.)
    assert np.isnan(height[[10, 11, 17, 24]]).all()


def test_join_only_matching_pieces_at_a_shared_osm_node():
    from rsm.pipeline.world_streets import chains
    from types import SimpleNamespace
    import shapely as sh
    # One branch is stored backwards, a 1 m connector has its own way,
    # and two nodes at the same coordinates are unrelated.
    nodes = np.array([[0, 0], [10, 0], [11, 0], [25, 0], [40, 0], [40, 0], [60, 0], [40, 10]])
    edges = np.array([[1, 0], [1, 2], [2, 1], [3, 2], [3, 4], [5, 6], [4, 7]])
    graph = SimpleNamespace(edge_u=edges[:, 0], edge_v=edges[:, 1],
                            edge_way=[10, 11, 11, 12, 13, 14, 15],
                            edge_highway=['secondary'] * 7, edge_width=None, edge_lanes=None)
    lines = sh.linestrings(nodes[edges])
    def lengths():
        return sorted(line.length for line, _, _ in chains(graph, lines, range(len(edges))))
    assert lengths() == [10, 20, 40]
    graph.edge_width = np.array([4., np.nan, np.nan, np.nan, np.nan, np.nan, np.nan])
    assert lengths() == [10, 10, 20, 30]
    # The other endpoints form a fork once they actually share a node.
    graph.edge_u[5] = 4
    assert lengths() == [10, 10, 20, 30]
    graph.edge_u[6] = 5
    assert lengths() == [10, 10, 50]


def test_one_bank_limits_a_wide_estimate_without_pulling_the_axis_off_the_shelf():
    from rsm.pipeline.world_streets import fit_shelf
    # The laser sees only one bank. On the other side the terrain stays open.
    h = np.full((20, 11), 10.)
    h[:, 7:] = 13.
    dx, half = fit_shelf(h, np.zeros(len(h)), 7., False)
    assert np.all(abs(dx) <= 1.01)
    assert np.all(dx + half <= 1.75)
    _, tagged = fit_shelf(h, np.zeros(len(h)), 7., True)
    assert np.allclose(tagged, 3.5)
    h[:, 7:] = np.nan
    dx, half = fit_shelf(h, np.zeros(len(h)), 7., False)
    assert np.allclose(dx, 0)
    assert np.allclose(half, 3.5)


def test_tile_lift_cannot_turn_a_continuous_street_into_a_staircase():
    from rsm.pipeline.world_streets import street_lift
    # On a switchback the nearest ride station can change by kilometres.
    # A datum jump at this boundary must not overwrite the actual grade.
    x = np.arange(60) * 4.
    y = 55. + .05 * x
    z = np.zeros_like(y)
    add = np.where(x < 120, 1., 5.)
    lift = street_lift(x, y, z, add)
    assert np.allclose(lift[:10], 1.)
    assert np.allclose(lift[-10:], 5.)
    assert np.max(abs(np.diff(y + lift))) <= .14 * 4
    assert np.allclose(lift[::-1], street_lift(x[::-1], y[::-1], z, add[::-1]))
    smooth = 1.2 + .01 * x
    assert np.allclose(street_lift(x, y, z, smooth), smooth)
    assert np.allclose(street_lift(x, y, z, -add), -lift)


def test_banks_are_sampled_outside_both_shoulders_and_follow_the_local_datum():
    from rsm.pipeline.world_streets import bank_offsets
    streets = [[[x, 30 + .10 * x, 20, 2.] for x in range(0, 100, 4)]]
    def laser(x, z):
        heights = 30 + .10 * x + (z - 20)
        heights[(x > 40) & (z < 20)] = np.nan
        return heights
    banks = bank_offsets(streets, laser)
    assert np.allclose(banks[0][0], [-4.35, 4.35])
    assert banks[0][-1] == [None, 4.35]
    json.dumps(banks, allow_nan=False)


def test_grade_fit_uses_measured_spacing_and_preserves_a_ramp_to_its_endpoints():
    from rsm.pipeline.world_streets import smooth_height
    # Inner and outer arcs of the re-centred OSM way have different station spacing.
    travel = np.array([4., 4., 3., 1., 1.4, 3.5, 4., 4., 4.])
    s = np.r_[0., travel.cumsum()]
    z = 90 + .12 * s
    assert np.allclose(smooth_height(z, travel), z)
    noisy = z.copy()
    noisy[4] += .3
    fit = smooth_height(noisy, travel)
    assert np.max(abs(fit - z)) < .12
    assert np.max(abs(np.diff(np.diff(fit) / travel))) < .04
    assert np.allclose(smooth_height(noisy[::-1], travel[::-1]), fit[::-1])


def test_sideways_adjustment_must_not_fold_the_inner_lane_at_a_hairpin():
    from rsm.pipeline.world_streets import fit_axis
    xy = np.array([[0., 0.], [4., 0.], [7., 1.], [7., 5.], [4., 6.], [0., 6.]])
    tangent = np.gradient(xy, axis=0)
    normal = tangent[:, ::-1] * [-1, 1] / np.linalg.norm(tangent, axis=1, keepdims=True)
    fitted = fit_axis(xy, normal, np.full(len(xy), 3.))
    travel = np.diff(xy, axis=0)
    along = np.sum(travel * np.diff(fitted, axis=0), axis=1)
    assert np.all(along >= .55 * np.sum(travel**2, axis=1))
    assert np.allclose(fit_axis(xy[::-1], -normal[::-1], np.full(len(xy), -3.)), fitted[::-1])
    straight = np.column_stack((np.arange(6) * 4., np.zeros(6)))
    shifted = fit_axis(straight, np.tile([0., 1.], (6, 1)), np.full(6, 3.))
    assert np.allclose(shifted, straight + [0., 3.])


def test_missing_or_unreadable_graph_leaves_the_landscape_available(tmp_path):
    from rsm.pipeline.world_streets import profiles
    data = dict(route=[[0, 0, 0], [5, 5, 0]], road=[[10, 0, 3], [10, 0, 3]])
    def load():
        return profiles(data, tmp_path, tmp_path, 40, 14, None)
    assert load() == []
    path = tmp_path / 'map/graph_real.npz'
    path.parent.mkdir()
    path.write_bytes(b'')
    assert load() == []
    np.savez(path, crs='EPSG:32633')
    assert load() == []


def test_clearance_reserves_both_shoulders_between_ride_stations():
    from rsm.pipeline.world_streets import ride_envelope
    route = np.array([[0., 0.], [5., 0.], [10., 0.]])
    road = np.array([[10., -1., 3., 0., 0.]] * 3)
    clear = ride_envelope(route, road)
    # A two-metre half width passes between two GPX stations. Each road
    # has a 55 cm shoulder in the mesh. The first pair would overlap.
    assert clear(np.array([[2.5, 7.05], [2.5, 8.00]]), 2.).tolist() == [False, True]
    road[:, 3] = .06
    assert not ride_envelope(route, road)(np.array([[2.5, 8.00]]), 2.)[0]


def test_neighbouring_road_cannot_claim_the_same_laser_terrace():
    from rsm.pipeline.world_streets import parallel_limits, terrace_path
    # Lines in opposite directions, out of phase. A perpendicular crossing
    # must not steal the upper shelf. Both roads fit in one laser scan.
    x = np.arange(24) * 4.
    upper = np.column_stack((x, np.zeros_like(x)))
    lower = upper[::-1] + [1., -5.]
    crossing = upper[:, ::-1] + [40., -48.]
    xy = np.vstack((upper, lower, crossing))
    normal = np.repeat([[0., 1.], [0., -1.], [-1., 0.]], len(x), axis=0)
    limits = parallel_limits(xy, normal, [len(x)] * 3)
    assert np.allclose(limits[1:23, 0], 2.5)
    assert np.all(limits[1:23, 1] >= 4.)
    assert np.all(limits[48:] >= 4.)
    h = np.tile([7., 7., 7., 7., 8., 9., 10., 10.1, 10.3, 11., 12.], (24, 1))
    h[8:12, 4:] = [8., 8.8, 9.4, 10., 10.6, 11.2, 12.]
    h[17, 4:] = np.nan
    shift, height = terrace_path(h, x, limits[:24])
    assert np.isnan(height[17])
    assert np.all(height[:17] >= 10.)
    assert np.all(shift[:17] >= 1.)


def test_midpoint_check_samples_only_inside_runs_and_excludes_laser_voids():
    from tools.check_street_profiles import measure
    roads = [[[0, 10, 0, 2], [4, 12, 0, 2], [8, 14, 0, 2]],
             [[40, 4, 0, 2], [44, 4, 0, 2]]]

    def laser(x, z):
        assert np.array_equal(x, [2, 6, 42])
        assert np.all(z == 0)
        return np.array([11., np.nan, 2.])

    stats = measure(roads, laser)
    assert stats['samples'] == 3 and stats['missing'] == 1
    assert stats['overOneMetre'] == 1
    assert stats['medianM'] == 1. and stats['maxM'] == 2.
    assert stats['worstXZ'] == [42., 0.]
    assert measure(roads, lambda x, z: np.full_like(x, np.nan))['missing'] == 3
