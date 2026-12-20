# SPDX-License-Identifier: AGPL-3.0-or-later
"""Offline standing water for the terrain preview. Coordinates are east and south in metres."""
import json
import math
from pathlib import Path
from tempfile import NamedTemporaryFile

import numpy as np
import osmium
import shapely as sh

from . import dem
from .common import data_dir, file_sig, sha
from .routeterrain import M_PER_DEG

KINDS = ('lake', 'pond', 'reservoir')
CREDIT = 'Gewässer © OpenStreetMap-Mitwirkende (ODbL), https://www.openstreetmap.org/copyright'


def standing(tags):
    return (tags.get('water') in KINDS and not tags.get('waterway')
            and tags.get('intermittent', 'no') == 'no' and tags.get('seasonal', 'no') == 'no')


def extract(path, bounds, cache):
    """Assemble complete multipolygons before clipping. Cache only local features."""
    key = sha('water-v1', file_sig(path), bounds)
    dest = cache / f'water_{key}.json'
    if dest.exists():
        try:
            return json.loads(dest.read_bytes())
        except (OSError, ValueError):
            pass
    area = sh.box(*bounds)
    factory = osmium.geom.WKBFactory()
    tags = [('natural', 'coastline'), ('man_made', 'quay'), *(('water', k) for k in KINDS)]
    # Large country extracts can have hundreds of millions of nodes.
    index = 'sparse_file_array' if path.stat().st_size > 600_000_000 else 'flex_mem'
    stream = osmium.FileProcessor(path).with_locations(index).with_areas().with_filter(osmium.filter.TagFilter(*tags))
    records = []
    for obj in stream:
        try:
            if obj.is_way() and (obj.tags.get('natural') == 'coastline' or obj.tags.get('man_made') == 'quay'):
                geom = sh.from_wkb(factory.create_linestring(obj))
                kind = 'coast' if obj.tags.get('natural') == 'coastline' else 'quay'
            elif obj.is_area() and standing(obj.tags):
                geom = sh.from_wkb(factory.create_multipolygon(obj))
                kind = 'lake'
            else:
                continue
        except (osmium.InvalidLocationError, RuntimeError):
            # A clipped extract may lack member nodes. Open curves are rejected in ocean().
            continue
        if geom.intersects(area) and geom.is_valid:
            records.append([kind, obj.tags.get('ele'), sh.to_wkb(geom, hex=True)])
            if kind == 'coast' and obj.tags.get('man_made') == 'quay':
                records.append(['quay', None, records[-1][-1]])
    with NamedTemporaryFile(dir=cache, delete=False, mode='w') as f:
        json.dump(records, f)
    Path(f.name).replace(dest)
    return records


def ocean(lines, frame):
    if not lines:
        return sh.Polygon()
    coast = sh.MultiLineString(lines)
    clipped = coast.intersection(frame)
    faces, cuts, dangling, invalid = sh.polygonize_full(sh.get_parts(clipped.union(frame.boundary)))
    if not (cuts.is_empty and dangling.is_empty and invalid.is_empty):
        return sh.Polygon()
    # In south-positive coordinates the right normal of the original way is (-dz,dx).
    # Clipping and noding can reverse a segment, so vote with the original directions.
    xy, ids = sh.get_coordinates(coast, return_index=True)
    delta = np.diff(xy, axis=0)
    length = np.linalg.norm(delta, axis=1)
    ok = (length > .1) & (np.diff(ids) == 0)
    # A long way can cross the entire frame with its midpoint outside it.
    pairs = sh.linestrings(np.stack((xy[:-1][ok], xy[1:][ok]), axis=1))
    hit = sh.intersects(pairs, frame)
    mid = sh.get_coordinates(sh.centroid(sh.intersection(pairs[hit], frame)))
    normal = delta[ok][:, ::-1] * [-1, 1] / length[ok, None]
    normal = normal[hit]
    parts = sh.get_parts(faces)
    tree = sh.STRtree(parts)
    def votes(sign):
        _, ix = tree.query(sh.points(mid + sign * .01 * normal), predicate='within')
        return np.bincount(ix, minlength=len(parts))
    right, left = votes(1), votes(-1)
    return sh.union_all(parts[(right > 0) & (right >= 4 * left)])


def level(samples, ele):
    valid = np.asarray(samples, float)
    valid = valid[np.isfinite(valid)]
    if len(valid) < 6:
        return None
    low, middle, high = np.percentile(valid, [10, 50, 90])
    if high - low > 1:
        return None
    if ele is not None:
        try:
            mapped = float(ele)
        except (ValueError, TypeError):
            return None
        if not math.isfinite(mapped) or abs(mapped - middle) > 2:
            return None
    return round(float(middle), 2)


def lake_level(lake, ele, data, cop, lat, lon, east):
    # Avoid mixed shoreline pixels. Never borrow the level from another lake.
    a, b, c, d = lake.bounds
    spacing = max(32, math.sqrt((c-a)*(d-b)/10_000))
    x, z = np.mgrid[a:c:spacing, b:d:spacing]
    inside = sh.contains_xy(lake.buffer(-32), x, z)
    if inside.any():
        h = cop.sample(lat-z[inside]/M_PER_DEG, lon+x[inside]/east, missing=np.nan)
        if np.isfinite(h).sum() >= 6:
            return level(h, ele), True
    # Small ponds can still have native laser coverage.
    n, step = data['cells'], data['step']
    inner = lake.buffer(-max(3, step))
    samples = {}
    for tile in data['tiles']:
        if not inner.intersects(sh.box(tile['x'], tile['z'], tile['x']+n*step, tile['z']+n*step)):
            continue
        rows, cols = np.indices((n+1, n+1))
        x, z = tile['x'] + cols.ravel()*step, tile['z'] + rows.ravel()*step
        for i in np.flatnonzero(sh.contains_xy(inner, x, z)):
            if 'fallback' not in tile or tile['fallback'][i] == '0':
                samples[x[i], z[i]] = tile['heights'][i]
    return level(list(samples.values()), ele), False


def snap(points, step):
    # Preserve the side of every grid line, even at float32 precision.
    unit = 1/256
    base = np.floor(points / step)*step
    return np.where(points == base, points,
                    np.clip(np.round(points/unit)*unit, base+unit, base+step-unit))


def triangles(parts):
    tris = sh.get_parts(sh.constrained_delaunay_triangles(parts))
    return sh.get_coordinates(tris).reshape(-1, 4, 2)[:, :3].reshape(-1, 2)


def segments(geometry):
    xy, ids = sh.get_coordinates(geometry, return_index=True)
    pairs = np.stack((xy[:-1], xy[1:]), axis=1)
    return sh.linestrings(pairs[np.diff(ids) == 0])


def runs(mask):
    change = np.flatnonzero(np.diff(np.r_[False, mask, False])).reshape(-1, 2)
    change[:, 1] -= change[:, 0]
    return change.ravel().tolist()


def protect_road(polygon, data):
    """Keep the ordinary road and shoulder dry if the surveyed and mapped edges disagree."""
    line = np.asarray(data['route'])
    road = np.asarray(data['road'])
    delta = np.gradient(line[:, 1:], axis=0)
    right = delta[:, ::-1] * [-1, 1] / np.maximum(1e-8, np.linalg.norm(delta, axis=1)[:, None])
    axis = line[:, 1:] - right * road[:, 1, None]
    sections = sh.linestrings(np.stack((axis[:-1], axis[1:]), axis=1))
    # Reserve the shoulder and a narrow strip to descend to the waterline.
    extra = np.minimum(1.2, 20 * np.abs(road[:, 3]))
    if road.shape[1] > 5:
        extra *= 1-road[:, 5]
    width = np.maximum(road[:, 2]+extra, abs(road[:, 1])+.4) + 1.1
    radius = np.maximum(width[1:], width[:-1])
    regular = ((road[:-1, 4] == 0) | (road[1:, 4] == 0)) & (np.diff(line[:, 0]) <= 25)
    sh.prepare(polygon)
    overlap = regular & sh.dwithin(polygon, sections, radius)
    if not overlap.any():
        return polygon
    return polygon.difference(sh.union_all(sh.buffer(sections[overlap], radius[overlap])))


def mesh(data, bodies, quays):
    """Keep regular cells compact. Cut only squares crossed by an actual shoreline."""
    n, step = data['cells'], data['step']
    span = step*n
    tiles = data['tiles']
    origins = np.array([(t['x'], t['z']) for t in tiles])
    squares = sh.box(*origins.T, *(origins + span).T)
    tile_index = sh.STRtree(squares)
    quay = sh.STRtree(quays)
    rows, cols = np.indices((n, n))
    offsets = np.column_stack((cols.ravel(), rows.ravel()))*step
    grid = np.column_stack([v.ravel() for v in np.indices((n+1, n+1))[::-1]])*step
    for polygon, height in bodies:
        sh.prepare(polygon)
        edges = segments(sh.get_rings(sh.get_parts(polygon)))
        coast = sh.STRtree(edges)
        for k in sorted(tile_index.query(polygon, predicate='dwithin', distance=step*1.5)):
            tile = tiles[k]
            pos = origins[k] + offsets
            cells = sh.box(*pos.T, *(pos+step).T)
            inside = sh.contains_xy(polygon, *(pos+step/2).T)
            near = coast.query(squares[k])
            groups = {}
            if len(near):
                ix, line = sh.STRtree(edges[near]).query(cells, predicate='intersects')
                for i, j in zip(ix, line):
                    groups.setdefault(int(i), []).append(near[j])
            # Supply identical water distances and bank corrections on either side of tile seams.
            nodes = grid + origins[k]
            pts = sh.points(nodes)
            distances = np.full(len(nodes), 32.)
            if coast.query(squares[k], predicate='dwithin', distance=32).size:
                _, dist = coast.query_nearest(pts, return_distance=True, all_matches=False)
                distances = np.minimum(dist, 32.).round(2)
            heights = np.array(tile['heights'], float)
            wet = sh.contains_xy(polygon, *nodes.T)
            shore = ((distances < min(6, step)) | ((heights < height) & (distances < min(32, step*1.5))))
            shore &= ~wet & np.isfinite(heights)
            t = np.minimum(1, distances / min(6, step))
            # Retain cliff tops. Soften shallow banks, keeping dry land above this local level.
            shaped = np.maximum(.08, heights-height)
            shaped *= np.where(shaped < 3, t*(2-t), 1.)
            shaped[distances == 0] = 0
            if quays:
                wall = quay.query(pts, predicate='dwithin', distance=2)[0]
                shaped[wall[distances[wall] == 0]] = 1.5
            for i in np.flatnonzero(shore):
                heights[i] = round(height+shaped[i], 3)
                tile.setdefault('bank', []).extend([int(i), heights[i]])
            for i in np.flatnonzero(wet & (distances < 32)):
                tile.setdefault('shallows', []).extend([int(i), distances[i]])
            for i, lines in groups.items():
                cell = cells[i]
                cut = sh.multilinestrings(edges[lines]).intersection(cell)
                pieces = sh.get_parts(sh.polygonize(sh.get_parts(cell.boundary.union(cut))))
                water = sh.contains(polygon, sh.point_on_surface(pieces))
                if not water.any() or water.all():
                    inside[i] = water.any()
                    continue
                inside[i] = False
                pieces = sh.set_precision(sh.transform(pieces, lambda a: snap(a, step)), 1/256)
                # All non-grid vertices lie on the waterline. Duplicate them for separate normals.
                land = triangles(pieces[~water])
                sea = triangles(pieces[water])
                def indices(points):
                    col, row = np.rint((points-origins[k])/step).astype(int).T
                    return row*(n+1)+col
                corners = np.all(land % step == 0, axis=1)
                y = np.full(len(land), float(height))
                y[corners] = heights[indices(land[corners])]
                y[~np.isfinite(y)] = height
                d = np.zeros(len(sea))
                corner = np.all(sea % step == 0, axis=1)
                d[corner] = distances[indices(sea[corner])]
                patch = dict(cell=i, level=height, water=np.column_stack((sea,d)).ravel().tolist())
                if quays and quay.query(cell, predicate='dwithin', distance=2).size:
                    # A nominal, consistent coping height avoids steps at cell seams.
                    wall = quay.query(sh.points(land), predicate='dwithin', distance=2)[0]
                    y[wall[~corners[wall]]] = height+1.5
                    for edge in segments(sh.get_parts(cut)):
                        ends = snap(sh.get_coordinates(edge), step)
                        top = np.full(2, height)
                        top[quay.query(sh.points(ends), predicate='dwithin', distance=2)[0]] += 1.5
                        if top.max() > height:
                            patch.setdefault('walls', []).extend([*ends.ravel(), *top])
                patch['land'] = np.column_stack((land,y)).ravel().tolist()
                tile.setdefault('shore', []).append(patch)
            if inside.any():
                tile.setdefault('wet', []).append([height, runs(inside)])


def offshore(data, bodies):
    # Continue confirmed water beyond the DTM footprint. Never extend a plane under land.
    span = data['cells']*data['step']
    origins = np.array([(t['x'], t['z']) for t in data['tiles']])
    footprint = sh.coverage_union_all(sh.box(*origins.T, *(origins+span).T))
    limit = footprint.buffer(3000, quad_segs=2)
    for polygon, height in bodies:
        outer = polygon.intersection(limit).difference(footprint)
        if outer.is_empty:
            continue
        a, b, c, d = outer.bounds
        size = max(512, span)
        for x in range(math.floor(a/size)*size, math.ceil(c), size):
            for z in range(math.floor(b/size)*size, math.ceil(d), size):
                part = outer.intersection(sh.box(x,z,x+size,z+size))
                if part.area:
                    coords = triangles(part).round(3)
                    data.setdefault('offshore', []).append(dict(x=x+size/2, z=z+size/2, size=size,
                                                                  level=height, points=coords.ravel().tolist()))


def bank_tiles(lakes, origins, span, remaining):
    """Cover the opposite shores of nearby lakes without refining the entire water surface."""
    if remaining <= 0 or not lakes:
        return []
    starts = np.asarray(origins)
    visible = sh.coverage_union_all(sh.box(*starts.T, *(starts+span).T)).buffer(3000)
    candidates = set()
    for lake in lakes:
        edge = lake.boundary.intersection(visible)
        if edge.is_empty:
            continue
        coords = sh.get_coordinates(sh.segmentize(edge, span/2))
        for x, z in set(map(tuple, np.floor(coords/span).astype(int).tolist())):
            for i in range(x-1, x+2):
                for j in range(z-1, z+2):
                    candidates.add((i*span, j*span))
    candidates.difference_update(origins)
    if not candidates:
        return []
    positions = np.array(sorted(candidates))
    # Prefer the nearest opposite bank. Leave the lake interior to the far mesh.
    tree = sh.STRtree(sh.points(starts))
    _, distance = tree.query_nearest(sh.points(positions), return_distance=True, all_matches=False)
    return [tuple(map(int, p)) for p in positions[np.argsort(distance, kind='stable')[:remaining]]]


def add(data, out, directory, pbf, lat, lon, extend=None):
    if not pbf:
        return
    if not Path(pbf).is_file():
        data['waterUnavailable'] = True
        return
    east = M_PER_DEG * math.cos(math.radians(lat))
    span = data['cells'] * data['step']
    origins = np.array([(t['x'], t['z']) for t in data['tiles']])
    x0,z0 = origins.min(axis=0)-3300
    x1,z1 = origins.max(axis=0)+span+3300
    bounds = [lon+x0/east, lat-z1/M_PER_DEG, lon+x1/east, lat-z0/M_PER_DEG]
    records = extract(Path(pbf), bounds, data_dir(out))
    lines, lakes, quays = [], [], []
    for kind, ele, wkb in records:
        g = sh.transform(sh.from_wkb(wkb), lambda a: (a-[lon,lat])*[east,-M_PER_DEG])
        if kind == 'coast':
            lines.append(g)
        elif kind == 'quay':
            quays.append(g)
        else:
            lakes.append((g, ele))
    sea = ocean(lines, sh.box(x0,z0,x1,z1))
    footprint = sh.coverage_union_all(sh.box(*origins.T, *(origins+span).T))
    sea = sh.union_all([part for part in sh.get_parts(sea) if footprint.intersects(part)])
    bodies = [] if sea.is_empty else [(sea, 0.)]
    cop = dem.Dem(directory)
    cop_used = False
    unresolved = 0
    try:
        for lake, ele in sorted(lakes, key=lambda item: -item[0].area):
            if not footprint.intersects(lake):
                continue
            # A cell can have only one water level. Keep the larger mapped body
            # if the separating strip is narrower than one cell diagonal.
            if any(lake.dwithin(existing, data['step']*math.sqrt(2)) for existing, _ in bodies):
                continue
            h, sampled = lake_level(lake, ele, data, cop, lat, lon, east)
            if h is None:
                unresolved += 1
                continue
            cop_used |= sampled
            bodies.append((lake, h))
    finally:
        cop.close()
    confirmed_lakes = [g for g, _ in bodies if g is not sea]
    if extend and confirmed_lakes:
        extend(data, directory, lat, lon, confirmed_lakes)
    if unresolved:
        data['uncertainLakes'] = unresolved
    if not bodies:
        return
    bodies = [(protect_road(g, data) if 'road' in data else g, h) for g, h in bodies]
    bodies = [(g,h) for g,h in bodies if not g.is_empty]
    mesh(data, bodies, quays)
    offshore(data, bodies)
    if cop_used and dem.ATTRIB_DEM not in data['sources']:
        data['sources'].append(dem.ATTRIB_DEM)
    data['sources'].append(CREDIT)
