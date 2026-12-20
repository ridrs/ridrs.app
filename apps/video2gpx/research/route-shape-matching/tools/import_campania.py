# SPDX-License-Identifier: AGPL-3.0-or-later
"""Build optional offline caches. Only conversion needs pyogrio and (for DTM archives) rasterio."""
import argparse
from pathlib import Path
from tempfile import TemporaryDirectory
import zipfile

import numpy as np
from pyogrio.raw import read
import shapely as sh


OBJECTS = {
    "walls": ("MU_SOS_MSOS_SUP_L", "MU_DIV_MU_DIV_SUP_L"),
    "banks": ("SCARPT_SCARPT_SUP_L",),
    "buildings": ("EDIFC_CR_EDF_IS",),
    "trees": ("ALBERO",),
}


def layers(archive, objects_only=False):
    # Some archives use backslashes. Copy only the named layers to fixed filenames.
    with TemporaryDirectory() as work, zipfile.ZipFile(archive) as src:
        names = {p.replace("\\", "/").split("/")[-1].upper(): p for p in src.namelist()}

        def load(layer, columns=()):
            if layer + ".SHP" not in names:
                return np.empty(0, object), [np.empty(0, object) for _ in columns]
            for ext in ("shp", "shx", "dbf", "prj"):
                name = f"{layer}.{ext}"
                (Path(work) / name).write_bytes(src.read(names[name.upper()]))
            meta, _, geometry, fields = read(Path(work) / f"{layer}.shp", columns=list(columns))
            if meta["crs"] != "EPSG:25833":
                raise ValueError(f"{archive}: expected ETRS89 / UTM 33N")
            return sh.from_wkb(geometry), fields

        result = {}
        for key, names_for_kind in OBJECTS.items():
            features = np.concatenate([load(layer)[0] for layer in names_for_kind])
            result[key] = sh.to_wkb(features[~sh.is_missing(features) & ~sh.is_empty(features)], hex=True)
        if objects_only:
            return result
        road, (codes,) = load("EL_STR_EL_STR_TRA_SG", ["EL_STR_SED"])
        if not len(road) or not sh.has_z(road).any():
            raise ValueError(f"{archive}: no 3D road axes")
        parts, rows = sh.get_parts(road, return_index=True)
        xyz, part = sh.get_coordinates(parts, include_z=True, return_index=True)
        edges = np.stack((xyz[:-1], xyz[1:]), axis=1)
        kind = codes[rows[part[:-1]]]
        valid = (part[:-1] == part[1:]) & np.isin(kind, ["01", "02", "03"])
        rail, (code,) = load("EL_FER_EL_FER_TRA_SG", ["EL_FER_SED"])
        points, (height,) = load("PT_QUO", ["PT_QUO_Q"])
        marks = np.column_stack((sh.get_x(points), sh.get_y(points), height.astype(float)))
        result.update(edges=edges[valid], kind=kind[valid].astype(np.uint8), marks=marks)
        # AC_VEI zones distinguish ordinary carriageways from intersections and parking.
        # AR_STR is the wider road reserve used by the elevation checks.
        pavement, (zones,) = load("AC_VEI_AC_VEI_SUP_SR", ["AC_VEI_ZON"])
        result["carriageways"] = sh.to_wkb(sh.force_2d(pavement[np.isin(zones, ["01", "0101"]) & sh.is_valid(pavement)]), hex=True)
        for key, geo in [('rail', rail[code == "02"]), ('deck', load("PONTE")[0]),
                         ('tube', load("GALLER")[0]), ('surface', load("AR_STR_AR_STR_SUP_SR")[0])]:
            # Concatenated hex avoids object arrays and padding each entry to the largest polygon.
            result[key] = sh.to_wkb(geo[~sh.is_missing(geo)], hex=True)
        return result


def install(folder, name, arrays):
    folder.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=folder) as temp:
        file = Path(temp) / name
        np.savez_compressed(file, **arrays)
        file.replace(folder / file.name)


def raster(archives, directory):
    import rasterio
    tiles, bounds = {}, []
    for archive in sorted(archives):
        with zipfile.ZipFile(archive) as src:
            for name in sorted(src.namelist()):
                if not name.lower().endswith((".tif", ".tiff")):
                    continue
                with rasterio.MemoryFile(src.read(name)) as mem, mem.open() as tile:
                    t = tile.transform
                    if tile.crs.to_epsg() != 4326 or t.a <= 0 or t.e >= 0 or t.b or t.d:
                        raise ValueError(f"{name}: expected north-up EPSG:4326 DTM")
                    data = tile.read(1, masked=True).astype('f4').filled(np.nan)
                    data[abs(data) > 2500] = np.nan
                    tiles[f"tile{len(bounds)}"] = data
                    bounds.append([*tile.bounds, t.a, -t.e])
    if not tiles:
        raise ValueError("No GeoTIFFs in the supplied archives")
    install(directory / "it_mase_dtm", "tiles.npz", dict(bounds=np.array(bounds), **tiles))
    print(f"{len(tiles)} DTM tiles")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dem-dir", type=Path, required=True)
    parser.add_argument("archives", type=Path, nargs="*")
    parser.add_argument("--lidar", type=Path, nargs="+")
    parser.add_argument("--objects-only", action="store_true", help="Update only the roadside objects cache")
    args = parser.parse_args()
    if args.objects_only and (not args.archives or args.lidar):
        parser.error("--objects-only requires municipal archives without --lidar")
    if not args.archives and not args.lidar:
        parser.error("Supply municipal archives or --lidar")
    if args.archives:
        groups = [layers(f, args.objects_only) for f in sorted(args.archives)]
        arrays = {key: np.concatenate([g[key] for g in groups]) for key in groups[0]}
        objects = {key: np.frombuffer("\n".join(arrays.pop(key)).encode("ascii"), np.uint8) for key in OBJECTS}
        if any(len(values) for values in objects.values()):
            install(args.dem_dir / "it_campania_dbgt", "objects.npz", objects)
            print(", ".join(f"{sum(len(group[key]) for group in groups)} {key}" for key in OBJECTS))
        elif args.objects_only:
            parser.error("No roadside objects in supplied archives")
        if args.objects_only:
            return
        carriageways = arrays.pop("carriageways")
        for key in ('rail', 'deck', 'tube', 'surface'):
            arrays[key] = np.frombuffer("\n".join(arrays[key]).encode("ascii"), np.uint8)
        if not len(arrays["edges"]):
            raise ValueError("No classified road segments")
        install(args.dem_dir / "it_campania_dbgt", "roads.npz", arrays)
        # Keep the new optional preview geometry outside the elevation cache hash.
        polygons = np.frombuffer("\n".join(carriageways).encode("ascii"), np.uint8)
        install(args.dem_dir / "it_campania_dbgt", "carriageways.npz", dict(polygons=polygons))
        print(f"{len(arrays['edges'])} road segments and {len(carriageways)} carriageways from {len(groups)} archives")
    if args.lidar:
        raster(args.lidar, args.dem_dir)


if __name__ == "__main__":
    main()
