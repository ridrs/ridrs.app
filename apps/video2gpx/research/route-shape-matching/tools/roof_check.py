# SPDX-License-Identifier: AGPL-3.0-or-later
"""Audit the local scene against unused regional spot heights, OSM and reserved DSM cells."""
import argparse
from collections import Counter
import csv
import hashlib
import json
from pathlib import Path

import numpy as np
import pyogrio
from pyproj import Transformer
from scipy.ndimage import map_coordinates
import shapely as sh

from rsm.pipeline.routeterrain import M_PER_DEG
from .roof_survey import load
from .scenery import OUTER


def stats(values):
    if not len(values):
        return dict(n=0)
    median, p90 = np.percentile(np.abs(values), [50, 90])
    return dict(n=len(values), median=round(float(median), 3), p90=round(float(p90), 3),
                mean=round(float(np.mean(np.abs(values))), 3))


def spot_checks(folder, origin, route, dest):
    """CTR point heights are only used here. Drop tile seams lacking a full bilinear window."""
    scale = np.array([M_PER_DEG*np.cos(np.deg2rad(origin[1])), -M_PER_DEG])
    tiles = load(folder, origin, scale)
    points = {}
    labels = {'61160000': 'foot', '16110000': 'terrain'}
    for path in sorted(folder.glob('*/POI.shp')):
        meta, _, wkb, (kinds,) = pyogrio.raw.read(path, columns=['TIPO'])
        selected = np.isin(kinds, list(labels))
        geometry = sh.from_wkb(wkb[selected])
        transform = Transformer.from_crs(meta['crs'], 4326, always_xy=True)
        lon, lat = transform.transform(*sh.get_coordinates(geometry).T)
        for k, x, y, z in zip(kinds[selected], lon, lat, sh.get_z(geometry)):
            if np.isfinite(z):
                points[labels[k], x, y] = z
    if not points:
        raise ValueError('Missing CTR controls in */POI.shp')
    types, lon, lat = map(np.array, zip(*points))
    xy = (np.column_stack([lon, lat])-origin)*scale
    near = sh.dwithin(route, sh.points(xy), OUTER)
    sampled = np.full(len(xy), np.nan)
    for _, start, step, (dtm, _, _) in tiles:
        col, row = ((xy-start)/step-.5).T
        values = map_coordinates(dtm, [row, col], order=1, cval=np.nan)
        ok = near & np.isfinite(values)
        sampled[ok] = values[ok]
    diff = sampled-np.array(list(points.values()))
    with (dest/'controls.csv').open('w', newline='') as stream:
        writer = csv.writer(stream)
        writer.writerow(['kind','lon','lat','CTR','DTM','DTM_minus_CTR'])
        for i in np.flatnonzero(near):
            writer.writerow([types[i], lon[i], lat[i], points[types[i], lon[i], lat[i]], sampled[i], diff[i]])
    result = {}
    for kind in labels.values():
        candidate = near & (types == kind)
        errors = diff[candidate & np.isfinite(diff)]
        result[kind] = dict(stats(errors), candidates=int(candidate.sum()),
                            bias=round(float(np.median(errors)), 3) if len(errors) else None)
    return result


def compare(rows):
    return {key: stats([r[key] for r in rows]) for key in ('testMAE', 'flatMAE', 'priorMAE')}


def match(footprints, controls):
    """Match without looking at either height. Exclude ambiguous many-to-one joins."""
    pairs = []
    if not controls:
        return pairs
    for i, j in sh.STRtree(controls).query(footprints).T:
        g, other = footprints[i], controls[j]
        common = g.intersection(other).area
        iou = common / (g.area+other.area-common)
        if iou >= .6:
            pairs.append((i,j,iou))
    left = Counter(i for i,_,_ in pairs)
    right = Counter(j for _,j,_ in pairs)
    return [(i,j,v) for i,j,v in pairs if left[i] == right[j] == 1]


def external(rows, footprints, origin, reference):
    """Microsoft Global ML Building Footprints, validation only. These heights are predictions."""
    import gzip
    controls, heights = [], []
    scale = np.array([M_PER_DEG*np.cos(np.deg2rad(origin[1])), -M_PER_DEG])
    extent = sh.box(*sh.total_bounds(footprints)).buffer(100)
    with gzip.open(reference, 'rb') as stream:
        for line in stream:
            feature = json.loads(line)
            g = feature['geometry']
            if g['type'] != 'Polygon' or not sh.contains_xy(extent, *((np.array(g['coordinates'][0][0])-origin)*scale)):
                continue
            polygon = sh.Polygon((np.array(g['coordinates'][0])-origin)*scale,
                                    [(np.array(r)-origin)*scale for r in g['coordinates'][1:]])
            if polygon.is_valid and polygon.area > 0:
                controls.append(polygon)
                heights.append(feature['properties'].get('height'))
    differences, prior = [], []
    pairs = match(footprints, controls)
    for i,j,v in pairs:
        row = rows[i]
        row['iou'] = round(v, 3)
        if heights[j] is None or not np.isfinite(heights[j]) or heights[j] <= 0:
            continue
        row['externalHeight'] = round(heights[j], 3)
        if 'eaves' in row:
            row['deltaExternal'] = round(row['eaves']-heights[j], 3)
            differences.append(row['deltaExternal'])
            prior.append(row['prior']-heights[j])
    return dict(pairs=len(pairs), withHeight=sum('externalHeight' in r for r in rows),
                lidar=stats(differences), prior=stats(prior),
                bias=round(float(np.median(differences)),3) if differences else None,
                sha256=hashlib.sha256(reference.read_bytes()).hexdigest())


def audit(dest, folder, reference, previous=None):
    raw = (dest/'scenery-first-five.json').read_bytes()
    data = json.loads(raw)
    route = sh.LineString(np.array(data['route'])[:, 1:])
    houses = data['scenery']['houses']
    metrics = json.loads((dest/'review/streets.json').read_text())
    if data['scenery']['summary'] != metrics['scenery']:
        raise ValueError('Render the current preview first')
    skipped = set(metrics['skippedHouses'])
    rows, footprints = [], []
    for i, h in enumerate(houses):
        outer, *holes = [np.array(r)[:, :2] for r in h['rings']]
        polygon = sh.Polygon(outer, holes)
        footprints.append(polygon)
        rows.append(dict(index=i, id=h['id'], rendered=i not in skipped, area=round(polygon.area, 2),
                         distance=round(route.distance(polygon), 2), height=h['height'],
                         heightSource=h['heightSource'], form=h['form'], formSource=h['formSource'], **h['survey']))
    control = external(rows, footprints, data['origin'], reference) if reference else None
    diagnostics = None
    ctr = spot_checks(folder, data['origin'], route, dest)
    if previous:
        from .roof_diagnostics import compare_previous
        diagnostics = compare_previous(dest,previous,folder,data,rows,footprints,control)
        details = [{key:r[key] for key in ('previousDelta','perimeterDelta','previousMAE','meshMAE') if key in r}
                   for r in rows]
        (dest/'differences.json').write_text(json.dumps(details,allow_nan=False))
    comparison = {r['index']: r['externalHeight'] for r in rows if 'externalHeight' in r}
    (dest/'comparison.json').write_text(json.dumps(comparison, allow_nan=False))
    with (dest/'buildings.csv').open('w', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(dict.fromkeys(k for r in rows for k in r)))
        writer.writeheader()
        writer.writerows(rows)
    tested = [r for r in rows if 'testMAE' in r]
    pitched = [r for r in tested if r['shape'] in ('gabled','cross','hipped')]
    drawn = [r for r in rows if r['rendered']]
    tags = json.loads((dest/'evidence.json').read_text())['checks']
    result = dict(external=control, sceneSHA256=hashlib.sha256(raw).hexdigest(),
                  archives={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(folder.glob('*.zip'))},
                  ctr=ctr,diagnostics=diagnostics,
                  support=Counter(r.get('reason','accepted') for r in rows),
                  drawn=len(drawn), heights=Counter(r['heightSource'] for r in drawn),
                  forms=Counter(r['formSource'] for r in drawn),
                  near={d: sum(r['distance'] < d for r in drawn) for d in (10,18,70)},
                  closest=min((r['distance'] for r in drawn), default=None),
                  reservedCells=sum(r['test'] for r in tested), all=compare(tested),
                  pitched=compare(pitched), wins=sum(r['testMAE'] < r['flatMAE'] for r in pitched),
                  byArea={k: compare([r for r in tested if a <= r['area'] < b])
                          for k,a,b in [('small',0,100),('medium',100,300),('large',300,np.inf)]},
                  byGrade={k: compare([r for r in tested if a <= r['slope'] < b])
                           for k,a,b in [('low',0,.15),('moderate',.15,.35),('steep',.35,np.inf)]},
                  osm=tags)
    (dest/'validation.json').write_text(json.dumps(result, indent=2, allow_nan=False))
    print(json.dumps({k:v for k,v in result.items() if k not in ('archives','osm','byArea','byGrade')},indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dest', required=True, type=Path)
    parser.add_argument('--lidar', required=True, type=Path)
    parser.add_argument('--reference', type=Path, help='Microsoft GeoJSONL gzip tile for independent comparison')
    parser.add_argument('--previous', type=Path, help='Frozen survey folder with unchanged inputs')
    args = parser.parse_args()
    audit(args.dest, args.lidar, args.reference, args.previous)
