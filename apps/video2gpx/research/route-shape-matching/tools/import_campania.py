# SPDX-License-Identifier: AGPL-3.0-or-later
"""Build a local axis cache from municipal DBT_5K.zip files. Only this offline importer needs pyogrio."""
import argparse
from pathlib import Path
from tempfile import TemporaryDirectory
import zipfile

import numpy as np
from pyogrio.raw import read
import shapely as sh


def segments(archive):
    # The Napoli archives use backslashes. Copy only the named layer to fixed filenames.
    layer = "EL_STR_EL_STR_TRA_SG"
    with TemporaryDirectory() as work, zipfile.ZipFile(archive) as src:
        names = {p.replace("\\", "/").split("/")[-1].upper(): p for p in src.namelist()}
        for ext in ("shp", "shx", "dbf", "prj"):
            name = f"{layer}.{ext}"
            (Path(work) / name).write_bytes(src.read(names[name.upper()]))
        meta, _, geometry, fields = read(Path(work) / f"{layer}.shp", columns=["EL_STR_SED"])
    if meta["crs"] != "EPSG:25833" or not meta["geometry_type"].endswith(" Z"):
        raise ValueError(f"{archive}: expected ETRS89 / UTM 33N road axes with elevations")
    parts, rows = sh.get_parts(sh.from_wkb(geometry), return_index=True)
    xyz, part = sh.get_coordinates(parts, include_z=True, return_index=True)
    edges = np.stack((xyz[:-1], xyz[1:]), axis=1)
    kind = fields[0][rows[part[:-1]]]
    valid = (part[:-1] == part[1:]) & np.isin(kind, ["01", "02", "03"])
    return edges[valid], kind[valid].astype(np.uint8)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dem-dir", type=Path, required=True)
    parser.add_argument("archives", type=Path, nargs="+")
    args = parser.parse_args()
    pairs = [segments(f) for f in sorted(args.archives)]
    edges, kind = (np.concatenate(a) for a in zip(*pairs))
    if not len(edges):
        raise ValueError("No classified road segments")
    folder = args.dem_dir / "it_campania_dbgt"
    folder.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=folder) as temp:
        file = Path(temp) / "roads.npz"
        np.savez_compressed(file, edges=edges, kind=kind)
        file.replace(folder / file.name)
    print(f"{len(edges)} segments from {len(pairs)} archives in {folder}")


if __name__ == "__main__":
    main()
