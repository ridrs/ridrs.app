# SPDX-License-Identifier: AGPL-3.0-or-later
extends Node3D
## ridrs's route scene (ADR 0166): the route's road, and its terrain where it has one, as the rider
## sees it. Godot builds all of it from the route's files, as @ridrs/road-view would: the smoothed
## line (line.gd), the road with its tunnels and bridges (road.gd), the terrain's pieces (terrain.gd).
## Rendering only reads: the ride lives in the app.
##
## Inside ridrs Godot runs with its embedded display driver, hosted by the Mac app
## (apps/native/src-tauri/src/godot_view.rs), with `-- --scene=route --route=<gpx> [--terrain=<pmtiles>]`.
## The app sends `ridrs:timetable` [to, segments] over the debugger connection: the rider's distance
## over the display's time (epoch ms), segments of `from`, `distance`, `rate` (m/s) after one another.
## This scene says `ridrs:ready` once its picture is stable. Run alone, the rider rides at 8 m/s from
## `--start=<m>`, for checking. With `--check=<file.json>` it writes what the parity check compares
## (scripts/check-godot-route.ts) and quits.

const RouteTrack = preload("res://track.gd")
const SmoothLine = preload("res://line.gd")
const Road = preload("res://road.gd")
const RoadAhead = preload("res://road_ahead.gd")
const RouteTerrain = preload("res://terrain.gd")

## Frames in a row within READY_FRAME_S, then `ridrs:ready`; READY_LATEST_S after the first
## timetable in any case.
const READY_FRAMES := 30
const READY_FRAME_S := 1.0 / 30.0
const READY_LATEST_S := 8.0
## Lens, as the road view's VIEW: a 60° vertical field of view.
const FOV_Y := 60.0
const NEAR := 0.3
## ms of a frame the terrain's tiles and pieces may take, before the picture is ready and after:
## a piece takes some 3 ms to build, a tile 5 ms to read.
const TERRAIN_MS_LOADING := 50
const TERRAIN_MS := 4
## m/s the rider rides when no app sends the distance.
const ALONE_SPEED := 8.0

var line: SmoothLine
var terrain: RouteTerrain
var road: RoadAhead
var camera: Camera3D
var road_node: MeshInstance3D
var plain_node: MeshInstance3D
var terrain_node: Node3D
var road_material: ShaderMaterial
var terrain_material: ShaderMaterial
var _far := 4000.0
var _fog := 1400.0
var _origin: Road.Origin
var _pieces := {}
var _wanted: Array = []
var _hosted := false
var _segments := PackedFloat64Array()
var _to := 0.0
var _alone := 0.0
var _smooth := 0
var _since := 0.0
var _ready_sent := false
var _fps_clock := 0.0
## Whether the scene's own time per frame is printed (RIDRS_PROFILE set): the mean and the worst
## of every 120 frames.
var _profile := OS.get_environment("RIDRS_PROFILE") != ""
var _profile_frames := 0
var _profile_sum := 0.0
var _profile_worst := 0.0
## Whether the terrain has every tile and piece it wants.
var _settled := true


func _ready() -> void:
	var args := _args()
	var track := RouteTrack.new()
	if not track.read_gpx(args.get("route", "")):
		get_tree().quit(1)
		return
	line = SmoothLine.new(track)
	if args.has("terrain"):
		terrain = RouteTerrain.new()
		if not terrain.open(args["terrain"]):
			get_tree().quit(1)
			return
		_far = RouteTerrain.REACH
		_fog = 8000.0
	var structures := Road.Structures.new()
	if terrain != null:
		structures.tunnels = terrain.tunnels
		structures.bridges = terrain.bridges
	if args.has("check"):
		_check(args, structures)
		get_tree().quit()
		return
	road = RoadAhead.new(line, structures)
	_alone = float(args.get("start", "0"))
	_build_scene()
	if EngineDebugger.is_active():
		EngineDebugger.register_message_capture("ridrs", _on_ridrs)
	print("ridrs route: %.0f m of route, terrain %s" % [track.length, "yes" if terrain != null else "no"])


func _build_scene() -> void:
	var sky_material := ShaderMaterial.new()
	sky_material.shader = load("res://sky.gdshader")
	sky_material.set_shader_parameter("horizon", _rgb(Road.HORIZON))
	sky_material.set_shader_parameter("zenith", _rgb(Road.ZENITH))
	var sky := Sky.new()
	sky.sky_material = sky_material
	var environment := Environment.new()
	environment.background_mode = Environment.BG_SKY
	environment.sky = sky
	environment.tonemap_mode = Environment.TONE_MAPPER_LINEAR
	var world := WorldEnvironment.new()
	world.environment = environment
	add_child(world)
	camera = Camera3D.new()
	camera.fov = FOV_Y
	camera.near = NEAR
	camera.far = _far
	add_child(camera)
	road_material = ShaderMaterial.new()
	road_material.shader = load("res://road.gdshader")
	road_material.set_shader_parameter("horizon", _rgb(Road.HORIZON))
	road_material.set_shader_parameter("fog", _fog)
	road_material.set_shader_parameter("banks", 0.0 if terrain != null else 1.0)
	road_node = MeshInstance3D.new()
	road_node.material_override = road_material
	road_node.extra_cull_margin = 16384.0
	add_child(road_node)
	if terrain == null:
		plain_node = MeshInstance3D.new()
		plain_node.mesh = Road.plain_mesh()
		plain_node.material_override = road_material
		plain_node.extra_cull_margin = 16384.0
		add_child(plain_node)
	else:
		terrain_material = ShaderMaterial.new()
		terrain_material.shader = load("res://terrain.gdshader")
		terrain_material.set_shader_parameter("horizon", _rgb(Road.HORIZON))
		terrain_material.set_shader_parameter("fog", _fog)
		terrain_node = Node3D.new()
		add_child(terrain_node)


func _process(delta: float) -> void:
	if road == null:
		return
	var t0 := Time.get_ticks_usec()
	var distance := maxf(0.0, _distance(delta))
	var built: Dictionary = road.at(distance)
	var moved: bool = built["rebuilt"] or _origin == null
	if moved:
		_origin = built["origin"]
		road_node.mesh = built["mesh"]
	var view := Road.camera_at(line, _origin, distance)
	camera.position = view[0]
	if not view[0].is_equal_approx(view[1]):
		camera.look_at(view[1], Vector3.UP)
	if terrain == null:
		road_material.set_shader_parameter("plain", Road.plain_at(line, _origin, distance))
		plain_node.position = Vector3.ZERO
	else:
		_draw_terrain(line.at(distance), moved)
	_tell_when_ready(delta)
	if _profile:
		_profile_frame((Time.get_ticks_usec() - t0) / 1000.0, distance)
	_fps_clock += delta
	if _fps_clock >= 10.0:
		_fps_clock = 0.0
		print("ridrs route: %d fps at %.0f m" % [Engine.get_frames_per_second(), distance])


## The rider's distance now: from the app's timetable, else riding alone.
func _distance(delta: float) -> float:
	if not _hosted:
		if EngineDebugger.is_active():
			return _alone
		_alone += ALONE_SPEED * delta
		return _alone
	var now := Time.get_unix_time_from_system() * 1000.0
	var index := _segments.size() / 3 - 1
	while index > 0 and _segments[index * 3] > now:
		index -= 1
	var from := _segments[index * 3]
	var at := clampf(now, from, maxf(from, _to))
	return _segments[index * 3 + 1] + _segments[index * 3 + 2] * (at - from) / 1000.0


## The terrain's pieces for the eye: a few tiles read and pieces built a frame; each piece placed in
## the road's frame.
func _draw_terrain(place: PackedFloat64Array, moved: bool) -> void:
	var latitude := place[0]
	var longitude := place[1]
	var deadline := Time.get_ticks_usec() + 1000 * (TERRAIN_MS if _ready_sent else TERRAIN_MS_LOADING)
	# A tile, then a piece at least each frame; more while time is left.
	var reads := 0
	while not _wanted.is_empty() and (reads == 0 or Time.get_ticks_usec() < deadline):
		var tile: Vector3i = _wanted.pop_front()
		if not terrain.tried(tile.z, tile.x, tile.y):
			terrain.load_tile(tile.z, tile.x, tile.y)
			reads += 1
	var wanted: Array = []
	var keep := {}
	var built := 0
	for piece in terrain.select_pieces(latitude, longitude):
		keep[piece] = true
		var data := terrain.data_of(piece, wanted)
		if data.z < 0:
			continue
		var kept: Dictionary = _pieces.get(piece, {})
		if (kept.is_empty() or kept["data"] != data) and (built == 0 or Time.get_ticks_usec() < deadline):
			var made := terrain.piece_mesh(piece, data)
			var node: MeshInstance3D = kept.get("node", null)
			if node == null:
				node = MeshInstance3D.new()
				node.material_override = terrain_material
				node.extra_cull_margin = 4096.0
				terrain_node.add_child(node)
			node.mesh = made[0]
			kept = {"node": node, "data": data, "latitude": made[1], "longitude": made[2]}
			_pieces[piece] = kept
			built += 1
			node.position = Road.to_local(_origin, kept["latitude"], kept["longitude"], 0.0)
		elif moved and not kept.is_empty():
			kept["node"].position = Road.to_local(_origin, kept["latitude"], kept["longitude"], 0.0)
	for piece in _pieces.keys():
		if not keep.has(piece):
			_pieces[piece]["node"].queue_free()
			_pieces.erase(piece)
	# The roots not tried yet: pieces are chosen only among loaded roots.
	for root in terrain.roots(latitude, longitude):
		if not terrain.tried(root.z, root.x, root.y):
			wanted.push_front(root)
	_wanted = wanted
	_settled = built == 0 and _wanted.is_empty()




func _profile_frame(spent: float, distance: float) -> void:
	_profile_frames += 1
	_profile_sum += spent
	_profile_worst = maxf(_profile_worst, spent)
	if _profile_frames % 120 == 0:
		print("ridrs route: %.2f ms a frame, worst %.1f ms, %d pieces, at %.0f m" % [_profile_sum / 120, _profile_worst, _pieces.size(), distance])
		_profile_sum = 0.0
		_profile_worst = 0.0


## Tells the app once the picture is stable: built, and the last frames came smoothly.
func _tell_when_ready(delta: float) -> void:
	if _ready_sent or (EngineDebugger.is_active() and not _hosted):
		return
	_since += delta
	_smooth = _smooth + 1 if delta <= READY_FRAME_S and _settled else 0
	if _smooth >= READY_FRAMES or _since >= READY_LATEST_S:
		_ready_sent = true
		print("ridrs route: ready after %.1f s" % _since)
		if EngineDebugger.is_active():
			EngineDebugger.send_message("ridrs:ready", [])


## The app's messages: `ridrs:timetable` [to, PackedFloat64Array of from, distance, rate].
func _on_ridrs(message: String, data: Array) -> bool:
	if message == "timetable" and data.size() >= 2:
		var segments := PackedFloat64Array(data[1])
		if segments.size() >= 3:
			_to = float(data[0])
			_segments = segments
			_hosted = true
		return true
	return false


static func _rgb(colour: Color) -> Vector3:
	return Vector3(colour.r, colour.g, colour.b)


## The arguments after `--`: `--name=value`.
static func _args() -> Dictionary:
	var out := {}
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--") and "=" in arg:
			var kv := arg.trim_prefix("--").split("=", true, 1)
			out[kv[0]] = kv[1]
	return out


## What the parity check compares with @ridrs/road-view: the line, the camera, the plain and the
## road's vertices at the asked distances, each in the frame of its own place as the road is, and
## the terrain's heights under the line.
func _check(args: Dictionary, structures: Road.Structures) -> void:
	var distances: Array[float] = []
	for part in str(args.get("distances", "0")).split(","):
		distances.append(float(part))
	var out := {"length": line.track.length, "points": line.track.latitudes.size(), "at": []}
	for d in distances:
		var place := line.at(d)
		var origin := Road.Origin.new(place[0], place[1], place[2])
		var view := Road.camera_at(line, origin, d)
		var mesh := Road.MeshBuilder.new()
		Road.road_into(mesh, line, origin, d, d + 200.0, structures)
		var entry := {
			"distance": d,
			"line": [place[0], place[1], place[2]],
			"eye": [view[0].x, view[0].y, view[0].z],
			"target": [view[1].x, view[1].y, view[1].z],
			"plain": Road.plain_at(line, origin, d),
			"sections": Road.sections(line, origin, d, d + 200.0).size(),
			"vertices": mesh.count(),
		}
		if terrain != null:
			for z in terrain.zooms:
				var f := RouteTerrain.tile_xy(place[0], place[1], z)
				terrain.load_tile(z, floori(f.x), floori(f.y))
			entry["height"] = terrain.height_at(place[0], place[1])
		out["at"].append(entry)
	if terrain != null:
		out["tunnels"] = terrain.tunnels
		out["bridges"] = terrain.bridges
	var file := FileAccess.open(args["check"], FileAccess.WRITE)
	file.store_string(JSON.stringify(out))
	file.close()
