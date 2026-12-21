# SPDX-License-Identifier: AGPL-3.0-or-later
"""PST roof observations. Fit absolute roof levels, then subtract a single local ground datum."""
from contextlib import ExitStack
from zipfile import ZipFile

import numpy as np
import shapely as sh


from .roof_facets import axes, decompose, Faces


def planes(poly, xy):
    """Same ridge and slope breaks as the clipped roof geometry, in metres from the eaves."""
    centre, frame = axes(poly)
    length, width = np.linalg.norm(frame, axis=1)
    x, z = ((xy-centre) @ np.linalg.inv(frame)).T
    ends, sides = (.5-abs(x))*length, (.5-abs(z))*width
    return [('flat', np.zeros(len(x)), 0.), ('gabled', sides, width/2),
            ('cross', ends, length/2), ('hipped', np.minimum(ends, sides), width/2)]


def robust_line(t, y):
    """Bound the influence of a chimney or an isolated return from a neighbouring crown."""
    a = np.column_stack((np.ones(len(t)), t))
    weights = np.ones(len(t))
    for _ in range(5):
        h, slope = np.linalg.lstsq(a*weights[:, None], y*weights, rcond=None)[0]
        weights = np.sqrt(.32 / np.maximum(.32, abs(y-h-slope*t)))
    return h, slope


def fit(poly, xy, ground, first, last, hold, prior=None, parts=None, allow_split=True):
    # The test blocks never decide acceptance, shape or parameters. First/last are correlated.
    available = np.isfinite(ground+first+last)
    stable = available & (abs(first-last) <= .8)
    train = stable & ~hold
    test = stable & hold
    n = int(train.sum())
    record = dict(train=n, test=int(test.sum()))
    if n < 8 or n < .62*(~hold).sum():
        return dict(record, reason='support')
    base = np.median(ground[train])
    y = (first+last)*.5
    observed = y[train]
    level = np.median(observed)
    if not 2.4 <= level-base <= 55 or np.mean(observed-ground[train] >= 1.8) < .75:
        return dict(record, reason='clearance')
    # Fit ground slope only for reporting. It must not be subtracted from the roof planes.
    xy0 = xy[train] - xy[train].mean(axis=0)
    gradient = np.linalg.lstsq(xy0, ground[train]-np.mean(ground[train]), rcond=None)[0]
    record['slope'] = round(float(np.linalg.norm(gradient)), 3)
    models = planes(poly, xy)
    residual = abs(observed-level)
    flat_loss = np.minimum(residual, 2).mean()
    choices = []
    # Large L-shaped and multi-wing buildings do not have a single rectangular ridge.
    simple = poly.area / poly.minimum_rotated_rectangle.area >= .82 and not poly.interiors
    if n >= 18 and simple:
        centre, frame = axes(poly)
        u, v = ((xy[train]-centre) @ np.linalg.inv(frame)).T
        for form, t, half in models[1:]:
            across = u if form == 'cross' else v
            if min(np.sum(across < -.12), np.sum(across > .12)) < 3:
                continue
            d = t[train]
            if half < 3 or np.ptp(d) < half*.42:
                continue
            if form == 'hipped':
                ends = models[2][1][train] < models[1][1][train]
                if min(np.sum(ends & (u < 0)), np.sum(ends & (u > 0))) < 2:
                    continue
            eaves, grade = robust_line(d, observed)
            rise = grade*half
            error = abs(observed-eaves-grade*d)
            loss = np.minimum(error, 2).mean()
            if (.13 <= grade <= 1.05 and .9 <= rise <= 6 and eaves-base >= 2.4
                    and loss < .68*flat_loss and loss < flat_loss-.12 and np.percentile(error, 80) <= .72):
                choices.append((loss, form, eaves, rise, grade*t))
    choices.sort(key=lambda c: c[0])
    shape, rise, prediction = None, 0., np.full(len(xy), level)
    if choices and (len(choices) == 1 or choices[1][0] > choices[0][0]+.045):
        _, shape, level, rise, relief = choices[0]
        prediction = level + relief
    elif n >= 16 and np.percentile(residual, 90) <= .48 and flat_loss < .27:
        shape = 'flat'
    else:
        faces = decompose(poly,xy[train],observed) if allow_split else Faces()
        if faces:
            candidate = faces.predict(xy)
            clearance = candidate[train]-ground[train]
            error = abs(candidate[train]-observed)
            if (np.mean(clearance>=1.8)>=.85 and np.percentile(clearance,10)>1.2
                    and np.minimum(error,2).mean()<.7*flat_loss):
                prediction, shape = candidate, 'multi'
                record['facets'] = len(faces)
                if parts is not None:
                    parts.extend(faces)
        if shape is None and np.percentile(residual, 75) > 1.45:
            return dict(record, reason='scatter')
    # Unresolved form retains the median roof level, without asserting a measured flat roof.
    def rounded(v):
        return round(float(v), 3)
    record.update(shape=shape, eaves=rounded(level-base), rise=rounded(rise), datum=rounded(base),
                  trainMAE=rounded(np.mean(abs(prediction[train]-observed))))
    if prior is not None:
        record['prior'] = rounded(prior)
    if test.any():
        if prior is not None:
            record['priorMAE'] = rounded(np.mean(abs(base+prior-y[test])))
        record.update(testMAE=rounded(np.mean(abs(prediction[test]-y[test]))),
                      flatMAE=rounded(np.mean(abs(np.median(observed)-y[test]))))
    return record


def load(directory, origin, scale):
    """Read each matched triplet once. Check tile keys and grids. Keep missing pixels masked."""
    import rasterio
    layers = [('dtm', 'DTM'), ('dsm_first', 'DSMFirst'), ('dsm_last', 'DSMLast')]
    tiles = []
    with ExitStack() as stack:
        datasets = []
        for name, suffix in layers:
            archive = stack.enter_context(ZipFile(directory/(name+'_2x2.zip')))
            entries = {p.removesuffix('_'+suffix+'.tiff'): p for p in archive.namelist()
                       if p.endswith('_'+suffix+'.tiff')}
            if not entries or (datasets and entries.keys() != datasets[0][1].keys()):
                raise ValueError('PST tile mismatch')
            datasets.append((archive, entries))
        for key in sorted(datasets[0][1]):
            arrays = []
            for archive, entries in datasets:
                with rasterio.MemoryFile(archive.read(entries[key])) as buf, buf.open() as src:
                    t = src.transform
                    grid = t, src.shape
                    if (src.crs.to_epsg() != 4326 or t.a <= 0 or t.e >= 0 or t.b or t.d
                            or (arrays and grid != previous)):
                        raise ValueError('PST grid mismatch in '+key)
                    previous = grid
                    arrays.append(src.read(1, masked=True).astype('f4').filled(np.nan))
            start = (np.array([t.c, t.f])-origin)*scale
            step = np.array([t.a, t.e])*scale
            bounds = sh.box(*start, *(start+step*np.array(arrays[0].shape[::-1])))
            tiles.append((bounds, start, step, arrays))
    return tiles


def samples(tiles, poly):
    """Keep pixel centres inside an eroded footprint."""
    points = []
    inner = poly.buffer(-1.25)
    if inner.is_empty:
        return None
    for bounds, start, step, arrays in tiles:
        if not bounds.intersects(inner):
            continue
        limits = np.array(inner.bounds).reshape(2, 2)
        (a,b), (c,d) = np.clip(np.ceil((limits-start)/step-.5).astype(int), 0, arrays[0].shape[::-1])
        row, col = np.mgrid[b:d, a:c]
        x, z = start[:, None, None] + step[:, None, None]*(np.array([col,row])+.5)
        inside = sh.contains_xy(inner, x, z)
        points.append(np.column_stack([x[inside], z[inside], *(m[row[inside],col[inside]] for m in arrays)]))
    return np.concatenate(points) if points else np.empty((0,5))


def measure(tiles, poly, prior=None, profile=None, parts=None, allow_split=True):
    """Leave every fifth four-metre block out. Optionally export a profile for the inspector."""
    points = samples(tiles, poly)
    if points is None:
        return dict(reason='narrow')
    if not len(points):
        return dict(train=0, test=0, reason='support')
    x, z, ground, first, last = points.T
    hold = (np.floor(x/4)+2*np.floor(z/4)) % 5 == 0
    xy = points[:, :2]
    faces = Faces()
    result = fit(poly, xy, ground, first, last, hold, prior, faces, allow_split)
    if parts is not None:
        parts.extend(faces)
    if profile is not None and 'datum' in result:
        centre, frame = axes(poly)
        axis = frame[0 if result['shape'] == 'cross' else 1]
        distance = (xy-centre) @ axis / np.linalg.norm(axis)
        predicted = np.full(len(points), result['eaves'])
        for shape, t, half in planes(poly, xy)[1:]:
            if shape == result['shape']:
                predicted += result['rise']*t/half
        if faces:
            predicted = faces.predict(xy)-result['datum']
        valid = np.isfinite(ground+first+last) & (abs(first-last) <= .8)
        chart = np.column_stack([distance, ground-result['datum'], (first+last)*.5-result['datum'],
                                 predicted, hold, xy])
        profile.extend(chart[valid].round(2).tolist())
    return result
