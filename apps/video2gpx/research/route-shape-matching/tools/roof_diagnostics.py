# SPDX-License-Identifier: AGPL-3.0-or-later
"""Read back exported meshes. Compare a frozen cohort and alternative ground references."""
import csv
import hashlib
import json

import numpy as np
from scipy.ndimage import map_coordinates
import shapely as sh

from rsm.pipeline.routeterrain import M_PER_DEG
from .roof_survey import load, samples, fit


def triangles(h):
    return np.array(h['roof'])[np.reshape(h['triangles'],(-1,3))]


def interpolate(h,xy):
    """Independent barycentric readback of serialized triangles, in metres above model base."""
    z = np.full(len(xy),np.nan)
    for a,b,c in triangles(h):
        matrix = np.array([b-a,c-a])[:,:2]
        if abs(np.linalg.det(matrix))<1e-10:
            continue
        uv = (xy-a[:2])@np.linalg.inv(matrix)
        mask = (uv.min(axis=1)>=-1e-7) & (uv.sum(axis=1)<=1.0000001)
        z[mask] = h['height']+a[2]+uv[mask]@[b[2]-a[2],c[2]-a[2]]
    if np.isnan(z).any():
        raise ValueError('Uncovered roof control')
    return z


def coverage(h, poly):
    faces = [sh.Polygon(t[:,:2]) for t in triangles(h)]
    union = sh.union_all(faces)
    difference = poly.symmetric_difference(union).area
    overlap = sum(f.area for f in faces)-union.area
    boundary = sh.union_all([sh.LineString(np.array(line)[:,:2]) for line in h['walls']])
    if (max(difference,overlap)>.002*poly.length or boundary.hausdorff_distance(poly.boundary)>.002
            or abs(boundary.length-poly.length)>.02):
        raise ValueError('Unexpected gap, overlap or wall in '+h['id'])
    return difference


def summary(values):
    if not len(values):
        return dict(n=0)
    return dict(n=len(values),median=round(float(np.median(values)),3),
                mae=round(float(np.mean(np.abs(values))),3))


def raster_values(tiles,xy):
    result = np.full((len(xy),3),np.nan)
    for _,start,step,layers in tiles:
        col,row = ((xy-start)/step-.5).T
        for i,layer in enumerate(layers):
            z = map_coordinates(layer,[row,col],order=1,cval=np.nan)
            ok = np.isfinite(z)
            result[ok,i] = z[ok]
    return result


def offsets(xy,difference):
    """Estimate the external offset using only buildings outside each 300 m square."""
    blocks = np.floor(xy/300)
    return np.array([np.median(difference[np.any(blocks!=b,axis=1)]) for b in blocks])


def calibration(cohort,polygons,original,tiles):
    if not cohort:
        return None
    xy = np.array([polygons[r['index']].centroid.coords[0] for r in cohort])
    count = len(np.unique(np.floor(xy/300),axis=0))
    if count<2:
        return None
    differences = np.array([r['previousDelta'] for r in cohort])
    correction = offsets(xy,differences)
    before, after = [], []
    for r,delta in zip(cohort,correction):
        r['blockOffset'] = round(float(delta),3)
        i = r['index']
        h = original[i]
        if h['heightSource']!='lidar' or not h['survey']['test']:
            continue
        p = samples(tiles,polygons[i])
        x,z,g,f,l = p.T
        hold = (np.floor(x/4)+2*np.floor(z/4))%5==0
        ok = hold & np.isfinite(g+f+l) & (abs(f-l)<=.8)
        error = interpolate(h,p[ok,:2])+h['survey']['datum']-(f[ok]+l[ok])*.5
        before.append(np.mean(abs(error)))
        after.append(np.mean(abs(error-delta)))
    return dict(blocks=count,externalAfter=summary(differences-correction),
                surfaceBefore=summary(before),surfaceAfter=summary(after))


def compare_previous(dest, previous, folder, data, rows, polygons, reference):
    raw = (previous/'scenery-first-five.json').read_bytes()
    baseline = json.loads(raw)
    audit = json.loads((previous/'validation.json').read_text())
    if (hashlib.sha256(raw).hexdigest()!=audit['sceneSHA256'] or baseline['route']!=data['route']
            or baseline['origin']!=data['origin'] or not reference
            or audit['external']['sha256']!=reference['sha256']):
        raise ValueError('Expected the same route, origin and external reference')
    for file,digest in audit['archives'].items():
        if hashlib.sha256((folder/file).read_bytes()).hexdigest()!=digest:
            raise ValueError('Changed survey '+file)
    scale = np.array([M_PER_DEG*np.cos(np.deg2rad(data['origin'][1])), -M_PER_DEG])
    tiles = load(folder,data['origin'],scale)
    original = baseline['scenery']['houses']
    current = data['scenery']['houses']
    if len(original)!=len(current):
        raise ValueError('Changed number of footprints')
    cohort, changes, rotations = [], [], []
    for old,h,r,poly in zip(original,current,rows,polygons):
        if old['id']!=h['id'] or old['rings']!=h['rings']:
            raise ValueError('Unmatched footprint '+h['id'])
        s = old['survey']
        if 'externalHeight' in r and 'eaves' in s:
            # One sample per metre around exterior, regardless of polygon digitisation density.
            edge = poly.exterior
            xy = sh.get_coordinates(sh.line_interpolate_point(edge,np.arange(0,edge.length,1.)))
            values = raster_values(tiles,xy)[:,0]
            levels = values[np.isfinite(values)]
            bias = s['eaves']-r['externalHeight']
            r['previousDelta'] = round(bias,3)
            if len(levels)>=.8*len(values):
                for label,p in [('lower',10),('perimeter',50),('upper',90)]:
                    r[label+'Delta'] = round(float(bias+s['datum']-np.percentile(levels,p)),3)
            cohort.append(r)
        # Repeat selection from scratch for each other test fold, across the full population.
        if r.get('train',0)+r.get('test',0)>=28:
            sample = samples(tiles,poly)
            x,z,ground,first,last = sample.T
            blocks = (np.floor(x/4)+2*np.floor(z/4))%5
            for fold in range(1,5):
                candidate = fit(poly,sample[:,:2],ground,first,last,blocks==fold)
                if candidate.get('shape')=='multi' and 'testMAE' in candidate:
                    rotations.append((r['index'],fold,candidate['facets'],candidate['test'],
                                      candidate['flatMAE'],candidate['testMAE']))
        if 'sections' not in h:
            continue
        r['areaMismatch'] = round(coverage(h,poly),5)
        points = samples(tiles,poly)
        x,z,ground,first,last = points.T
        valid = np.isfinite(ground+first+last) & (abs(first-last)<=.8)
        hold = valid & ((np.floor(x/4)+2*np.floor(z/4))%5==0)
        if hold.sum()!=r['test']:
            raise ValueError('Changed control population')
        if not hold.any():
            continue
        observed = ((first+last)/2)[hold]-r['datum']
        def error(model):
            return round(float(np.mean(abs(interpolate(model,points[hold,:2])-observed))),3)
        r['previousMAE'],r['meshMAE'] = error(old),error(h)
        r['previousSource'] = old['heightSource']
        changes.append(r)
    if len(cohort)!=audit['external']['lidar']['n']:
        raise ValueError('Unmatched height controls')
    paired = [r for r in cohort if 'perimeterDelta' in r]
    def group(group):
        return summary([r['previousDelta'] for r in group])
    def split(field,low,high):
        return [group([r for r in cohort if a<=r[field]<b]) for a,b in
                [(0,low),(low,high),(high,np.inf)]]
    with (dest/'controls.csv').open() as stream:
        spots = [r for r in csv.DictReader(stream) if r['kind']=='terrain']
    points = (np.array([[float(r['lon']),float(r['lat'])] for r in spots])-data['origin'])*scale
    dtm,first,last = raster_values(tiles,points).T
    stable = np.isfinite(dtm+first+last) & (abs(first-last)<=.8)
    def comparison(group):
        return dict(before=summary([r['previousMAE'] for r in group]),
                    after=summary([r['meshMAE'] for r in group]),
                    plane=summary([r['flatMAE'] for r in group]),
                    wins=sum(r['meshMAE']<r['previousMAE'] for r in group),
                    cells=sum(r['test'] for r in group))
    with (dest/'folds.csv').open('w',newline='') as stream:
        writer = csv.writer(stream)
        writer.writerow(['index','fold','facets','test','flatMAE','testMAE'])
        writer.writerows(rotations)
    repeated = dict(buildings=len(set(r[0] for r in rotations)),
                    cells=sum(r[3] for r in rotations), plane=summary([r[4] for r in rotations]),
                    model=summary([r[5] for r in rotations]), wins=sum(r[5]<r[4] for r in rotations))
    return dict(calibration=calibration(cohort,polygons,original,tiles),
                rotations=repeated, previousSHA256=audit['sceneSHA256'],fixed=group(cohort),
                grade=split('slope',.15,.35),area=split('area',100,300),overlap=split('iou',.7,.8),
                lowScatter=group([r for r in cohort if r['trainMAE']<.35]),
                ground={key:summary([r[key+'Delta'] for r in paired])
                        for key in ('previous','lower','perimeter','upper')},
                surfaceOnTerrain=summary(((first+last)*.5-dtm)[stable]),
                sections=sum(r['facets'] for r in rows if r['form']=='multi'),
                drawnSections=sum(r['facets'] for r in rows if r['form']=='multi' and r['rendered']),
                changed=comparison(changes),drawn=comparison([r for r in changes if r['rendered']]),
                previouslyMeasured=comparison([r for r in changes if r['previousSource']=='lidar']),
                previouslyEstimated=comparison([r for r in changes if r['previousSource']=='estimate']))
