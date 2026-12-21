# SPDX-License-Identifier: AGPL-3.0-or-later
"""Build a detachable scenery layer for the first five minutes. Run as python -m tools.scenery."""
import argparse
from collections import Counter, defaultdict
import json
import math
from pathlib import Path
import re

import numpy as np
from scipy.spatial import cKDTree
import shapely as sh

from rsm.pipeline.common import sha
from rsm.pipeline import camera_path
from rsm.pipeline.routeterrain import M_PER_DEG
from rsm.pipeline.world_landscape import read_landscape
from . import roof_survey, roof_facets
from .scenery_sources import mapped, municipal, satellite, facade_palette

# The colour grid and tree candidates share the east/south frame of the renderer.
STEP, OUTER = 6, 1450
COVER = ['unknown', 'wood', 'scrub', 'grass', 'field', 'orchard', 'olive', 'citrus',
         'vine', 'bare', 'built', 'water', 'street', 'house']
ESA = {10: 'wood', 20: 'scrub', 30: 'grass', 40: 'field', 50: 'built', 60: 'bare', 80: 'water'}
LAND = {'forest': 'wood', 'meadow': 'grass', 'grass': 'grass', 'farmland': 'field', 'vineyard': 'vine',
        'orchard': 'orchard', 'quarry': 'bare', 'industrial': 'built', 'retail': 'built'}
NATURAL = {'wood': 'wood', 'scrub': 'scrub', 'bare_rock': 'bare', 'grassland': 'grass', 'water': 'water'}


def dimensions(tags, fallback):
    def value(key):
        text = tags.get(key, '').strip()
        if key == 'height':
            text = text.removesuffix('m').strip()
        return float(text) if re.fullmatch(r'\d{1,3}(?:\.\d+)?', text) else 0
    h, floors = value('height'), value('building:levels')
    levels = int(floors) if 1 <= floors <= 35 and floors == int(floors) else None
    if 2.4 <= h <= 120:
        if not levels or not 2.3 <= h/levels <= 5:
            levels = max(1, round(h/3.1))
        return h, levels, 'height'
    return round(3.1 * (levels or fallback), 2), levels or fallback, 'levels' if levels else 'estimate'


def fuse_buildings(osm, regional):
    """Never cut a second facade through an OSM building. Retain the original source keys."""
    accepted = []
    for group in [osm, [(key, {}, g) for key, g in regional]]:
        # Within a source, prefer the larger footprint in ambiguous overlapping pairs.
        candidates = sorted(group, key=lambda row: (-row[2].area, row[0]))
        geoms = [g for _, _, g in accepted + candidates]
        tree = sh.STRtree(geoms)
        keep = set(range(len(accepted)))
        for i, row in enumerate(candidates, len(accepted)):
            g = row[2]
            if any(j in keep and g.intersection(geoms[j]).area > .06 * min(g.area, geoms[j].area)
                   for j in tree.query(g)):
                continue
            keep.add(i)
            accepted.append(row)
    return accepted


def roof_samples(houses, pixels, values):
    """Conservative support, not a pan-sharpened colour. Count a pixel for at most one footprint."""
    result = defaultdict(list)
    if not len(pixels) or not len(houses):
        return result
    i, j = sh.STRtree(pixels).query(houses, predicate='intersects')
    overlap = sh.area(sh.intersection(np.asarray(houses)[i], pixels[j])) / sh.area(pixels[j])
    for house, pixel in zip(i[overlap >= .8], j[overlap >= .8]):
        r, g, b, nir = values[pixel].astype(float)
        if min(r, g, b, nir) <= 0 or max(r, g, b, nir) > 10000 or (nir-r)/(nir+r) > .21 or r < 600:
            continue
        # Visible reflectance with a common display stretch, retaining hue differences.
        result[house].append(255*np.sqrt(np.clip(np.array([r, g, b])/3600, 0, 1)))
    return result


def roof_mesh(poly, shape, rise):
    """Clip the oriented roof planes first. Constrained triangles preserve concavities and holes."""
    centre, frame = roof_survey.axes(poly)
    if shape == 'cross':
        frame, shape = frame[::-1], 'gabled'
    inv = np.linalg.inv(frame)
    if shape == 'flat':
        pieces = [poly]
    else:
        inset = np.linalg.norm(frame[1]) / np.linalg.norm(frame[0]) if shape == 'hipped' else 0
        parts = []
        for sign in (-1, 1):
            parts.append([[-1, sign], [1, sign], [1-inset, 0], [-1+inset, 0]])
            if inset:
                parts.append([[sign, 1], [sign, -1], [sign*(1-inset), 0]])
        pieces = [poly.intersection(sh.Polygon(centre + np.array(p) @ frame * .5)) for p in parts]
    # The outer edge of every clipped plane is also a wall edge, including the gable peak.
    def point(p):
        x, z = (np.array(p) - centre) @ inv
        d = abs(z) if shape == 'gabled' else max(abs(z), .5 - (.5 - abs(x))/inset) if shape == 'hipped' else .5
        return [round(p[0], 3), round(p[1], 3), round(max(0., 1-2*d)*rise, 3)]

    vertices, indices = {}, []
    for piece in pieces:
        for tri in sh.get_parts(sh.constrained_delaunay_triangles(piece)):
            for p in list(tri.exterior.coords)[:3]:
                indices.append(vertices.setdefault(p, len(vertices)))
    rings = []
    for ring in [poly.exterior, *poly.interiors]:
        points = []
        for a, b in zip(ring.coords, list(ring.coords)[1:]):
            points.append(point(a))
            if shape == 'gabled':
                u, v = (np.array([a, b])-centre) @ inv[:, 1]
                if u*v < 0:
                    points.append(point(np.array(a) + u/(u-v)*(np.array(b)-a)))
        rings.append(points)
    return dict(rings=rings, roof=[point(p) for p in vertices], triangles=indices)


def houses_layer(houses, pixels, values, swatches, tiles, allow_split=True):
    samples = roof_samples([g for _, _, g in houses], pixels, values)
    # Equal weight per footprint even when a large industrial roof has many pixels.
    palette = np.array([np.median(colors, axis=0) for colors in samples.values()])
    if len(palette) < 5:
        raise ValueError('Too few predominantly roof-covered Sentinel pixels for a regional palette.')
    walls = np.array([rgb for _, rgb in swatches], float)
    result, checks, profiles = [], [], []
    for i, (key, tags, poly) in enumerate(houses):
        seed = int(sha(key, poly.bounds), 16)
        # Clear prior for untagged footprints. Avoid inferring a roof height from the ground Z.
        levels = 1 if poly.area < 55 else 2 + int(poly.area > 150) + int(poly.area > 350)
        if tags.get('building') in ('industrial', 'warehouse', 'retail', 'garage'):
            levels = 1
        fallback = levels
        height, levels, source = dimensions(tags, fallback)
        profile, parts = [], []
        survey = roof_survey.measure(tiles, poly, fallback*3.1, profile, parts, allow_split)
        measured = survey.get('shape')
        measured_levels = max(1, round(survey['eaves']/3.1)) if 'eaves' in survey else None
        form = tags.get('roof:shape')
        specified = form in ('gabled', 'hipped', 'flat')
        if specified or source in ('levels', 'height'):
            checks.append(dict(id=key, areaM2=round(poly.area, 1), building=tags.get('building'),
                               estimatedLevels=fallback, mappedLevels=levels if source == 'levels' else None,
                               lidarLevels=measured_levels, lidarForm='gabled' if measured == 'cross' else measured, mappedForm=form if specified else None))
        if source == 'estimate' and measured_levels:
            height, levels, source = survey['eaves'], measured_levels, 'lidar'
        # An unresolved surface receives a neutral cap, not an invented ridge.
        if specified and form == 'gabled' and measured == 'cross':
            form = 'cross'
        if not specified:
            form = measured or 'flat'
        rise = 0
        if form != 'flat':
            rise = survey['rise'] if measured == form else min(3., height*.26, np.linalg.norm(roof_survey.axes(poly)[1][1])*.19)
        if form == 'multi':
            mesh = roof_facets.mesh(poly, parts, survey['datum']+survey['eaves'])
        else:
            mesh = roof_mesh(poly, form, rise)
        if not mesh['triangles']:
            continue
        profiles.append(profile)
        sample = (seed >> 8) % len(walls)
        wall_second = swatches[sample][0]
        wall = walls[sample]
        # Compensate for recorded shadows before relighting.
        wall = np.clip(wall * np.clip(211/wall.mean(), 1, 1.28), 0, 248)
        roof = palette[(seed >> 16) % len(palette)].copy()
        confidence = 'regional'
        if i in samples:
            w = min(1., len(samples[i])/3)
            roof = w*np.median(samples[i], axis=0) + (1-w)*np.median(palette, axis=0)
            confidence = 'local' if w == 1 else 'mixed'
        for prop, color in [('roof:colour', roof), ('building:colour', wall)]:
            code = tags.get(prop, '')
            if code == 'maroon':
                code = '#800000'
            if re.fullmatch('#[0-9a-fA-F]{6}', code):
                color[:] = list(bytes.fromhex(code[1:]))
                if prop == 'roof:colour':
                    confidence = 'osm'
                else:
                    wall_second = None
        result.append(dict(id=key, height=round(height-rise if source == 'height' else height, 2), levels=levels, heightSource=source,
                           form='gabled' if form == 'cross' else form, survey=survey,
                           formSource='osm' if specified else 'lidar' if measured else 'unknown', roofSource=confidence,
                           pixels=len(samples.get(i, [])), roofColor=np.rint(roof).astype(int).tolist(),
                           wallSecond=wall_second, wallColor=np.rint(wall).astype(int).tolist(), **mesh))
    return result, checks, profiles


def land_layer(extent, route, regions, buildings, height, land, rgb, transform):
    from rasterio.features import rasterize
    from rasterio.transform import Affine
    x0, z0, x1, z1 = extent
    z, x = np.mgrid[z0:z1:STEP, x0:x1:STEP]
    rows, cols = x.shape
    # Pixel centres, positive z points south in the world frame.
    u, v = ~transform @ (x, z)
    u, v = np.floor(u).astype(int), np.floor(v).astype(int)
    valid = (u >= 0) & (v >= 0) & (u < land.shape[1]) & (v < land.shape[0])
    u, v = u.clip(0, land.shape[1]-1), v.clip(0, land.shape[0]-1)
    cover = np.zeros_like(x, dtype=np.uint8)
    for code, name in ESA.items():
        cover[valid & (land[v, u] == code)] = COVER.index(name)
    provenance = np.where(cover, 1, 0).astype(np.uint8)
    # Ascending priority. Specific crop parcels beat generic cropland or forest polygons.
    grid = Affine(STEP, 0, x0-STEP/2, 0, STEP, z0-STEP/2)
    for priority in sorted(regions):
        shapes = regions[priority]
        if not shapes:
            continue
        mask = rasterize([(g, COVER.index(k)) for g, k in shapes], out_shape=x.shape, transform=grid,
                         dtype='uint8', all_touched=priority >= 6)
        cover[mask > 0] = mask[mask > 0]
        provenance[mask > 0] = 2 if priority in (2, 4, 4.5, 6) else 3
    # Exclude roads, buildings and mapped bodies of water before thinning.
    obstacles = [g.buffer(3) for _, _, g in buildings] + [g for p in (6, 7) for g, k in regions[p] if k != 'house']
    if obstacles:
        blocked = rasterize([(g, 1) for g in obstacles], out_shape=x.shape, transform=grid,
                            all_touched=True, dtype='uint8') > 0
    else:
        blocked = np.zeros_like(x, bool)
    distance = cKDTree(route).query(np.c_[x.ravel(), z.ravel()])[0].reshape(x.shape)
    cover[distance > OUTER] = 0
    provenance[cover == 0] = 0
    red, nir = rgb[[0, 3]][:, v, u].astype(float)
    ndvi = (nir-red)/np.maximum(1, nir+red)
    y = height(x, z)
    slope = np.hypot(*np.gradient(y, STEP))
    good = valid & ~blocked & (slope < 1.25) & (y > 2) & (ndvi > .23) & (land[v, u] != 80)
    # Fixed world-grid candidates. Thinning never depends on camera position or iteration order.
    rng = np.random.default_rng(42)
    jitter = rng.uniform(-1, 1, (4, rows, cols))
    trees = []
    for name, kind, tall, radius, density in [('wood', 0, 10, 4.7, .82), ('scrub', 2, 2.8, 2.4, .45),
            ('citrus', 1, 4.3, 2.6, .9), ('olive', 3, 5, 3, .79), ('orchard', 1, 5, 2.7, .83),
            ('vine', 4, 1.9, 1.8, .83)]:
        chance = density * np.clip((ndvi-.16)*2, .15, 1) * np.where(distance > 900, .58, 1)
        keep = good & (cover == COVER.index(name)) & (jitter[0] < 2*chance-1)
        spread = 2.4 if kind in (0, 2) else .45
        size = 1 + .25*jitter[3, keep]
        if kind == 0:
            # Slow variation in crown scale between stands, softening towards the outer edge.
            size *= (1 + .12*np.sin(x[keep]/31)*np.cos(z[keep]/49))
            size *= np.clip((OUTER-distance[keep])/145, .36, 1)
        trees.extend(np.column_stack((x[keep]+spread*jitter[1, keep], z[keep]+spread*jitter[2, keep],
                                     tall*size, radius*size, np.full(len(size), kind))).round(2).tolist())
    # One ASCII symbol per cell, so categories survive JSON without a large number array.
    def encode(data):
        return (data+65).tobytes().decode('ascii')
    return dict(x0=x0, z0=z0, rows=rows, cols=cols, step=STEP, cells=encode(cover),
                sources=encode(provenance), legend=COVER), trees


def build(args):
    from rasterio.transform import Affine
    from rsm.pipeline.world_landscape import Horizon
    out = args.project/'out'
    data, lat, lon = read_landscape(out, out/'world/landscape-first-five.json', True)
    route = np.asarray(data['route'])[:, 1:]
    line = sh.LineString(route)
    extent = tuple(map(int, np.r_[np.floor(route.min(0))-OUTER, np.ceil(route.max(0))+OUTER]))
    x0, z0, x1, z1 = extent
    east = M_PER_DEG*math.cos(math.radians(lat[0]))
    origin = np.array([lon[0], lat[0]])
    scale = np.array([east, -M_PER_DEG])
    lower = np.floor((origin + [x0, z1]/scale)*100)/100
    upper = np.ceil((origin + [x1, z0]/scale)*100)/100
    frame = tuple(np.r_[lower, upper].tolist())
    def local(g):
        return sh.transform(g, lambda p: (p-origin)*scale)
    args.dest.mkdir(exist_ok=True, parents=True)
    records = mapped(args.osm, frame, args.dest)
    regions = defaultdict(list)
    candidates, extra = [], []
    for key, tags, geo in records:
        g = local(geo)
        if g.geom_type == 'LineString':
            width = 2 if tags.get('highway') in ('footway', 'path', 'steps') else 5
            regions[7].append((g.buffer(width), 'water' if 'waterway' in tags else 'street'))
        elif 'building' in tags and tags['building'] not in ('no', 'roof', 'construction', 'ruins'):
            candidates.extend((key, tags, p) for p in sh.get_parts(g))
        else:
            name = NATURAL.get(tags.get('natural')) or LAND.get(tags.get('landuse'))
            if name:
                regions[7 if name == 'water' else 5 if name == 'vine' else 3].append((g, name))
    for archive in args.dbgt:
        for name, g, key in municipal(archive, local):
            if name == 'house':
                extra.extend((key, p) for p in sh.get_parts(g))
            else:
                priority = {'street': 6, 'wood': 2, 'citrus': 4.5, 'olive': 4.5}.get(name, 4)
                regions[priority].append((g, name))
    buildings = fuse_buildings(candidates, extra)
    selected = []
    for key, tags, g in buildings:
        regions[6 if '/' in key else 7].append((g, 'house'))
        if g.area < 20 or g.area > 4200 or line.distance(g) > OUTER:
            continue
        poly = sh.orient_polygons(g.simplify(.35))
        if poly.geom_type == 'Polygon' and poly.is_valid and poly.area >= 20:
            selected.append((key, tags, poly))
    land, t = satellite(args.land, frame, 1)
    rgb, s = satellite(args.rgb, frame, 4)
    if not s.almost_equals(t) or rgb.shape[1:] != land.shape[1:]:
        raise ValueError('Misaligned WorldCover inputs')
    transform = Affine.scale(*scale) * Affine.translation(*-origin) * t
    row, col = np.where((land[0] == 50) & (rgb[0] > 0))
    pixels = sh.box(*(transform @ (col, row)), *(transform @ (col+1, row+1)))
    swatches = facade_palette(args.project/'preview.mp4', args.masks)
    tiles = roof_survey.load(args.lidar, origin, scale) if args.lidar else []
    houses, checks, profiles = houses_layer(selected, pixels, rgb[:, row, col].T, swatches, tiles, not args.single_roof)
    hz = Horizon(out/'world/horizon-first-five.npz')
    cover, trees = land_layer(extent, route, regions, buildings, hz, land[0], rgb, transform)
    summary = dict(bounds=frame, osmParts=len(candidates), regionalParts=len(extra), merged=len(buildings),
                   buildings=len(houses), osm=sum('/' not in h['id'] for h in houses),
                   trees=len(trees), pixels=sum(h['pixels'] for h in houses),
                   cover={k: cover['cells'].count(chr(65+i)) for i, k in enumerate(COVER)},
                   sources=Counter(cover['sources']), facadeSeconds=len(swatches))
    for field in ('form', 'heightSource', 'formSource', 'roofSource'):
        summary[field] = Counter(h[field] for h in houses)
    credits = ['© OpenStreetMap-Mitwirkende, ODbL, https://www.openstreetmap.org/copyright',
               'ESA WorldCover 2021 v200, Zanaga et al. / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium, CC BY 4.0, https://esa-worldcover.org',
               'Regione Campania DBGT 2020 ed. 2024, CC BY 4.0, https://sit.regione.campania.it/carta-tecnica-regionale',
               'Fassadenpalette aus dem lokalen Projektvideo']
    if tiles:
        credits.append('MASE PST-A, Campania, LiDAR DSM First / Last und DTM 2×2, https://sim.mase.gov.it/pst/')
    layer = dict(houses=houses, trees=trees, cover=cover, summary=summary, credits=credits)
    for name, obj in [('evidence', dict(summary=summary, swatches=swatches, profiles=profiles, checks=checks, credits=credits)),
                      ('scenery-first-five', dict(origin=origin.tolist(), route=data['route'], scenery=layer)),
                      ('preview', dict(data, scenery=layer, sources=data['sources']+credits))]:
        (args.dest/(name+'.json')).write_text(json.dumps(obj, allow_nan=False, separators=(',', ':')))
    if args.activate:
        target = camera_path.cache_file(out, '-scenery')
        target.parent.mkdir(exist_ok=True, parents=True)
        from tempfile import NamedTemporaryFile
        with NamedTemporaryFile(dir=target.parent, delete=False) as f:
            f.write((args.dest/'scenery-first-five.json').read_bytes())
        Path(f.name).replace(target)
    print(json.dumps(summary, indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ('project', 'osm', 'land', 'rgb', 'masks', 'dest'):
        parser.add_argument('--'+key, type=Path, required=True)
    parser.add_argument('--dbgt', nargs='+', type=Path, required=True)
    parser.add_argument('--lidar', type=Path, help='PST directory with matching DSM First, DSM Last and DTM archives')
    parser.add_argument('--single-roof', action='store_true', help='Reproduce the previous model without roof partitioning')
    parser.add_argument('--activate', action='store_true', help='Overlay in the worktree preview cache')
    build(parser.parse_args())
