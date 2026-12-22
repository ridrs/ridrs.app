# SPDX-License-Identifier: AGPL-3.0-or-later
"""A synthetic road on a terrace, written as the caches the application reads. Shared by the scenarios and the unit tests."""
from pathlib import Path
import tempfile
from unittest.mock import patch

import numpy as np
from pyproj import Transformer

LENGTH, STEP, SHELF = 2000., 5., 3.5
SPAIN, HESSE = "es_mdt05", "de_he_dgm1"


def _ramp(v, width):
    return np.clip(np.abs(v) - width, 0, None) * np.sign(v)


def calculate(grade, wander=0, gap=0, hump=0, axis=None, bridge=0, drop=0, dropLength=0, source="it_mase_dtm", terrace=True):
    """The profile of export.corrected_elevation along an eastbound road, the true road height and the method per station."""
    from rsm.pipeline import dem, demsrc, export, lidar, road_axis
    from rsm.pipeline import terrace as T
    s = np.arange(0., LENGTH + 1, STEP)
    mid = LENGTH / 2

    def height(x):
        z = 200 + grade * x / 100
        if hump:
            z = z + hump * np.exp(-((x - mid) / (gap / 4))**2)
        return z

    low = dropLength or bridge

    def ground(x, across):
        """Uphill bank on the left, a drop on the right. The laser may show a void or another level."""
        z = height(x) + 1.1 * _ramp(across, SHELF)
        if low:
            z = np.where(abs(x - mid) <= low / 2, z - drop, z)
        if gap:
            z = np.where(abs(x - mid) <= gap / 2, np.nan, z)
        return z

    lon0, lat0 = {SPAIN: (-3.7, 40.4), HESSE: (8.7, 50.8)}.get(source, (14.6, 40.6))
    epsg = demsrc.SOURCES[source].epsg if source in demsrc.SOURCES else 25833
    back = Transformer.from_crs(epsg, 4326, always_xy=True)
    x0, y0 = Transformer.from_crs(4326, epsg, always_xy=True).transform(lon0, lat0)
    # The road runs along local east, so a raster in degrees and one in metres show the same terrace.
    north = 111_195.
    east = north * np.cos(np.radians(lat0))
    side = wander * np.sin(s / 90)
    lat, lon = lat0 + side / north, lon0 + s / east

    with tempfile.TemporaryDirectory() as folder:
        folder = Path(folder)
        (folder / source).mkdir()
        if source == lidar.NAME:
            px, py = 2 / east, 2 / north
            cols, rows = int((LENGTH + 200) / 2), 60
            west, top = lon0 - 100 / east, lat0 + 60 / north
            gx = -100 + 2 * (np.arange(cols) + .5)
            gy = 60 - 2 * (np.arange(rows) + .5)
            z = ground(gx[None, :], gy[:, None])
            np.savez(folder / source / "tiles.npz", bounds=[[west, top - rows * py, west + cols * px, top, px, py]], tile0=z)
        else:
            src = demsrc.SOURCES[source]
            for key in src.blocks(lon, lat):
                a, b, c, d = src.bbox(key)
                xs, ys = np.arange(a - 2.5, c + 5, src.res_m), np.arange(d + 2.5, b - 5, -src.res_m)
                lo, la = back.transform(*np.meshgrid(xs, ys))
                z = ground((lo - lon0) * east, (la - lat0) * north)
                z = np.rint(z) if source == SPAIN else z
                np.savez(src.path(folder, key), z=z.astype(np.float32), x00=xs[0], y00=ys[0], res=src.res_m, epsg=src.epsg)
        if axis is not None:
            (folder / road_axis.NAME).mkdir()
            to = Transformer.from_crs(4326, 25833, always_xy=True)
            xy = np.column_stack(to.transform(lon0 + s / east, np.full_like(s, lat0)))
            line = np.column_stack((xy, height(s) + axis))
            np.savez(folder / road_axis.NAME / "roads.npz", edges=np.stack((line[:-1], line[1:]), axis=1), kind=np.ones(len(s) - 1, int))
        no = np.zeros(len(s), bool)
        deck = abs(s - mid) <= bridge / 2 if bridge else no
        diag = {}

        def surface(self, la, lo, **_):
            return ground_surface((np.asarray(lo) - lon0) * east, (np.asarray(la) - lat0) * north)

        def ground_surface(x, across):
            # A coarse surface model leans with the slope and wanders by a few metres.
            return height(x) + .8 * across + 3 * np.sin(x / 130)

        with patch.object(dem.Dem, "sample", surface), patch.object(T, "ENABLED", terrace):
            z, _, st = export.corrected_elevation(folder, lat, lon, s, no, deck, diag=diag)
            export.elevation_diag(diag, z, st)
    methods = diag.get("evidence", {}).get("method", np.full(len(s), "terrain"))
    return dict(z=z.tolist(), truth=height(s).tolist(), methods=list(map(str, methods)),
                inside=(abs(s - mid) <= gap / 2).tolist() if gap else [False] * len(s), used=st["sources_used"])
