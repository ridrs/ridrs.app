# SPDX-License-Identifier: AGPL-3.0-or-later
import numpy as np
import shapely as sh
from tools.scenery import roof_mesh, dimensions, roof_samples, fuse_buildings


def test_roof_respects_courtyard_and_area():
    courtyard = sh.box(0, 0, 20, 20).difference(sh.box(4, 4, 16, 16))
    for poly, form in [(courtyard, 'flat'), (sh.box(0, 0, 18, 8), 'gabled'), (sh.box(0, 0, 18, 8), 'hipped')]:
        mesh = roof_mesh(poly, form, 2)
        triangles = np.asarray(mesh['roof'])[np.asarray(mesh['triangles']).reshape(-1, 3)]
        assert abs(sum(sh.Polygon(t[:, :2]).area for t in triangles) - poly.area) < .001
        assert np.isclose(triangles[:, :, 2].max(), 0 if form == 'flat' else 2)
        assert len(mesh['rings']) == 1 + len(poly.interiors)


def test_building_priority_and_conflicts():
    house = sh.box(0, 0, 16, 10)
    houses = fuse_buildings([('w1', {'height': '12 m'}, house)],
                            [('a', house), ('b', sh.box(25, 0, 30, 8))])
    assert [h[0] for h in houses] == ['w1', 'b']
    assert dimensions({'height': '12 m', 'building:levels': '3'}, 2) == (12, 3, 'height')
    assert dimensions({'height': 'nan', 'building:levels': '4'}, 2) == (12.4, 4, 'levels')
    assert dimensions({'building:levels': '0'}, 2) == (6.2, 2, 'estimate')


def test_mixed_roof_pixels_and_greenery_rejected():
    pixels = sh.box([0, 10, 20], 0, [10, 20, 30], 10)
    samples = roof_samples([sh.box(0, 0, 6, 10), sh.box(10, 0, 30, 10)], pixels,
                           np.array([[1800, 1400, 1100, 1700], [1000, 1500, 1200, 4000], [1800, 1400, 1100, 1700]]))
    assert 0 not in samples and len(samples[1]) == 1


def test_scenery_only_overlays_the_matching_preview(tmp_path, monkeypatch):
    from rsm.pipeline import camera_path, world_landscape as world
    import json
    monkeypatch.setattr(camera_path, "CACHE", tmp_path)
    saved = tmp_path / "saved.json"
    route = [[0, 0, 0], [10, 10, 0]]
    saved.write_text(json.dumps(dict(route=route, sources=[])))
    monkeypatch.setattr(world, "read_landscape", lambda *args: (json.loads(saved.read_text()), [40], [14]))
    cache = camera_path.cache_file(tmp_path, '-scenery')
    layer = dict(origin=[14, 40], route=route, scenery=dict(credits=['source'], trees=[], houses=[], cover={}, summary={}))
    cache.write_text(json.dumps(layer))
    assert world.refresh_video(tmp_path, saved, True)['sources'] == ['source']
    assert world.refresh_video(tmp_path, saved, False) is None
    assert 'scenery' not in json.loads(saved.read_text())
    for bad in [dict(origin=[14, 42]), dict(route=route[:1])]:
        cache.write_text(json.dumps(dict(layer, **bad)))
        assert world.refresh_video(tmp_path, saved, True) is None
    cache.write_text('{')
    assert world.refresh_video(tmp_path, saved, True) is None


def test_land_priority_and_tree_exclusions():
    from collections import defaultdict
    from rasterio.transform import Affine
    from tools.scenery import land_layer
    regions = defaultdict(list)
    regions[3].append((sh.box(0, 0, 120, 120), 'wood'))
    regions[4].append((sh.box(20, 20, 75, 75), 'citrus'))
    regions[7].append((sh.box(49, 0, 65, 120), 'street'))
    rgb = np.full((4, 20, 20), 700)
    rgb[3, :, :15] = 3800
    data = ((0, 0, 120, 120), np.array([[0, -150]]), regions, [],
            lambda x, z: np.full_like(x, 100.), np.full((20,20), 40), rgb, Affine.scale(6))
    grid, trees = land_layer(*data)
    def at(x, z):
        return grid['legend'][ord(grid['cells'][z*20+x])-65]
    assert at(1, 1) == 'wood' and at(6, 6) == 'citrus' and at(9, 6) == 'street'
    assert trees and all((x < 49 or x > 65) and x < 90 for x, *_ in trees)
    assert land_layer(*data) == (grid, trees)
