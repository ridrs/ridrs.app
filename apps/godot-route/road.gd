# SPDX-License-Identifier: AGPL-3.0-or-later
extends RefCounted
## The road and its surroundings, as @ridrs/road-view's geometry.ts: in metres, in a local frame
## around an origin on the route, x to the east, y up (above the origin's elevation), z to the
## south: Godot's own axes, a camera looking north looks along -z. Kept near the rider so 32-bit
## floats stay precise on a long route.

const RouteTrack = preload("res://track.gd")
const SmoothLine = preload("res://line.gd")

const WIDTH := 6.0
const EDGE_LINE_INSET := 0.25
const LINE_WIDTH := 0.15
const DASH := 6.0
const GAP := 6.0
const GROUND := 30.0
const BANK_RUN := 1.5
const PLAIN := 6000.0
const PLAIN_BELOW := 2.0
const GROUND_BELOW := 0.05
const LINE_ABOVE := 0.01
const POST_EVERY := 1000.0
const EYE_HEIGHT := 1.6
## m the eye rides right of the road's centre: 1.2 m in from its right edge, a cyclist's line inside the edge line.
const RIDER_SIDE := 1.8
const LOOK_AHEAD := [20, 25, 30, 35, 40, 45, 50, 55, 60, 65]
const LOOK_HEIGHT := 1.2
const STEP := 2
const CURVE := 0.25
const BEHIND := 60.0
const AHEAD := 1500.0
const REBUILD_AFTER := 300.0
const SLICE := 150.0

## sRGB, as the road view's COLOURS.
const ASPHALT := Color(0.27, 0.27, 0.28)
const LINE_COLOUR := Color(0.93, 0.93, 0.9)
const GROUND_COLOUR := Color(0.28, 0.42, 0.14)
const PLAIN_COLOUR := Color(0.25, 0.39, 0.12)
const POST := Color(0.95, 0.95, 0.95)
const POST_TOP := Color(0.8, 0.15, 0.12)
const CONCRETE := Color(0.64, 0.63, 0.6)
const TUNNEL := Color(0.3, 0.3, 0.29)
const RAILING := Color(0.72, 0.74, 0.76)

## Tunnels and bridges, in m.
const TUBE_WIDTH := 9.0
const WALL_HEIGHT := 4.6
const VAULT_RISE := 1.6
const VAULT_STEPS := 8
const WALL_FOOT := 0.5
## In the tube: asphalt beyond the road's edge, then a kerb up to the wall, this high.
const SHOULDER := 0.5
const KERB := 0.2
const PORTAL := 2.5
const DECK := 1.2
const RAIL_AT := [0.5, 1.0]
const RAIL := 0.1
const RAIL_OUT := 0.25
const RAIL_POST_EVERY := 2.5
const RAIL_POST := 0.08
const PIER_EVERY := 40.0
const PIER_WIDTH := 2.4
const PIER_LENGTH := 1.4
const PIER_DEPTH := 80.0
const PIER_FROM_END := 10.0

const PER_DEGREE := PI / 180.0 * RouteTrack.EARTH_RADIUS


## A place in WGS 84 degrees and m above sea level, in 64-bit floats: the origin of a frame.
class Origin:
	var latitude: float
	var longitude: float
	var elevation: float

	func _init(lat: float, lon: float, ele: float) -> void:
		latitude = lat
		longitude = lon
		elevation = ele


## A cross section: its distance on the route, its centre and the unit vector to the right.
class Section:
	var distance: float
	var centre: Vector3
	var right: Vector3


## A route's tunnels and bridges, [from, to] in m of the route.
class Structures:
	var tunnels: Array = []
	var bridges: Array = []


## What a surface is made of, for its material (road.gdshader, ADR 0167): CUSTOM0's w.
const PAINTED := 0.0
const ASPHALT_KIND := 1.0
const GRASS_KIND := 2.0
const CONCRETE_KIND := 3.0
const TUNNEL_KIND := 4.0
const METAL_KIND := 5.0
const LINE_KIND := 6.0
## Added to the kind of a surface under a tunnel's vault: lit by its lamps, not the sky.
const COVERED := 10.0
## The period, in m of the route, of a covered vertex's distance in CUSTOM0.x: a multiple of the
## lamps' and the reflectors' spacing (road.gdshader), so they run on across it.
const MARK_PERIOD := 600.0


## Triangles with a colour per vertex, and per vertex the road's right vector (x, z), its ground
## and its kind (CUSTOM0): ground 0 lies where it is, -1 or 1 is the ground's outer edge on that
## side, 2 the plain.
class MeshBuilder:
	var positions := PackedVector3Array()
	var colours := PackedColorArray()
	var custom := PackedFloat32Array()
	## The tunnels, [from, to] in m of the route: the road's surfaces within them are covered.
	var tunnels: Array = []

	## The kind of a surface of this colour.
	static func kind_of(colour: Color) -> float:
		if colour == ASPHALT:
			return ASPHALT_KIND
		if colour == GROUND_COLOUR or colour == PLAIN_COLOUR:
			return GRASS_KIND
		if colour == CONCRETE:
			return CONCRETE_KIND
		if colour == TUNNEL:
			return TUNNEL_KIND
		if colour == RAILING:
			return METAL_KIND
		if colour == LINE_COLOUR:
			return LINE_KIND
		return PAINTED

	## `marks`, for a covered surface: per corner its distance on the route and its height above
	## the road, for the tunnel's lamps and reflectors (in place of a right vector).
	func quad(corners: Array, colour: Color, rights: Array = [], grounds: Array = [], covered := false, marks: Array = []) -> void:
		var kind := kind_of(colour) + (COVERED if covered or colour == TUNNEL else 0.0)
		for i in [0, 1, 2, 0, 2, 3]:
			positions.append(corners[i])
			colours.append(colour)
			if marks.size() > 0:
				var mark: Vector2 = marks[i]
				custom.append(fposmod(mark.x, MARK_PERIOD))
				custom.append(mark.y)
			else:
				var right: Vector3 = rights[i] if rights.size() > 0 else Vector3.ZERO
				custom.append(right.x)
				custom.append(right.z)
			custom.append(grounds[i] if grounds.size() > 0 else 0.0)
			custom.append(kind)

	func count() -> int:
		return positions.size()

	func build() -> ArrayMesh:
		var mesh := ArrayMesh.new()
		if positions.is_empty():
			return mesh
		var arrays := []
		arrays.resize(Mesh.ARRAY_MAX)
		arrays[Mesh.ARRAY_VERTEX] = positions
		arrays[Mesh.ARRAY_COLOR] = colours
		arrays[Mesh.ARRAY_CUSTOM0] = custom
		var format := Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays, [], {}, format)
		return mesh


## Where a place lies in the frame of `origin` (equirectangular: enough for a few km around it).
static func to_local(origin: Origin, latitude: float, longitude: float, elevation: float) -> Vector3:
	var east := (longitude - origin.longitude) * PER_DEGREE * cos(deg_to_rad(origin.latitude))
	var north := (latitude - origin.latitude) * PER_DEGREE
	return Vector3(east, elevation - origin.elevation, -north)


static func point_at(line: SmoothLine, origin: Origin, distance: float) -> Vector3:
	var place := line.at(distance)
	return to_local(origin, place[0], place[1], place[2])


static func section_at(line: SmoothLine, origin: Origin, distance: float) -> Section:
	var h := line.heading(distance)
	var section := Section.new()
	section.distance = distance
	section.centre = point_at(line, origin, distance)
	section.right = Vector3(h.y, 0, h.x)
	return section


## Cross sections from `from` to `to` on the route's grid: every STEP m from its start, every metre
## where the line turns more than CURVE °/m, and at its end.
static func sections(line: SmoothLine, origin: Origin, from: float, to: float) -> Array[Section]:
	var length := line.track.length
	var start := maxf(0.0, from)
	var end := minf(length, to)
	var distances: Array[float] = []
	for k in range(ceili(start), floori(end) + 1):
		if k % STEP == 0 or line.turn(k) > CURVE:
			distances.append(float(k))
	if end == length and end >= start and (distances.is_empty() or distances[-1] != end):
		distances.append(end)
	var out: Array[Section] = []
	for d in distances:
		out.append(section_at(line, origin, d))
	return out


static func across(section: Section, offset: float, above: float) -> Vector3:
	return Vector3(
		section.centre.x + section.right.x * offset,
		section.centre.y + above,
		section.centre.z + section.right.z * offset)


static func _band(mesh: MeshBuilder, all: Array[Section], left: float, right: float, above: float, colour: Color) -> void:
	for i in all.size() - 1:
		var a := all[i]
		var b := all[i + 1]
		mesh.quad([across(a, left, above), across(a, right, above), across(b, right, above), across(b, left, above)], colour,
			[], [], _within(mesh.tunnels, (a.distance + b.distance) / 2))


static func _dashes(mesh: MeshBuilder, all: Array[Section]) -> void:
	var half := LINE_WIDTH / 2
	var period := DASH + GAP
	for i in all.size() - 1:
		var a := all[i]
		var b := all[i + 1]
		if fposmod((a.distance + b.distance) / 2, period) < DASH:
			mesh.quad([across(a, -half, LINE_ABOVE), across(a, half, LINE_ABOVE),
				across(b, half, LINE_ABOVE), across(b, -half, LINE_ABOVE)], LINE_COLOUR,
				[], [], _within(mesh.tunnels, (a.distance + b.distance) / 2))


static func _post(mesh: MeshBuilder, section: Section) -> void:
	var side := WIDTH / 2 + 1
	var half := 0.15
	var base := across(section, side, 0)
	var corner := func(offset: float, height: float) -> Vector3:
		return Vector3(base.x + section.right.x * offset, base.y + height, base.z + section.right.z * offset)
	mesh.quad([corner.call(-half, 0.0), corner.call(half, 0.0), corner.call(half, 0.8), corner.call(-half, 0.8)], POST)
	mesh.quad([corner.call(-half, 0.8), corner.call(half, 0.8), corner.call(half, 1.0), corner.call(-half, 1.0)], POST_TOP)


## The km posts between `from` and `to`: every POST_EVERY m, not at the start.
static func posts_between(from: float, to: float) -> Array[float]:
	var out: Array[float] = []
	var d := maxf(POST_EVERY, ceilf(from / POST_EVERY) * POST_EVERY)
	while d <= to:
		out.append(d)
		d += POST_EVERY
	return out


## Where a ground vertex lies once the plain is at `plain` (the road shader does the same).
static func ground_at(position: Vector3, right: Vector3, ground: float, plain: float) -> Vector3:
	if ground == 0:
		return position
	if ground == 2:
		return Vector3(position.x, plain, position.z)
	var height := maxf(0.0, position.y + GROUND_BELOW - plain)
	var out := ground * (GROUND + height * BANK_RUN)
	return Vector3(position.x + right.x * out, plain, position.z + right.z * out)


static func _bank(mesh: MeshBuilder, all: Array[Section], side: int) -> void:
	var edge := side * (WIDTH / 2)
	for i in all.size() - 1:
		var a := all[i]
		var b := all[i + 1]
		var in_a := across(a, edge, -GROUND_BELOW)
		var in_b := across(b, edge, -GROUND_BELOW)
		mesh.quad([in_a, in_a, in_b, in_b], GROUND_COLOUR, [a.right, a.right, b.right, b.right], [0.0, float(side), float(side), 0.0])


## The plain: a square of 2 × PLAIN m around the frame's origin, at the plain's height.
static func plain_mesh() -> ArrayMesh:
	var mesh := MeshBuilder.new()
	var r := PLAIN
	mesh.quad([Vector3(-r, 0, -r), Vector3(r, 0, -r), Vector3(r, 0, r), Vector3(-r, 0, r)], PLAIN_COLOUR, [], [2.0, 2.0, 2.0, 2.0])
	return mesh.build()


static func _road(mesh: MeshBuilder, all: Array[Section], structures: Structures) -> void:
	var edge := WIDTH / 2
	mesh.tunnels = structures.tunnels
	_bank(mesh, all, -1)
	_bank(mesh, all, 1)
	_band(mesh, all, -edge, edge, 0, ASPHALT)
	var inner := edge - EDGE_LINE_INSET
	_band(mesh, all, -inner - LINE_WIDTH, -inner, LINE_ABOVE, LINE_COLOUR)
	_band(mesh, all, inner, inner + LINE_WIDTH, LINE_ABOVE, LINE_COLOUR)
	_dashes(mesh, all)
	if not structures.tunnels.is_empty():
		_tunnels(mesh, all, structures.tunnels)
	if not structures.bridges.is_empty():
		_bridges(mesh, all, structures.bridges)


static func _within(stretches: Array, distance: float) -> bool:
	for stretch in stretches:
		if distance >= stretch[0] and distance <= stretch[1]:
			return true
	return false


static var _tube: Array = []


## The tube's profile from the left wall's foot over the vault to the right wall's foot, each point
## [across, up] with its outward normal.
static func _tube_profile() -> Array:
	if not _tube.is_empty():
		return _tube
	var w := TUBE_WIDTH / 2
	var h := WALL_HEIGHT
	var rise := VAULT_RISE
	_tube.append([Vector2(-w, -WALL_FOOT), Vector2(-1, 0)])
	for i in VAULT_STEPS + 1:
		var angle := PI - PI * i / VAULT_STEPS
		var x := cos(angle)
		var y := sin(angle)
		var n := sqrt((x / w) ** 2 + (y / rise) ** 2)
		if n == 0:
			n = 1
		_tube.append([Vector2(w * x, h + rise * y), Vector2(x / w / n, y / rise / n)])
	_tube.append([Vector2(w, -WALL_FOOT), Vector2(1, 0)])
	return _tube


static func _tunnels(mesh: MeshBuilder, all: Array[Section], stretches: Array) -> void:
	var tube := _tube_profile()
	for i in all.size() - 1:
		var a := all[i]
		var b := all[i + 1]
		if _within(stretches, (a.distance + b.distance) / 2):
			# Beside the road up to the wall a shoulder and a kerb: no gap to the valley under the tube.
			var w := TUBE_WIDTH / 2
			var edge := WIDTH / 2
			var kerb_at := edge + SHOULDER
			var g := -GROUND_BELOW
			for side in [-1.0, 1.0]:
				var x0: float = side * edge
				var x1: float = side * kerb_at
				var x2: float = side * w
				var low := [Vector2(a.distance, g), Vector2(a.distance, g), Vector2(b.distance, g), Vector2(b.distance, g)]
				mesh.quad([across(a, x0, g), across(a, x1, g), across(b, x1, g), across(b, x0, g)], ASPHALT, [], [], true, low)
				mesh.quad([across(a, x1, g), across(a, x1, KERB), across(b, x1, KERB), across(b, x1, g)], CONCRETE, [], [], true,
					[Vector2(a.distance, g), Vector2(a.distance, KERB), Vector2(b.distance, KERB), Vector2(b.distance, g)])
				var top := [Vector2(a.distance, KERB), Vector2(a.distance, KERB), Vector2(b.distance, KERB), Vector2(b.distance, KERB)]
				mesh.quad([across(a, x1, KERB), across(a, x2, KERB), across(b, x2, KERB), across(b, x1, KERB)], CONCRETE, [], [], true, top)
			for k in tube.size() - 1:
				var p: Vector2 = tube[k][0]
				var q: Vector2 = tube[k + 1][0]
				mesh.quad([across(a, p.x, p.y), across(a, q.x, q.y), across(b, q.x, q.y), across(b, p.x, p.y)], TUNNEL, [], [], true,
					[Vector2(a.distance, p.y), Vector2(a.distance, q.y), Vector2(b.distance, q.y), Vector2(b.distance, p.y)])
		for stretch in stretches:
			if a.distance < stretch[0] and b.distance >= stretch[0]:
				_portal(mesh, b)
			if a.distance <= stretch[1] and b.distance > stretch[1]:
				_portal(mesh, a)


static func _portal(mesh: MeshBuilder, section: Section) -> void:
	var tube := _tube_profile()
	for k in tube.size() - 1:
		var p: Vector2 = tube[k][0]
		var q: Vector2 = tube[k + 1][0]
		var po: Vector2 = p + tube[k][1] * PORTAL
		var qo: Vector2 = q + tube[k + 1][1] * PORTAL
		mesh.quad([across(section, p.x, p.y), across(section, q.x, q.y), across(section, qo.x, qo.y), across(section, po.x, po.y)], CONCRETE)


static func _bridges(mesh: MeshBuilder, all: Array[Section], stretches: Array) -> void:
	var edge := WIDTH / 2
	var rail := edge + RAIL_OUT
	for i in all.size() - 1:
		var a := all[i]
		var b := all[i + 1]
		var middle := (a.distance + b.distance) / 2
		if not _within(stretches, middle):
			continue
		var below := -DECK
		for side in [-1, 1]:
			var x: float = side * (rail + RAIL_POST)
			mesh.quad([across(a, side * edge, -GROUND_BELOW), across(a, x, -GROUND_BELOW),
				across(b, x, -GROUND_BELOW), across(b, side * edge, -GROUND_BELOW)], CONCRETE)
			mesh.quad([across(a, x, -GROUND_BELOW), across(a, x, below), across(b, x, below), across(b, x, -GROUND_BELOW)], CONCRETE)
			for height in RAIL_AT:
				var lo: float = height - RAIL / 2
				var hi: float = height + RAIL / 2
				mesh.quad([across(a, side * rail, lo), across(a, side * rail, hi),
					across(b, side * rail, hi), across(b, side * rail, lo)], RAILING)
		var left := -(rail + RAIL_POST)
		mesh.quad([across(a, left, below), across(a, -left, below), across(b, -left, below), across(b, left, below)], CONCRETE)
		if floori(b.distance / RAIL_POST_EVERY) > floori(a.distance / RAIL_POST_EVERY):
			var top: float = RAIL_AT.max() + RAIL / 2
			for side in [-1, 1]:
				var x: float = side * rail
				mesh.quad([across(a, x, 0), across(a, x, top), along(a, x, top, RAIL_POST), along(a, x, 0, RAIL_POST)], RAILING)
		if floori(b.distance / PIER_EVERY) > floori(a.distance / PIER_EVERY):
			for stretch in stretches:
				if middle - stretch[0] >= PIER_FROM_END and stretch[1] - middle >= PIER_FROM_END:
					_pier(mesh, a)
					break


## A point of a cross section, `forward` m on along the road.
static func along(section: Section, offset: float, height: float, forward: float) -> Vector3:
	var p := across(section, offset, height)
	return Vector3(p.x + section.right.z * forward, p.y, p.z - section.right.x * forward)


static func _pier(mesh: MeshBuilder, section: Section) -> void:
	var w := PIER_WIDTH / 2
	var l := PIER_LENGTH / 2
	var top := -DECK
	var bottom := top - PIER_DEPTH
	var ring := [Vector2(-w, -l), Vector2(w, -l), Vector2(w, l), Vector2(-w, l)]
	for k in 4:
		var p0: Vector2 = ring[k]
		var p1: Vector2 = ring[(k + 1) % 4]
		mesh.quad([along(section, p0.x, top, p0.y), along(section, p1.x, top, p1.y),
			along(section, p1.x, bottom, p1.y), along(section, p0.x, bottom, p0.y)], CONCRETE)


## The road from `from` to `to` m in the frame of `origin`, into `mesh`.
static func road_into(mesh: MeshBuilder, line: SmoothLine, origin: Origin, from: float, to: float, structures: Structures) -> void:
	_road(mesh, sections(line, origin, from, to), structures)
	for d in posts_between(maxf(0.0, from), minf(line.track.length, to)):
		_post(mesh, section_at(line, origin, d))


## The plain's height in the frame of `origin` for the rider at `distance`: PLAIN_BELOW m below the
## lowest point of the road drawn around them.
static func plain_at(line: SmoothLine, origin: Origin, distance: float) -> float:
	var length := line.track.length
	var from := maxf(0.0, minf(length, distance - BEHIND))
	var to := maxf(from, minf(length, distance + AHEAD + REBUILD_AFTER))
	var lowest := minf(line.at(from)[2], line.at(to)[2])
	for k in range(ceili(from), floori(to) + 1):
		lowest = minf(lowest, line.sample(k)[2])
	return lowest - origin.elevation - PLAIN_BELOW


## Where the rider's eye is at `distance`, and where it looks: [eye, target].
static func camera_at(line: SmoothLine, origin: Origin, distance: float) -> Array[Vector3]:
	var length := line.track.length
	var here := _beside(line, origin, distance)
	var eye := Vector3(here.x, here.y + EYE_HEIGHT, here.z)
	var end := _beside(line, origin, length)
	var h := line.heading(length)
	var sum := Vector3.ZERO
	for m in LOOK_AHEAD:
		var d: float = distance + m
		if d <= length:
			sum += _beside(line, origin, d)
		else:
			var over := d - length
			sum += Vector3(end.x + h.x * over, end.y, end.z - h.y * over)
	var mean := sum / LOOK_AHEAD.size()
	return [eye, Vector3(mean.x, mean.y + LOOK_HEIGHT, mean.z)]


## The rider's line at `distance`: RIDER_SIDE m right of the road's centre (cameraAt's `beside`).
static func _beside(line: SmoothLine, origin: Origin, distance: float) -> Vector3:
	var at := point_at(line, origin, distance)
	var h := line.heading(distance)
	return Vector3(at.x + h.y * RIDER_SIDE, at.y, at.z + h.x * RIDER_SIDE)


## m before and after a distance over which the road's direction is taken for a lens.
const LENS_ALONG := 5.0


## The pose of a video's lens on the road at `distance` (lens.ts' `poseWith`, ADR 0165): `lens` holds
## fovY (rad), height and side (m), yaw, pitch and roll (rad). Returns [eye, forward, up].
static func pose_with(line: SmoothLine, origin: Origin, distance: float, lens: Dictionary) -> Array[Vector3]:
	var length := line.track.length
	var at := clampf(distance, 0.0, length)
	var before := point_at(line, origin, maxf(0.0, at - LENS_ALONG))
	var after := point_at(line, origin, minf(length, at + LENS_ALONG))
	var along := _unit(after - before)
	var right := _unit(along.cross(Vector3.UP))
	var up := right.cross(along)
	var centre := point_at(line, origin, at)
	var eye := centre + up * float(lens.get("height", EYE_HEIGHT)) + right * float(lens.get("side", 0.0))
	# Turned about the road's up, then tilted about the turned right, then rolled about the view.
	var yaw := float(lens.get("yaw", 0.0))
	var pitch := float(lens.get("pitch", 0.0))
	var roll := float(lens.get("roll", 0.0))
	var turned := _turn(along, right, yaw)
	var right0 := _turn(right, -along, yaw)
	var forward := _turn(turned, up, pitch)
	var up0 := _turn(up, -turned, pitch)
	return [eye, forward, _turn(up0, right0, roll)]


static func _turn(a: Vector3, b: Vector3, angle: float) -> Vector3:
	return a * cos(angle) + b * sin(angle)


static func _unit(a: Vector3) -> Vector3:
	var n := a.length()
	return a / n if n > 0.0 else a
