# SPDX-License-Identifier: AGPL-3.0-or-later
import numpy as np
import pytest
import shapely as sh
from tools.roof_survey import fit


@pytest.mark.parametrize('shape', ['flat', 'gabled', 'hipped'])
def test_roof_on_hillside_and_independent_holdout(shape):
    z, x = np.mgrid[-7:8:2,-13:14:2]
    base = 65 + x*.32 - z*.15
    plane = np.full(x.shape, 74.)
    if shape == 'gabled':
        plane += (9-abs(z))*.42
    elif shape == 'hipped':
        plane += np.minimum(15-abs(x), 9-abs(z))*.42
    hold = ((x+z)%8 == 0).ravel()
    xy = np.column_stack((x.ravel(),z.ravel()))
    poly = sh.box(-15,-9,15,9)
    def estimate(delta):
        return fit(poly, xy, base.ravel(), plane.ravel()+delta, plane.ravel()+delta, hold)
    result = estimate(0)
    assert result['shape'] == shape
    assert result['eaves'] == pytest.approx(9, abs=.05)
    assert result['rise'] == pytest.approx(0 if shape == 'flat' else 3.78, abs=.05)
    assert result['testMAE'] < .05
    biased = estimate(hold*3.)
    assert biased['testMAE'] > 2.9
    for key in ('shape','eaves','rise'):
        assert biased[key] == result[key]


def test_canopy_and_missing_data_are_not_roofs():
    x, z = np.mgrid[0:10,0:10]
    xy = np.column_stack((x.ravel(),z.ravel()))
    ground = np.full(100, 100.)
    hold = np.arange(100)%5 == 0
    for first, last in [(ground+15, ground+3), (ground, ground), (ground+np.nan, ground)]:
        result = fit(sh.box(-1,-1,10,10), xy, ground, first, last, hold)
        assert 'eaves' not in result and result['reason']


def test_land_use_reaches_the_road_without_a_fixed_buffer():
    from tools.scenery import land_layer
    from collections import defaultdict
    from rasterio.transform import Affine
    rgb = np.full((4, 20, 20), 700)
    rgb[3] = 3800
    regions = defaultdict(list, {7: [(sh.box(0, 0, 3, 120), 'street')]})
    grid, trees = land_layer((0,0,120,120), np.array([[0, z] for z in range(120)]), regions, [],
                             lambda x, z: np.full_like(x, 100.), np.full((20,20),10), rgb, Affine.scale(6))
    assert grid['legend'][ord(grid['cells'][2])-65] == 'wood'
    assert any(3 < x < 20 for x, *_ in trees)


def test_external_controls_match_by_geometry_only():
    from tools.roof_check import match
    footprints = [sh.box(0,0,10,10), sh.box(20,0,30,10)]
    reference = [sh.box(1,0,11,10), sh.box(27,0,37,10), sh.box(24,0,34,10)]
    assert [(a,b) for a,b,_ in match(footprints, reference)] == [(0,0)]
    assert not match(footprints, reference + [reference[0]])


def test_across_seam_use_native_centres_once_and_erode_edges():
    from tools.roof_survey import samples
    tiles = []
    for x in (0, 10):
        tiles.append((sh.box(x,0,x+10,10), np.array([x,0]), np.array([2,2]),
                      [np.full((5,5),h) for h in (7,15,15)]))
    rows = samples(tiles, sh.box(0,0,20,10))
    assert rows.shape == (24,5)
    assert sorted(set(rows[:,0])) == list(range(3,19,2))
    assert np.all(rows[:,2:] == [7,15,15])


def test_split_roof_uses_only_training_blocks_and_preserves_a_courtyard():
    from tools.roof_facets import decompose, mesh
    poly = sh.box(-20,-14,20,14).difference(sh.box(-5,-4,5,4))
    x,z = np.mgrid[-19:20:2,-13:14:2]
    xy = np.column_stack((x.ravel(),z.ravel()))
    xy = xy[sh.contains_xy(poly, *xy.T)]
    x,z = xy.T
    hold = ((x+2*z)%5 == 0)
    y = np.where(x<0,70.,76.+z*.23)
    parts = decompose(poly,xy[~hold],y[~hold])
    assert len(parts)==2
    assert np.max(abs(parts.predict(xy)-y)) < .02
    result = mesh(poly, parts, 73.)
    assert len(result['steps'])==2
    triangles = np.array(result['roof'])[np.reshape(result['triangles'],(-1,3))]
    faces = [sh.Polygon(t[:,:2]) for t in triangles]
    assert sum(t.area for t in faces) == pytest.approx(poly.area, abs=.05)
    assert sh.union_all(faces).symmetric_difference(poly).area < .05
    assert sum(np.linalg.norm(np.subtract(a[:2],b[:2])) for a,b in result['walls']) == pytest.approx(poly.length)
    assert not decompose(poly,xy,70+.2*x)


def test_complex_roof_does_not_consult_reserved_heights():
    poly = sh.box(-20,-10,20,10)
    x,z = np.mgrid[-19:20:2,-9:10:2]
    xy = np.column_stack((x.ravel(),z.ravel()))
    x,z = xy.T
    hold = (x+2*z)%5 == 0
    roof = np.where(x<0,64.,69.)
    def estimate(delta):
        return fit(poly,xy,55+x*.05,roof+delta*hold,roof+delta*hold,hold)
    a,b = estimate(0),estimate(12)
    assert a['shape']=='multi' and a['facets']==2
    assert a['testMAE'] < .05 and b['testMAE'] > 11.95
    assert a['eaves']==b['eaves'] and a['facets']==b['facets']


def test_mesh_recheck_detects_changed_roof_levels_and_holes():
    from tools.roof_diagnostics import interpolate
    triangle = dict(roof=[[0,0,0],[10,0,5],[0,10,0]],triangles=[0,1,2],height=6)
    assert interpolate(triangle,np.array([[4.,2.]]))[0] == pytest.approx(8.)
    with pytest.raises(ValueError):
        interpolate(triangle,np.array([[8.,8.]]))


def test_three_wings_share_a_noded_step():
    from tools.roof_facets import decompose, mesh
    poly = sh.box(-25,-20,25,20)
    x,z = np.mgrid[-24:25:2,-19:20:2]
    xy = np.column_stack((x.ravel(),z.ravel()))
    x,z = xy.T
    z1 = np.where(x<0,70.,np.where(z<0,76.,79.))
    faces = decompose(poly,xy,z1)
    assert len(faces)==3
    g = mesh(poly,faces,76.)
    assert len(g['steps'])==3
    assert sum(np.linalg.norm(np.subtract(a[:2],b[:2])) for a,b in g['walls']) == pytest.approx(poly.length)


def test_small_ridge_noise_does_not_make_a_vertical_step():
    from tools.roof_facets import decompose, mesh
    poly = sh.box(-20,-14,20,14)
    x,z = np.mgrid[-19:20:2,-13:14:2]
    xy = np.column_stack((x.ravel(),z.ravel()))
    x,z = xy.T
    roof = 85-.45*abs(x)+.16*(x<0)
    faces = decompose(poly,xy,roof)
    assert len(faces)==2
    assert not mesh(poly,faces,80)['steps']


def test_external_offset_never_uses_its_own_block():
    from tools.roof_diagnostics import offsets
    xy = np.array([[10,10],[20,10],[320,10],[640,20]])
    assert offsets(xy,np.array([50,51,2,4]))[:2].tolist()==[3,3]
