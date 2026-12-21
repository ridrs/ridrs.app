# SPDX-License-Identifier: AGPL-3.0-or-later
"""Offline conversion for the five-minute world preview. No GDAL dependency in the sidecar."""
import json

import cv2
import numpy as np
import osmium
from pyproj import Transformer
import shapely as sh

from rsm.pipeline.common import file_sig, sha


def mapped(path, bounds, cache):
    """Keep complete polygons and their interiors. Cache only the small geographic extract."""
    file = cache / ('map-' + sha('scenery1', file_sig(path), list(bounds)) + '.json')
    if not file.exists():
        frame = sh.box(*bounds)
        factory = osmium.geom.WKBFactory()
        index = 'sparse_file_array' if path.stat().st_size > 600_000_000 else 'flex_mem'
        features = []
        keys = ('natural', 'landuse', 'leisure', 'building', 'highway', 'railway', 'waterway')
        stream = osmium.FileProcessor(path).with_locations(index).with_areas().with_filter(osmium.filter.KeyFilter(*keys))
        for obj in stream:
            try:
                if obj.is_area():
                    geom = sh.from_wkb(factory.create_multipolygon(obj))
                    key = ('w' if obj.from_way() else 'r') + str(obj.orig_id())
                elif obj.is_way() and any(k in obj.tags for k in ('highway', 'railway', 'waterway')):
                    if obj.tags.get('tunnel') == 'yes':
                        continue
                    geom = sh.from_wkb(factory.create_linestring(obj))
                    key = 'w' + str(obj.id)
                else:
                    continue
            except (RuntimeError, osmium.InvalidLocationError):
                continue
            if geom.intersects(frame) and geom.is_valid:
                features.append((key, dict(obj.tags), sh.to_wkb(geom, hex=True)))
        file.write_text(json.dumps(features))
    return [(key, tags, sh.from_wkb(wkb)) for key, tags, wkb in json.loads(file.read_text())]


def municipal(archive, local):
    """Read the regional survey's actual crop codes, including linear plantings."""
    from pyogrio.raw import read
    transform = Transformer.from_crs(25833, 4326, always_xy=True)
    def layer(name):
        info, _, wkb, fields = read(f'/vsizip/{archive.resolve()}/DBT/{name}')
        if wkb is None:
            return [], fields
        if info['crs'] != 'EPSG:25833':
            raise ValueError(f'Unexpected DBGT coordinates in {name}')
        return local(sh.transform(sh.from_wkb(wkb), transform.transform, interleaved=False)), fields

    crops = dict(zip(*layer('CL_AGR.dbf')[1][:2]))
    for name, kind in [('BOSCO', 'wood'), ('CL_AGR_CL_AGR_SUP', 'field'), ('CL_AGR_CL_AGR_FIL', 'row'),
                       ('EDIFC_CR_EDF_IS', 'house'), ('AC_VEI_AC_VEI_SUP_SR', 'street')]:
        geo, fields = layer(name + '.shp')
        for g, ref in zip(geo, fields[0]):
            if g is None or g.is_empty or not g.is_valid:
                continue
            use = kind
            if kind in ('field', 'row'):
                use = {'01': 'vine', '02': 'orchard', '03': 'citrus', '04': 'olive',
                       '05': 'grass'}.get(crops.get(ref), 'field')
                if kind == 'row':
                    g = g.buffer(2)
            yield use, g, f'{archive.stem}/{ref}'


def satellite(path, frame, bands):
    """Read a bounded north-up EPSG:4326 window, preserving the original pixel footprint."""
    import rasterio
    from rasterio.windows import from_bounds
    with rasterio.open(path) as src:
        t = src.transform
        if (src.crs.to_epsg() != 4326 or t.a <= 0 or t.e >= 0 or t.b or t.d or
                src.count != bands or abs(t.a * 12000 - 1) > .001 or abs(t.e * 12000 + 1) > .001):
            raise ValueError('Expected ESA WorldCover v200 10 m data')
        window = from_bounds(*frame, transform=t).round_offsets().round_lengths()
        image = src.read(window=window, boundless=True, fill_value=0)
        return image, src.window_transform(window)


def facade_palette(video, blocks):
    """Cityscapes building interiors on the preview clock. One swatch per second at most."""
    masks = {}
    for path in sorted(blocks.glob('*.npz')):
        with np.load(path) as b:
            for t, mask in zip(b['pts'], b['masks']):
                if 0 <= t < 300 and abs(t - round(t)) < .05:
                    masks[round(t)] = mask
    cap = cv2.VideoCapture(str(video))
    samples = []
    try:
        for second, labels in sorted(masks.items()):
            interior = cv2.erode((labels == 2).astype('uint8'), np.ones((9, 9), 'uint8'))
            if interior.sum() < 500:
                continue
            cap.set(cv2.CAP_PROP_POS_MSEC, second * 1000)
            ok, frame = cap.read()
            if not ok:
                continue
            h, w = labels.shape
            rgb = cv2.resize(frame, (w, h), interpolation=cv2.INTER_AREA)[:, :, ::-1].astype(float)
            # Ignore dark openings, clipped highlights, vegetation and high contrast edges.
            light = rgb.mean(axis=2)
            quiet = np.hypot(*np.gradient(light)) < 9
            valid = (interior > 0) & quiet & (light > 115) & (light < 240) & (np.ptp(rgb, axis=2) < 100)
            if valid.sum() >= 250:
                samples.append((second, np.median(rgb[valid], axis=0).astype(int).tolist()))
    finally:
        cap.release()
    if len(samples) < 5:
        raise ValueError('Insufficient facade samples. Check video and Cityscapes masks.')
    return samples
