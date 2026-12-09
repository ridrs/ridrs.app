# SPDX-License-Identifier: AGPL-3.0-or-later
extends RefCounted
## The terrain around a route (ADR 0163, docs/formats/ridrs-route-terrain-v1.md), as @ridrs/road-view's
## terrain.ts and terrain-lod.ts: Terrain-RGB tiles of Web Mercator in one PMTiles file, a tile read
## when it is needed; a height from the finest tile loaded that covers the place; pieces of the tile
## grid split while the eye is nearer than SPLIT times their size, each a GRID × GRID grid with skirts.

const PMTiles = preload("res://pmtiles.gd")
const Road = preload("res://road.gd")
const RouteTrack = preload("res://track.gd")

const TILE := 256
const GRID := 32
const SPLIT := 2.0
const FINEST := 18
const REACH := 30000.0
const SKIRT := 10.0
const SKIRT_SHARE := 0.1

var file: PMTiles
## The zooms the file has tiles of, finest first.
var zooms: Array[int] = []
var tunnels: Array = []
var bridges: Array = []
var credits: Array[String] = []
## The heights of tiles loaded (PackedFloat32Array, rows from the north); null where the file has none.
var _tiles := {}


## Opens a terrain file; false if it is none of version 1.
func open(path: String) -> bool:
	var tiles := PMTiles.new()
	if not tiles.open(path):
		return false
	var meta := tiles.metadata()
	if meta.get("format") != "ridrs-route-terrain" or int(meta.get("version", 0)) != 1 or meta.get("zooms", []).is_empty():
		push_error("ridrs route: %s is not a ridrs route terrain of version 1" % path)
		return false
	var terrain := self
	terrain.file = tiles
	for zoom in meta["zooms"]:
		terrain.zooms.append(int(zoom["zoom"]))
	terrain.zooms.sort()
	terrain.zooms.reverse()
	for stretch in meta.get("tunnels", []):
		terrain.tunnels.append([float(stretch[0]) * 1000, float(stretch[1]) * 1000])
	for stretch in meta.get("bridges", []):
		terrain.bridges.append([float(stretch[0]) * 1000, float(stretch[1]) * 1000])
	for source in meta.get("sources", []):
		var attribution := str(source.get("attribution", ""))
		if attribution != "" and not terrain.credits.has(attribution):
			terrain.credits.append(attribution)
	return true


static func tile_xy(latitude: float, longitude: float, z: int) -> Vector2:
	var n := float(1 << z)
	var phi := deg_to_rad(latitude)
	# Doubles until the end: a Vector2 holds them as 32-bit floats, enough for tile fractions.
	var fx := (longitude + 180.0) / 360.0 * n
	var fy := (1.0 - log(tan(phi) + 1.0 / cos(phi)) / PI) / 2.0 * n
	return Vector2(fx, fy)


static func _tile_xy64(latitude: float, longitude: float, z: int) -> PackedFloat64Array:
	var n := float(1 << z)
	var phi := deg_to_rad(latitude)
	return PackedFloat64Array([(longitude + 180.0) / 360.0 * n, (1.0 - log(tan(phi) + 1.0 / cos(phi)) / PI) / 2.0 * n])


static func latitude_of(y: float, z: int) -> float:
	return rad_to_deg(atan(sinh(PI * (1.0 - 2.0 * y / float(1 << z)))))


static func longitude_of(x: float, z: int) -> float:
	return x / float(1 << z) * 360.0 - 180.0


static func tile_size(z: int, latitude: float) -> float:
	return 2.0 * PI * RouteTrack.EARTH_RADIUS * cos(deg_to_rad(latitude)) / float(1 << z)


static func _key(z: int, x: int, y: int) -> Vector3i:
	return Vector3i(x, y, z)


## Whether a tile was tried: true loaded or known missing.
func tried(z: int, x: int, y: int) -> bool:
	return _tiles.has(_key(z, x, y))


## Whether a tile was loaded with heights.
func has_heights(z: int, x: int, y: int) -> bool:
	return _tiles.get(_key(z, x, y)) != null


## Loads a tile once; false where the file has none or it cannot be read.
func load_tile(z: int, x: int, y: int) -> bool:
	var key := _key(z, x, y)
	if _tiles.has(key):
		return _tiles[key] != null
	_tiles[key] = _decode(file.tile(z, x, y))
	return _tiles[key] != null


static func _decode(png: PackedByteArray) -> Variant:
	if png.is_empty():
		return null
	var image := Image.new()
	if image.load_png_from_buffer(png) != OK or image.get_width() != TILE or image.get_height() != TILE:
		return null
	image.convert(Image.FORMAT_RGB8)
	var data := image.get_data()
	var heights := PackedFloat32Array()
	heights.resize(TILE * TILE)
	for i in TILE * TILE:
		var at := i * 3
		heights[i] = -10000.0 + (data[at] * 65536 + data[at + 1] * 256 + data[at + 2]) * 0.1
	return heights


func _pixel(z: int, px: int, py: int) -> Variant:
	var tx := floori(px / float(TILE))
	var ty := floori(py / float(TILE))
	var heights = _tiles.get(_key(z, tx, ty))
	if heights == null:
		return null
	return heights[(py - ty * TILE) * TILE + (px - tx * TILE)]


## The height at a place from the finest loaded tile covering it (at most zoom `finest`), bilinear
## between pixel centres; across an edge into a tile not loaded the edge's pixel stands in. NAN where
## no tile is loaded.
func height_at(latitude: float, longitude: float, finest: int = 99) -> float:
	for z in zooms:
		if z > finest:
			continue
		var f := _tile_xy64(latitude, longitude, z)
		var tx := floori(f[0])
		var ty := floori(f[1])
		if _tiles.get(_key(z, tx, ty)) == null:
			continue
		var gx := f[0] * TILE - 0.5
		var gy := f[1] * TILE - 0.5
		var x0 := floori(gx)
		var y0 := floori(gy)
		var fx := gx - x0
		var fy := gy - y0
		var left := tx * TILE
		var north := ty * TILE
		var h := func(px: int, py: int) -> float:
			var found = _pixel(z, px, py)
			if found != null:
				return found
			return _pixel(z, clampi(px, left, left + TILE - 1), clampi(py, north, north + TILE - 1))
		var top: float = h.call(x0, y0) * (1 - fx) + h.call(x0 + 1, y0) * fx
		var bottom: float = h.call(x0, y0 + 1) * (1 - fx) + h.call(x0 + 1, y0 + 1) * fx
		return top * (1 - fy) + bottom * fy
	return NAN


## m from a place to the nearest point of a piece's square (0 inside).
static func distance_to(latitude: float, longitude: float, piece: Vector3i) -> float:
	var f := _tile_xy64(latitude, longitude, piece.z)
	var dx := maxf(maxf(piece.x - f[0], 0.0), f[0] - (piece.x + 1))
	var dy := maxf(maxf(piece.y - f[1], 0.0), f[1] - (piece.y + 1))
	return sqrt(dx * dx + dy * dy) * tile_size(piece.z, latitude)


static func ancestor(piece: Vector3i, z: int) -> Vector3i:
	var shift := 1 << (piece.z - z)
	return Vector3i(floori(piece.x / float(shift)), floori(piece.y / float(shift)), z)


## The coarsest tiles of the file within REACH of the eye.
func roots(latitude: float, longitude: float) -> Array[Vector3i]:
	var z: int = zooms[-1]
	var size := tile_size(z, latitude)
	var reach := ceili(REACH / size) + 1
	var f := _tile_xy64(latitude, longitude, z)
	var out: Array[Vector3i] = []
	for dx in range(-reach, reach + 1):
		for dy in range(-reach, reach + 1):
			var piece := Vector3i(floori(f[0]) + dx, floori(f[1]) + dy, z)
			if distance_to(latitude, longitude, piece) <= REACH:
				out.append(piece)
	return out


## The pieces to draw for the eye, among the roots loaded.
func select_pieces(latitude: float, longitude: float) -> Array[Vector3i]:
	var out: Array[Vector3i] = []
	var stack: Array[Vector3i] = []
	for root in roots(latitude, longitude):
		if has_heights(root.z, root.x, root.y):
			stack.append(root)
	# Depth first in the order the road view visits them: a piece's quarters before the next root.
	stack.reverse()
	while not stack.is_empty():
		var piece: Vector3i = stack.pop_back()
		var near := distance_to(latitude, longitude, piece) < SPLIT * tile_size(piece.z, latitude)
		if piece.z < FINEST and near:
			var children: Array[Vector3i] = []
			for d in [Vector2i(0, 0), Vector2i(1, 0), Vector2i(0, 1), Vector2i(1, 1)]:
				var child := Vector3i(piece.x * 2 + d.x, piece.y * 2 + d.y, piece.z + 1)
				if distance_to(latitude, longitude, child) <= REACH:
					children.append(child)
			children.reverse()
			stack.append_array(children)
		else:
			out.append(piece)
	return out


## The tile a piece takes its heights from: the finest zoom at most the piece's whose tile is
## loaded; `wanted` gets the finer tiles not yet tried. Vector3i(-1, -1, -1) for none.
func data_of(piece: Vector3i, wanted: Array) -> Vector3i:
	for z in zooms:
		if z > piece.z:
			continue
		var tile := ancestor(piece, z)
		if not tried(tile.z, tile.x, tile.y):
			wanted.append(tile)
		elif has_heights(tile.z, tile.x, tile.y):
			return tile
	return Vector3i(-1, -1, -1)


## A piece's mesh in the frame of its centre at sea level: [mesh, centre latitude, centre longitude].
func piece_mesh(key: Vector3i, data: Vector3i) -> Array:
	var n := GRID
	var latitudes := PackedFloat64Array()
	var longitudes := PackedFloat64Array()
	for i in n + 1:
		latitudes.append(latitude_of(key.y + float(i) / n, key.z))
		longitudes.append(longitude_of(key.x + float(i) / n, key.z))
	var centre := Road.Origin.new(latitude_of(key.y + 0.5, key.z), longitude_of(key.x + 0.5, key.z), 0.0)
	var points := PackedVector3Array()
	for row in n + 1:
		for col in n + 1:
			var height := height_at(latitudes[row], longitudes[col], data.z)
			points.append(Road.to_local(centre, latitudes[row], longitudes[col], 0.0 if is_nan(height) else height))
	var size := tile_size(key.z, centre.latitude)
	var skirt := maxf(SKIRT, size * SKIRT_SHARE)
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var point := func(row: int, col: int) -> Vector3:
		return points[row * (n + 1) + col]
	for row in n + 1:
		for col in n + 1:
			var east: Vector3 = point.call(row, mini(n, col + 1))
			var west: Vector3 = point.call(row, maxi(0, col - 1))
			var south: Vector3 = point.call(mini(n, row + 1), col)
			var north: Vector3 = point.call(maxi(0, row - 1), col)
			var normal := (south - north).cross(east - west).normalized()
			if normal == Vector3.ZERO:
				normal = Vector3.UP
			vertices.append(point.call(row, col))
			normals.append(normal)
	for edge in _skirt_edge():
		var p: Vector3 = point.call(edge.x, edge.y)
		vertices.append(Vector3(p.x, p.y - skirt, p.z))
		normals.append(normals[edge.x * (n + 1) + edge.y])
	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = vertices
	arrays[Mesh.ARRAY_NORMAL] = normals
	arrays[Mesh.ARRAY_INDEX] = _indices()
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return [mesh, centre.latitude, centre.longitude]


static var _edge: Array[Vector2i] = []
static var _index := PackedInt32Array()


## The grid points along the edges, as the skirts take them: north, east, south, west, [row, col].
static func _skirt_edge() -> Array[Vector2i]:
	if _edge.is_empty():
		var n := GRID
		for i in n + 1:
			_edge.append(Vector2i(0, i))
		for i in n + 1:
			_edge.append(Vector2i(i, n))
		for i in n + 1:
			_edge.append(Vector2i(n, n - i))
		for i in n + 1:
			_edge.append(Vector2i(n - i, 0))
	return _edge


static func _indices() -> PackedInt32Array:
	if not _index.is_empty():
		return _index
	var n := GRID
	var v := func(row: int, col: int) -> int:
		return row * (n + 1) + col
	for row in n:
		for col in n:
			_index.append_array([v.call(row, col), v.call(row + 1, col), v.call(row, col + 1)])
			_index.append_array([v.call(row, col + 1), v.call(row + 1, col), v.call(row + 1, col + 1)])
	var base := (n + 1) * (n + 1)
	var edge := _skirt_edge()
	for side in 4:
		for i in n:
			var k := side * (n + 1) + i
			var a: int = v.call(edge[k].x, edge[k].y)
			var b: int = v.call(edge[k + 1].x, edge[k + 1].y)
			_index.append_array([a, base + k, b, b, base + k, base + k + 1])
			_index.append_array([a, b, base + k, b, base + k + 1, base + k])
	return _index
