# SPDX-License-Identifier: AGPL-3.0-or-later
import json

import numpy as np
import shapely as sh

from rsm.pipeline import world_water as water


def test_sea_is_right_in_south_positive_world_with_island_and_no_false_closure():
    frame = sh.box(0, 0, 40, 40)
    coast = sh.LineString([(-5, 10), (45, 10)])
    island = sh.LineString([(10, 20), (10, 30), (20, 30), (20, 20), (10, 20)])
    sea = water.ocean([coast, island], frame)
    assert sea.area == 1100
    assert sea.contains(sh.Point(5, 15))
    assert not sea.contains(sh.Point(15, 25))
    assert not sea.contains(sh.Point(5, 5))
    assert water.ocean([sh.LineString([(0, 10), (35, 10)])], frame).is_empty


def test_no_flowing_or_untyped_water():
    for kind in ['river', 'stream', 'canal', 'rapids', 'ditch', None]:
        assert not water.standing({'natural': 'water', 'water': kind})
    for kind in ['lake', 'pond', 'reservoir']:
        assert water.standing({'natural': 'water', 'water': kind})
        assert not water.standing({'natural': 'water', 'water': kind, 'intermittent': 'yes'})
    assert not water.standing({'water': 'lake', 'waterway': 'riverbank'})


def test_lake_level_checks():
    assert water.level([1.] * 25 + [5.], '1') == 1
    assert water.level([16.] * 25, '9') is None
    assert water.level([0.] * 25, None) == 0
    assert water.level([7., 8.], None) is None
    assert water.level(np.arange(20), None) is None


def test_shore_and_island_with_shared_tile_edge():
    data = dict(step=8, cells=4, tiles=[dict(x=x,z=0,heights=[9.]*25) for x in (0,32)])
    sea = sh.box(-1, 10, 65, 40).difference(sh.box(28,18,36,23))
    water.mesh(data, [(sea, 0.)], [])
    for t in data['tiles']:
        assert t['heights'] == [9.] * 25
        assert t['wet'][0][0] == 0
        assert len(t['shore']) == 5
        for row in t['shore']:
            area = 0.
            for field in ('land','water'):
                triangles = np.array(row[field]).reshape(-1,3,3)
                for tri in triangles:
                    area += sh.Polygon(tri[:,:2]).area
                    assert sh.Polygon(tri[:,:2].astype('f4')).area > 0
            assert np.isclose(area,64)
    json.dumps(data,allow_nan=False)


def test_ordinary_road_stays_dry_while_bridge_crosses_the_same_water():
    road = [[10., 0., 3., 0., flag] for flag in [0, 0, 1, 1, 1, 1]]
    data = dict(route=[[s, s, 0.] for s in range(0, 30, 5)], road=road)
    body = sh.box(1, -2, 27, 8)
    protected = water.protect_road(body, data)
    assert not protected.contains(sh.Point(3, 0))
    assert not protected.contains(sh.Point(3, 3.5))
    assert protected.contains(sh.Point(20, 0))


def test_a_mapped_quay_has_the_same_top_at_both_sides_of_a_seam():
    data = dict(step=8, cells=2, tiles=[dict(x=x,z=0,heights=[h]*9) for x,h in [(0,2.),(16,3.)]])
    water.mesh(data, [(sh.box(-5, 6, 40, 40), 0.)], [sh.LineString([(-5,6),(40,6)])])
    for tile in data['tiles']:
        for patch in tile['shore']:
            assert patch['walls']
            assert patch['walls'][-1] == 1.5
            assert np.all(np.array(patch['land']).reshape(-1,3)[[p == 6 for p in patch['land'][1::3]],2] == 1.5)


def test_opposite_bank_fits_world_budget():
    lake = sh.box(120, 10, 500, 300)
    existing = [(0, 0), (0, 64)]
    extra = water.bank_tiles([lake], existing, 64, 80)
    assert (448, 128) in extra
    assert (256, 128) not in extra
    assert not set(existing).intersection(extra)
    assert len(water.bank_tiles([lake], existing, 64, 3)) == 3


def test_local_extract_excludes_flowing_water_and_keeps_multipolygon_holes(tmp_path):
    pbf = tmp_path / 'local.osm'
    nodes = [(0, 0), (4, 0), (4, 4), (0, 4), (1, 1), (2, 1), (2, 2), (1, 2)]
    xml = ['<osm version="0.6">']
    for i, (x, y) in enumerate(nodes, 1):
        xml.append(f'<node id="{i}" lat="{y}" lon="{x}"/>')
    for i, (ring, kind) in enumerate([([1,2,3,4,1], None), ([5,6,7,8,5], None),
                                      ([1,2,3,4,1], 'river'), ([1,2,3,4,1], 'canal')],1):
        xml.append(f'<way id="{i}">')
        xml.extend(f'<nd ref="{j}"/>' for j in ring)
        if kind:
            xml.append(f'<tag k="natural" v="water"/><tag k="water" v="{kind}"/>')
        xml.append('</way>')
    xml.append('<relation id="1"><member type="way" ref="1" role="outer"/>'
               '<member type="way" ref="2" role="inner"/><tag k="type" v="multipolygon"/>'
               '<tag k="natural" v="water"/><tag k="water" v="lake"/></relation></osm>')
    pbf.write_text(''.join(xml))
    rows = water.extract(pbf, [-1,-1,5,5], tmp_path)
    assert len(rows) == 1 and rows[0][0] == 'lake'
    assert sh.from_wkb(rows[0][2]).area == 15
    assert water.extract(pbf, [-1,-1,5,5], tmp_path) == rows


def test_invalid_way_does_not_break_preview(tmp_path):
    path = tmp_path / "incomplete.osm"
    path.write_text('<osm version="0.6"><node id="1" lat="0" lon="0"/>'
                    '<way id="1"><nd ref="1"/><nd ref="2"/><tag k="natural" v="coastline"/></way></osm>')
    assert water.extract(path, [-1,-1,1,1], tmp_path) == []
