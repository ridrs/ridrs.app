# SPDX-License-Identifier: AGPL-3.0-or-later
extends RefCounted

## The world along a route (ADR 0168, docs/formats/ridrs-route-world-v1.md): buildings and single
## trees as vector tiles (MVT) in one PMTiles file, as @ridrs/road-view's world.ts reads it. Each
## feature lies whole in the tile of its centre. Only drawn: the ride keeps its GPX.

const PMTiles = preload("res://pmtiles.gd")
const Road = preload("res://road.gd")
const RouteTerrain = preload("res://terrain.gd")

const PER_DEGREE := 111195.0
const ROOFS := ["gable", "hip", "flat"]
## The roof's pitch where the data has none: alpine houses' shallow roofs.
const PITCH := deg_to_rad(25.0)
## The share of a building's height its roof may take at most.
const ROOF_SHARE := 0.45
## The share of a tree's height below its crown: spruces keep their branches nearly to the ground.
const CROWN_BASE := 0.08

var layers: Array = []
var credits: Array[String] = []
var licence := ""
var _file := PMTiles.new()
var _tiles := {}


func open(path: String) -> bool:
	if not _file.open(path):
		return false
	var meta := _file.metadata()
	if meta.get("format", "") != "ridrs-route-world" or int(meta.get("version", 0)) != 1:
		push_error("ridrs route: %s is not a ridrs route world of version 1" % path)
		return false
	layers = meta.get("layers", [])
	licence = str(meta.get("licence", ""))
	for source in meta.get("sources", []):
		var credit := str(source.get("attribution", ""))
		if not credits.has(credit):
			credits.append(credit)
	return not layers.is_empty()


## The layer's features of tile (x, y) at its zoom: buildings {id, footprint (lat, lon pairs,
## counter-clockwise seen from above), height, roof}, trees {id, latitude, longitude, height,
## crown}; cached.
func features(layer: Dictionary, x: int, y: int) -> Array:
	var z := int(layer["zoom"])
	var key := Vector3i(x, y, z)
	if _tiles.has(key):
		return _tiles[key]
	var out: Array = []
	var bytes := _file.tile(z, x, y)
	if not bytes.is_empty():
		var decoded := decode_mvt(bytes)
		var found: Dictionary = decoded.get(layer["name"], {})
		var extent := float(found.get("extent", 4096))
		for feature in found.get("features", []):
			var props: Dictionary = feature["properties"]
			var geometry: Array = feature["geometry"]
			if geometry.is_empty():
				continue
			if layer["name"] == "buildings":
				var ring: PackedVector2Array = geometry[0]
				var footprint := PackedFloat64Array()
				var count := ring.size() - 1 if ring.size() > 1 else ring.size()
				for i in range(count - 1, -1, -1):
					footprint.append(RouteTerrain.latitude_of(y + ring[i].y / extent, z))
					footprint.append(RouteTerrain.longitude_of(x + ring[i].x / extent, z))
				var roof := str(props.get("roof", "gable"))
				out.append({"id": feature["id"], "footprint": footprint, "height": float(props.get("height", 0.0)),
					"roof": roof if ROOFS.has(roof) else "gable"})
			else:
				var p: Vector2 = geometry[0][0]
				out.append({"id": feature["id"], "latitude": RouteTerrain.latitude_of(y + p.y / extent, z),
					"longitude": RouteTerrain.longitude_of(x + p.x / extent, z),
					"height": float(props.get("height", 0.0)), "crown": float(props.get("crown", 1.0))})
	_tiles[key] = out
	return out


## The tiles of a layer that a square of `radius` m around the place touches.
static func tiles_within(latitude: float, longitude: float, radius: float, z: int) -> Array[Vector2i]:
	var span := radius / RouteTerrain.tile_size(z, latitude)
	var f := RouteTerrain.tile_xy(latitude, longitude, z)
	var out: Array[Vector2i] = []
	for x in range(floori(f.x - span), floori(f.x + span) + 1):
		for y in range(floori(f.y - span), floori(f.y + span) + 1):
			out.append(Vector2i(x, y))
	return out


## The buildings and trees whose centre lies within `radius` m of the place, as world.ts's around.
func around(latitude: float, longitude: float, radius: float) -> Dictionary:
	var buildings := {}
	var trees := {}
	for layer in layers:
		for tile in tiles_within(latitude, longitude, radius, int(layer["zoom"])):
			for f in features(layer, tile.x, tile.y):
				if layer["name"] == "buildings":
					var c := centre_of(f["footprint"])
					if distance(latitude, longitude, c[0], c[1]) <= radius:
						buildings[f["id"]] = f
				elif distance(latitude, longitude, f["latitude"], f["longitude"]) <= radius:
					trees[f["id"]] = f
	return {"buildings": buildings.values(), "trees": trees.values()}


static func distance(lat_a: float, lon_a: float, lat_b: float, lon_b: float) -> float:
	var k := cos(deg_to_rad(lat_a))
	var dx := (lon_b - lon_a) * k
	var dy := lat_b - lat_a
	return sqrt(dx * dx + dy * dy) * PER_DEGREE


## The mean of a footprint's corners, [latitude, longitude].
static func centre_of(footprint: PackedFloat64Array) -> PackedFloat64Array:
	var n := footprint.size() / 2
	var lat := 0.0
	var lon := 0.0
	for i in n:
		lat += footprint[2 * i]
		lon += footprint[2 * i + 1]
	return PackedFloat64Array([lat / n, lon / n])


## The lowest ground under a building's walls, at its corners and every 2 m along them, as
## world.ts's groundOf; NAN where the terrain has no height.
static func ground_of(terrain: RouteTerrain, footprint: PackedFloat64Array) -> float:
	# Degrees in 64-bit floats: a Vector2's 32 bits hold a latitude to some 0.4 m only.
	var lowest := INF
	var n := footprint.size() / 2
	for i in n:
		var j := (i + 1) % n
		var lat_a := footprint[2 * i]
		var lon_a := footprint[2 * i + 1]
		var lat_b := footprint[2 * j]
		var lon_b := footprint[2 * j + 1]
		var steps := maxi(1, ceili(distance(lat_a, lon_a, lat_b, lon_b) / 2.0))
		for k in steps:
			var t := float(k) / steps
			var h := terrain.height_at(lat_a + (lat_b - lat_a) * t, lon_a + (lon_b - lon_a) * t)
			if is_nan(h):
				return NAN
			lowest = minf(lowest, h)
	return lowest


# ------------------------------------------------------------------ meshes

## A building's walls and roof into `vertices`, `normals` and `colours`, in the frame of `centre`
## (sea level): its footprint as planar points (x east, z south), its ground and its height.
static func building_into(plan: PackedVector2Array, ground: float, height: float, roof: String, id: int,
		vertices: PackedVector3Array, normals: PackedVector3Array, colours: PackedColorArray) -> void:
	if plan.size() < 3:
		return
	# The axis: along the longest wall; the extents across and along it, about their middle.
	var axis := Vector2.RIGHT
	var longest := 0.0
	for i in plan.size():
		var e := plan[(i + 1) % plan.size()] - plan[i]
		if e.length() > longest:
			longest = e.length()
			axis = e.normalized()
	var across := Vector2(-axis.y, axis.x)
	var lo := Vector2(INF, INF)
	var hi := Vector2(-INF, -INF)
	for p in plan:
		var q := Vector2(p.dot(axis), p.dot(across))
		lo = lo.min(q)
		hi = hi.max(q)
	var mid := (lo + hi) / 2.0
	var half := (hi - lo) / 2.0
	var rise := 0.0
	if roof != "flat":
		rise = minf(half.y * tan(PITCH), height * ROOF_SHARE)
	var eaves := ground + height - rise
	var top := ground + height
	var hipped := roof == "hip"
	var roof_at := func(p: Vector2) -> float:
		if rise <= 0.0:
			return top
		var a := absf(p.dot(axis) - mid.x)
		var d := absf(p.dot(across) - mid.y)
		var slope := (half.y - d) / half.y
		if hipped:
			slope = minf(slope, (half.x - a) / half.y)
		return eaves + rise * clampf(slope, 0.0, 1.0)
	var hue := _hash(id)
	var wall := Color(0.86, 0.84, 0.79).lerp(Color(0.78, 0.70, 0.58), hue)
	var cover := Color(0.30, 0.29, 0.28).lerp(Color(0.42, 0.27, 0.20), _hash(id * 7 + 3))
	# Walls: from the ground up to the roof, each cut where the roof bends above it (its ridge, its
	# hips), so a gable's wall reaches the ridge.
	var c := axis * mid.x + across * mid.y
	var k := half.x - half.y
	for i in plan.size():
		var a := plan[i]
		var b := plan[(i + 1) % plan.size()]
		var e := b - a
		if e.length() < 0.01:
			continue
		var n := Vector3(e.y, 0.0, -e.x).normalized()
		var cuts := PackedFloat32Array([0.0, 1.0])
		if rise > 0.0:
			# Where along the wall u (along the axis) and v (across it) meet a bend: v = 0, and for a
			# hip |u| - |v| = k.
			var ua := (a - c).dot(axis)
			var ub := (b - c).dot(axis)
			var va := (a - c).dot(across)
			var vb := (b - c).dot(across)
			var bends := [[va, vb, 0.0]]
			if hipped:
				for su in [1.0, -1.0]:
					for sv in [1.0, -1.0]:
						bends.append([su * ua - sv * va, su * ub - sv * vb, k])
			for bend in bends:
				var f0: float = bend[0] - bend[2]
				var f1: float = bend[1] - bend[2]
				if f0 * f1 < 0.0:
					cuts.append(f0 / (f0 - f1))
			cuts.sort()
		for j in cuts.size() - 1:
			var p0 := a + e * cuts[j]
			var p1 := a + e * cuts[j + 1]
			if p0.distance_to(p1) < 0.001:
				continue
			var h0: float = roof_at.call(p0)
			var h1: float = roof_at.call(p1)
			_quad(vertices, normals, colours, Vector3(p0.x, ground, p0.y), Vector3(p1.x, ground, p1.y),
				Vector3(p1.x, h1, p1.y), Vector3(p0.x, h0, p0.y), n, wall)
	# Roof: its planes, each the footprint cut to the region where that plane is the roof. A hip's
	# hips run at 45° in plan from the ridge's ends, as both slopes share the pitch.
	var regions: Array = []
	if rise <= 0.0:
		regions.append(PackedVector2Array())
	else:
		var far := (half.x + half.y) * 4.0 + 10.0
		var at := func(u: float, v: float) -> Vector2:
			return c + axis * u + across * v
		if not hipped or half.x <= half.y:
			regions.append(PackedVector2Array([at.call(-far, 0.0), at.call(far, 0.0), at.call(far, far), at.call(-far, far)]))
			regions.append(PackedVector2Array([at.call(-far, 0.0), at.call(-far, -far), at.call(far, -far), at.call(far, 0.0)]))
		else:
			regions.append(PackedVector2Array([at.call(-k, 0.0), at.call(k, 0.0), at.call(k + far, far), at.call(-k - far, far)]))
			regions.append(PackedVector2Array([at.call(-k, 0.0), at.call(-k - far, -far), at.call(k + far, -far), at.call(k, 0.0)]))
			regions.append(PackedVector2Array([at.call(k, 0.0), at.call(k + far, -far), at.call(k + far, far)]))
			regions.append(PackedVector2Array([at.call(-k, 0.0), at.call(-k - far, far), at.call(-k - far, -far)]))
	for region: PackedVector2Array in regions:
		var parts: Array = [plan] if region.is_empty() else Geometry2D.intersect_polygons(plan, region)
		for part in parts:
			var poly: PackedVector2Array = part
			if Geometry2D.is_polygon_clockwise(poly):
				poly.reverse()
			var tris := Geometry2D.triangulate_polygon(poly)
			for t in range(0, tris.size(), 3):
				var p := [poly[tris[t]], poly[tris[t + 1]], poly[tris[t + 2]]]
				var q := []
				for v in p:
					q.append(Vector3(v.x, roof_at.call(v), v.y))
				var nn: Vector3 = (q[2] - q[0]).cross(q[1] - q[0]).normalized()
				if nn.y < 0.0:
					nn = -nn
					q = [q[0], q[2], q[1]]
				for v in [q[0], q[2], q[1]]:
					vertices.append(v)
					normals.append(nn)
					colours.append(cover)


static func _quad(vertices: PackedVector3Array, normals: PackedVector3Array, colours: PackedColorArray,
		a: Vector3, b: Vector3, c: Vector3, d: Vector3, n: Vector3, colour: Color) -> void:
	for v in [a, c, b, a, d, c]:
		vertices.append(v)
		normals.append(n)
		colours.append(colour)


static func _hash(n: int) -> float:
	return fposmod(sin(float(n % 100003) * 12.9898) * 43758.5453, 1.0)


## A tree of height 1 and crown radius 1: a trunk, and a cone of needles from CROWN_BASE of its
## height to its top, as a spruce's, which instances scale.
static func tree_mesh() -> ArrayMesh:
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var colours := PackedColorArray()
	var sides := 8
	var trunk := Color(0.30, 0.22, 0.15)
	var needles := Color(0.10, 0.20, 0.09)
	for i in sides:
		var a0 := TAU * i / sides
		var a1 := TAU * (i + 1) / sides
		var d0 := Vector3(cos(a0), 0.0, sin(a0))
		var d1 := Vector3(cos(a1), 0.0, sin(a1))
		# trunk: 0.08 of the crown's radius, a little into the crown
		_quad(vertices, normals, colours, d1 * 0.08, d0 * 0.08, d0 * 0.08 + Vector3.UP * (CROWN_BASE + 0.05),
			d1 * 0.08 + Vector3.UP * (CROWN_BASE + 0.05), (d0 + d1).normalized(), trunk)
		# crown
		var tip := Vector3.UP
		var b0 := d0 + Vector3.UP * CROWN_BASE
		var b1 := d1 + Vector3.UP * CROWN_BASE
		var n := (d0 + d1).normalized() * 0.8 + Vector3.UP * 0.6
		for v in [b1, b0, tip]:
			vertices.append(v)
			normals.append(n.normalized())
			colours.append(needles)
		for v in [b0, b1, Vector3.UP * CROWN_BASE]:
			vertices.append(v)
			normals.append(Vector3.DOWN)
			colours.append(needles)
	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = vertices
	arrays[Mesh.ARRAY_NORMAL] = normals
	arrays[Mesh.ARRAY_COLOR] = colours
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return mesh


# ------------------------------------------------------------------ MVT

## A vector tile's layers by name: {extent, features: [{id, properties, geometry: Array of
## PackedVector2Array (rings, or one point each)}]} (MVT 2.1).
static func decode_mvt(bytes: PackedByteArray) -> Dictionary:
	var out := {}
	var at := [0]
	while at[0] < bytes.size():
		var key := _varint(bytes, at)
		if key >> 3 == 3 and key & 7 == 2:
			var length := _varint(bytes, at)
			var layer := _layer(bytes.slice(at[0], at[0] + length))
			out[layer["name"]] = layer
			at[0] += length
		else:
			_skip(bytes, at, key & 7)
	return out


static func _layer(bytes: PackedByteArray) -> Dictionary:
	var name := ""
	var extent := 4096
	var keys: Array[String] = []
	var values: Array = []
	var raw: Array[PackedByteArray] = []
	var at := [0]
	while at[0] < bytes.size():
		var key := _varint(bytes, at)
		var field := key >> 3
		if key & 7 == 2:
			var length := _varint(bytes, at)
			var part := bytes.slice(at[0], at[0] + length)
			at[0] += length
			match field:
				1: name = part.get_string_from_utf8()
				2: raw.append(part)
				3: keys.append(part.get_string_from_utf8())
				4: values.append(_value(part))
		elif field == 5 and key & 7 == 0:
			extent = _varint(bytes, at)
		else:
			_skip(bytes, at, key & 7)
	var features: Array = []
	for part in raw:
		features.append(_feature(part, keys, values))
	return {"name": name, "extent": extent, "features": features}


static func _feature(bytes: PackedByteArray, keys: Array[String], values: Array) -> Dictionary:
	var id := 0
	var tags := PackedInt64Array()
	var commands := PackedInt64Array()
	var at := [0]
	while at[0] < bytes.size():
		var key := _varint(bytes, at)
		var field := key >> 3
		if field == 1 and key & 7 == 0:
			id = _varint(bytes, at)
		elif (field == 2 or field == 4) and key & 7 == 2:
			var length := _varint(bytes, at)
			var end: int = at[0] + length
			while at[0] < end:
				if field == 2:
					tags.append(_varint(bytes, at))
				else:
					commands.append(_varint(bytes, at))
		else:
			_skip(bytes, at, key & 7)
	var properties := {}
	for i in range(0, tags.size() - 1, 2):
		properties[keys[tags[i]]] = values[tags[i + 1]]
	# Geometry: MoveTo (1), LineTo (2), ClosePath (7), zigzag deltas.
	var geometry: Array = []
	var cursor := Vector2.ZERO
	var current := PackedVector2Array()
	var i := 0
	while i < commands.size():
		var command := commands[i] & 7
		var count := commands[i] >> 3
		i += 1
		if command == 7:
			if not current.is_empty():
				current.append(current[0])
			continue
		for _k in count:
			var dx := _zigzag(commands[i])
			var dy := _zigzag(commands[i + 1])
			i += 2
			cursor += Vector2(dx, dy)
			if command == 1:
				if not current.is_empty():
					geometry.append(current)
				current = PackedVector2Array()
			current.append(cursor)
	if not current.is_empty():
		geometry.append(current)
	return {"id": id, "properties": properties, "geometry": geometry}


static func _value(bytes: PackedByteArray) -> Variant:
	var at := [0]
	var key := _varint(bytes, at)
	match key >> 3:
		1:
			var length := _varint(bytes, at)
			return bytes.slice(at[0], at[0] + length).get_string_from_utf8()
		2: return bytes.decode_float(at[0])
		3: return bytes.decode_double(at[0])
		4, 5: return _varint(bytes, at)
		6: return _zigzag(_varint(bytes, at))
		7: return _varint(bytes, at) != 0
	return null


static func _zigzag(n: int) -> int:
	return (n >> 1) ^ -(n & 1)


static func _varint(bytes: PackedByteArray, at: Array) -> int:
	var value := 0
	var shift := 0
	while true:
		var b := bytes[at[0]]
		at[0] += 1
		value |= (b & 0x7f) << shift
		if b < 0x80:
			return value
		shift += 7
	return value


static func _skip(bytes: PackedByteArray, at: Array, wire: int) -> void:
	match wire:
		0: _varint(bytes, at)
		1: at[0] += 8
		2: at[0] += _varint(bytes, at)
		5: at[0] += 4
