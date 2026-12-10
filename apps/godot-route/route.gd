# SPDX-License-Identifier: AGPL-3.0-or-later
extends Node3D
## ridrs's route scene (ADR 0166): the route's road, and its terrain where it has one, as the rider
## sees it. Godot builds all of it from the route's files, as @ridrs/road-view would: the smoothed
## line (line.gd), the road with its tunnels and bridges (road.gd), the terrain's pieces (terrain.gd).
## Rendering only reads: the ride lives in the app.
##
## Inside ridrs Godot runs with its embedded display driver, hosted by the Mac app
## (apps/native/src-tauri/src/godot_view.rs), with `-- --scene=route --route=<gpx> [--terrain=<pmtiles>]
## [--world=<pmtiles>]`; the world (ADR 0168) is drawn only with a terrain to stand on.
## The app sends `ridrs:timetable` [to, segments] over the debugger connection: the rider's distance
## over the display's time (epoch ms), segments of `from`, `distance`, `rate` (m/s) after one another.
## This scene says `ridrs:ready` once its picture is stable. Run alone, the rider rides at 8 m/s from
## `--start=<m>`, for checking. With `--check=<file.json>` it writes what the parity check compares
## (scripts/check-godot-route.ts) and quits. With `--capture=<shots.json>` it draws each shot through a
## video's lens, in colour or in the classes' flat colours, saves it as a PNG and quits (ADR 0165).

const RouteTrack = preload("res://track.gd")
const SmoothLine = preload("res://line.gd")
const Road = preload("res://road.gd")
const RoadAhead = preload("res://road_ahead.gd")
const RouteTerrain = preload("res://terrain.gd")
const RouteWorld = preload("res://world.gd")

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
## m a terrain piece's bounds grow by for culling: the earth's fall moves its far vertices down, by
## 71 m at REACH. Any more and every piece is drawn into every shadow split.
const TERRAIN_CULL_MARGIN := 128.0
## m/s the rider rides when no app sends the distance.
const ALONE_SPEED := 8.0
## The look (ADR 0167): the sun from the south-west, some 40° high; its shadows reach this far, in m.
const SUN := Vector3(-0.5, 0.65, 0.57)
const SUN_ENERGY := 2.0
## The light in the shade: its strength, and the sky's share of its colour (the rest neutral), so
## the shade is not blue.
const SKY_LIGHT := 0.4
const SHADE := Color(0.62, 0.63, 0.65)
const SKY_SHARE := 0.5
## The eye adapts as the video's camera does: in a tunnel the exposure opens by TUNNEL_EXPOSURE,
## so its mouth is dark from outside and its lamps bright enough inside; it follows with this time
## constant, in s.
const TUNNEL_EXPOSURE := 5.0
const ADAPT_S := 0.8
const SATURATION := 1.05
const SHADOW_REACH := 3000.0
## The sky's colours (sRGB), and the share of the light the air takes over the fog's distance.
const ZENITH := Color(0.22, 0.45, 0.78)
const HORIZON := Color(0.72, 0.82, 0.92)
const GROUND_BELOW := Color(0.35, 0.4, 0.38)
const FOG_SHARE := 0.6
const EXPOSURE := 0.9
## m short of a tunnel's exit up to which the terrain is hidden from inside.
const TUNNEL_EXIT_MARGIN := 3.0
## The classes' colours in the capture mode, as lens.ts' CLASS_COLOURS; frames a shot may wait for
## its terrain.
const CLASS_SKY := Color(0, 0, 1)
const CLASS_TERRAIN := Color(0, 1, 0)
const CLASS_ROAD := Color(1, 0, 0)
const CAPTURE_FRAMES := 600
const CLASS_BUILDING := Color(1, 1, 0)
const CLASS_TREE := Color(0, 1, 1)
## m beyond a layer's corridor its tiles are drawn: the trees' corridor seen from the road's far side.
const WORLD_BEYOND := 300.0
## The periods of air.gdshaderinc's noise, in m.
const FINE_PERIOD := 64.0
const WIDE_PERIOD := 16384.0

var line: SmoothLine
var terrain: RouteTerrain
var world: RouteWorld
var world_node: Node3D
var building_material: ShaderMaterial
var tree_material: ShaderMaterial
var _world_tiles := {}
var _tree_mesh: ArrayMesh
var road: RoadAhead
var camera: Camera3D
var road_node: MeshInstance3D
var plain_node: MeshInstance3D
var terrain_node: Node3D
var road_material: ShaderMaterial
var _environment: Environment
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
## Whether the scene draws the shots of `--capture` instead of a ride.
var _capturing := false
## Where the scene's frame lies in a fixed frame (east, up, south), in m: the ground's grain stays put.
var _anchor_east := 0.0
var _anchor_up := 0.0
var _anchor_south := 0.0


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
		if args.has("world"):
			world = RouteWorld.new()
			if not world.open(args["world"]):
				get_tree().quit(1)
				return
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
	if args.has("capture"):
		_capturing = true
		_capture.call_deferred(args["capture"])
		return
	if EngineDebugger.is_active():
		EngineDebugger.register_message_capture("ridrs", _on_ridrs)
	print("ridrs route: %.0f m of route, terrain %s, world %s" % [track.length, "yes" if terrain != null else "no",
		"yes" if world != null else "no"])


func _build_scene() -> void:
	var sky_material := ProceduralSkyMaterial.new()
	sky_material.sky_top_color = ZENITH
	sky_material.sky_horizon_color = HORIZON
	sky_material.ground_horizon_color = HORIZON
	sky_material.ground_bottom_color = GROUND_BELOW
	sky_material.sky_curve = 0.12
	sky_material.sun_angle_max = 20.0
	var sky := Sky.new()
	sky.sky_material = sky_material
	var environment := Environment.new()
	environment.background_mode = Environment.BG_SKY
	environment.sky = sky
	environment.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	environment.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	environment.ambient_light_energy = SKY_LIGHT
	environment.ambient_light_color = SHADE
	environment.ambient_light_sky_contribution = SKY_SHARE
	environment.adjustment_enabled = true
	environment.adjustment_saturation = SATURATION
	environment.tonemap_mode = Environment.TONE_MAPPER_AGX
	environment.tonemap_exposure = EXPOSURE
	environment.ssao_enabled = true
	environment.ssao_radius = 2.0
	environment.ssao_intensity = 1.5
	environment.fog_enabled = true
	environment.fog_mode = Environment.FOG_MODE_EXPONENTIAL
	environment.fog_density = FOG_SHARE / _fog
	environment.fog_aerial_perspective = 1.0
	environment.fog_sky_affect = 0.0
	_environment = environment
	var world := WorldEnvironment.new()
	world.environment = environment
	add_child(world)
	var sun := DirectionalLight3D.new()
	sun.light_energy = SUN_ENERGY
	sun.light_angular_distance = 0.5
	sun.shadow_enabled = true
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS
	sun.directional_shadow_max_distance = SHADOW_REACH
	sun.directional_shadow_blend_splits = true
	sun.basis = Basis.looking_at(-SUN.normalized(), Vector3.UP)
	add_child(sun)
	camera = Camera3D.new()
	camera.fov = FOV_Y
	camera.near = NEAR
	camera.far = _far
	add_child(camera)
	road_material = ShaderMaterial.new()
	road_material.shader = load("res://road.gdshader")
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
		terrain_node = Node3D.new()
		add_child(terrain_node)
		if world != null:
			building_material = ShaderMaterial.new()
			building_material.shader = load("res://world.gdshader")
			tree_material = ShaderMaterial.new()
			tree_material.shader = building_material.shader
			tree_material.set_shader_parameter("sheen", 0.05)
			_tree_mesh = RouteWorld.tree_mesh()
			world_node = Node3D.new()
			add_child(world_node)


func _process(delta: float) -> void:
	if road == null or _capturing:
		return
	var t0 := Time.get_ticks_usec()
	var distance := maxf(0.0, _distance(delta))
	var built: Dictionary = road.at(distance)
	var moved: bool = built["rebuilt"] or _origin == null
	if moved:
		_move_anchor(built["origin"])
		_origin = built["origin"]
		road_node.mesh = built["mesh"]
	var view := Road.camera_at(line, _origin, distance)
	camera.position = view[0]
	if not view[0].is_equal_approx(view[1]):
		camera.look_at(view[1], Vector3.UP)
	for material in _materials():
		material.set_shader_parameter("eye", view[0])
	if terrain == null:
		road_material.set_shader_parameter("plain", Road.plain_at(line, _origin, distance))
		plain_node.position = Vector3.ZERO
	else:
		_draw_terrain(line.at(distance), moved)
		_draw_world(line.at(distance), moved)
		var to_exit := _to_tunnel_exit(distance, view[0])
		terrain_material.set_shader_parameter("hidden_within", to_exit)
		var exposure := EXPOSURE * (TUNNEL_EXPOSURE if to_exit > 0.0 else 1.0)
		_environment.tonemap_exposure = lerpf(exposure, _environment.tonemap_exposure, exp(-delta / ADAPT_S))
	_tell_when_ready(delta)
	if _profile:
		_profile_frame((Time.get_ticks_usec() - t0) / 1000.0, distance)
	_fps_clock += delta
	if _fps_clock >= 10.0:
		_fps_clock = 0.0
		print("ridrs route: %d fps at %.0f m" % [Engine.get_frames_per_second(), distance])


## Draws each shot of the JSON file at `path` and quits: {"shots": [{"distance", "lens": {fovY, height,
## side, yaw, pitch, roll}, "width", "height", "classes", "out"}]}. A shot waits for all of its
## terrain; in classes the sky, the terrain and the road (with all built along it) are flat colours
## (lens.ts' CLASS_COLOURS), unlit, without fog, unsmoothed.
func _capture(path: String) -> void:
	var job = JSON.parse_string(FileAccess.get_file_as_string(path))
	if typeof(job) != TYPE_DICTIONARY:
		push_error("ridrs route: no shots in %s" % path)
		get_tree().quit(1)
		return
	var viewport := SubViewport.new()
	viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	add_child(viewport)
	camera.reparent(viewport, false)
	camera.current = true
	var looks := _look_of(_environment)
	var count := 0
	for shot in job.get("shots", []):
		var distance := maxf(0.0, float(shot["distance"]))
		var classes := bool(shot.get("classes", false))
		viewport.size = Vector2i(int(shot["width"]), int(shot["height"]))
		viewport.msaa_3d = Viewport.MSAA_DISABLED if classes else Viewport.MSAA_4X
		_classes(classes, looks)
		var built: Dictionary = road.at(distance)
		var moved: bool = built["rebuilt"] or _origin == null
		if moved:
			_move_anchor(built["origin"])
			_origin = built["origin"]
			road_node.mesh = built["mesh"]
		var lens: Dictionary = shot["lens"]
		var pose := Road.pose_with(line, _origin, distance, lens)
		camera.fov = rad_to_deg(float(lens["fovY"]))
		camera.global_transform = Transform3D(Basis(pose[1].cross(pose[2]), pose[2], -pose[1]), pose[0])
		for material in _materials():
			material.set_shader_parameter("eye", pose[0])
		if terrain == null:
			road_material.set_shader_parameter("plain", Road.plain_at(line, _origin, distance))
		else:
			var to_exit := _to_tunnel_exit(distance, pose[0])
			terrain_material.set_shader_parameter("hidden_within", to_exit)
			if not classes:
				_environment.tonemap_exposure = EXPOSURE * (TUNNEL_EXPOSURE if to_exit > 0.0 else 1.0)
			# All of the terrain there: tiles read and pieces built until none is left.
			var place := line.at(distance)
			for i in CAPTURE_FRAMES:
				_draw_terrain(place, moved and i == 0)
				_draw_world(place, moved and i == 0)
				await get_tree().process_frame
				if _settled:
					break
		await RenderingServer.frame_post_draw
		await RenderingServer.frame_post_draw
		var image := viewport.get_texture().get_image()
		image.convert(Image.FORMAT_RGB8)
		if image.save_png(str(shot["out"])) != OK:
			push_error("ridrs route: could not write %s" % shot["out"])
			get_tree().quit(1)
			return
		count += 1
	print("ridrs route: %d shots" % count)
	get_tree().quit()


## What the classes change in the environment, to put back.
static func _look_of(environment: Environment) -> Dictionary:
	return {
		"background_mode": environment.background_mode,
		"background_color": environment.background_color,
		"tonemap_mode": environment.tonemap_mode,
		"tonemap_exposure": environment.tonemap_exposure,
		"ssao_enabled": environment.ssao_enabled,
		"fog_enabled": environment.fog_enabled,
		"adjustment_enabled": environment.adjustment_enabled,
	}


## The scene in the classes' flat colours, or as the rider sees it (`looks` from `_look_of`).
func _classes(on: bool, looks: Dictionary) -> void:
	for key in looks:
		_environment.set(key, looks[key])
	var flat := func(colour: Color) -> Vector4:
		return Vector4(colour.r, colour.g, colour.b, 1.0) if on else Vector4.ZERO
	road_material.set_shader_parameter("class_colour", flat.call(CLASS_ROAD))
	if terrain_material != null:
		terrain_material.set_shader_parameter("class_colour", flat.call(CLASS_TERRAIN))
	if building_material != null:
		building_material.set_shader_parameter("class_colour", flat.call(CLASS_BUILDING))
		tree_material.set_shader_parameter("class_colour", flat.call(CLASS_TREE))
	if on:
		_environment.background_mode = Environment.BG_COLOR
		_environment.background_color = CLASS_SKY
		_environment.tonemap_mode = Environment.TONE_MAPPER_LINEAR
		_environment.tonemap_exposure = 1.0
		_environment.ssao_enabled = false
		_environment.fog_enabled = false
		_environment.adjustment_enabled = false


## m from the eye to the exit of the tunnel the rider rides in, less TUNNEL_EXIT_MARGIN; 0 outside.
func _to_tunnel_exit(distance: float, eye: Vector3) -> float:
	for stretch in terrain.tunnels:
		if distance >= stretch[0] and distance <= stretch[1]:
			var exit := Road.point_at(line, _origin, stretch[1])
			return maxf(0.0, exit.distance_to(eye) - TUNNEL_EXIT_MARGIN)
	return 0.0


## Moves the plan's anchor by the step from the frame's old origin to its new one, and tells the
## materials.
func _move_anchor(origin: Road.Origin) -> void:
	if _origin != null and origin != _origin:
		var step := Road.to_local(_origin, origin.latitude, origin.longitude, 0.0)
		_anchor_east += step.x
		_anchor_up += origin.elevation - _origin.elevation
		_anchor_south += step.z
	var fine_at := Vector3(fposmod(_anchor_east, FINE_PERIOD), fposmod(_anchor_up, FINE_PERIOD), fposmod(_anchor_south, FINE_PERIOD))
	var wide_at := Vector3(fposmod(_anchor_east, WIDE_PERIOD), fposmod(_anchor_up, WIDE_PERIOD), fposmod(_anchor_south, WIDE_PERIOD))
	for material in _materials():
		material.set_shader_parameter("anchor_fine", fine_at)
		material.set_shader_parameter("anchor_wide", wide_at)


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
				node.extra_cull_margin = TERRAIN_CULL_MARGIN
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




## The materials that follow the eye and the anchor.
func _materials() -> Array[ShaderMaterial]:
	var out: Array[ShaderMaterial] = []
	for material in [road_material, terrain_material, building_material, tree_material]:
		if material != null:
			out.append(material)
	return out


## The world's tiles around the eye: one built a frame (all of them before the picture is ready),
## each placed in the road's frame; tiles far off dropped. A tile waits for the terrain under it.
func _draw_world(place: PackedFloat64Array, moved: bool) -> void:
	if world == null:
		return
	var latitude := place[0]
	var longitude := place[1]
	var keep := {}
	var built := 0
	var waiting := false
	for layer in world.layers:
		var z := int(layer["zoom"])
		var reach := float(layer["corridor_m"]) + WORLD_BEYOND
		for tile in RouteWorld.tiles_within(latitude, longitude, reach, z):
			var key := Vector3i(tile.x, tile.y, z)
			keep[key] = true
			if _world_tiles.has(key):
				var kept: Dictionary = _world_tiles[key]
				if moved and kept["node"] != null:
					kept["node"].position = Road.to_local(_origin, kept["latitude"], kept["longitude"], 0.0)
				continue
			if built > 0 and _ready_sent:
				waiting = true
				continue
			var made := _world_tile(layer, tile)
			built += 1
			_world_tiles[key] = made
			if made["node"] == null:
				continue
			made["node"].position = Road.to_local(_origin, made["latitude"], made["longitude"], 0.0)
	for key in _world_tiles.keys():
		if not keep.has(key):
			if _world_tiles[key]["node"] != null:
				_world_tiles[key]["node"].queue_free()
			_world_tiles.erase(key)
	_settled = _settled and not waiting and built == 0


## A world tile's node: its buildings as one mesh, its trees as one multimesh, in the frame of the
## tile's centre at sea level; its node null for a tile without features.
func _world_tile(layer: Dictionary, tile: Vector2i) -> Dictionary:
	var z := int(layer["zoom"])
	var features := world.features(layer, tile.x, tile.y)
	var centre := Road.Origin.new(RouteTerrain.latitude_of(tile.y + 0.5, z), RouteTerrain.longitude_of(tile.x + 0.5, z), 0.0)
	var empty := {"node": null}
	if features.is_empty():
		return empty
	var node: GeometryInstance3D
	if layer["name"] == "buildings":
		node = MeshInstance3D.new()
		var vertices := PackedVector3Array()
		var normals := PackedVector3Array()
		var colours := PackedColorArray()
		for b in features:
			var footprint: PackedFloat64Array = b["footprint"]
			_terrain_under(footprint[0], footprint[1])
			var ground := RouteWorld.ground_of(terrain, footprint)
			if is_nan(ground):
				continue
			var plan := PackedVector2Array()
			for i in footprint.size() / 2:
				var p := Road.to_local(centre, footprint[2 * i], footprint[2 * i + 1], 0.0)
				plan.append(Vector2(p.x, p.z))
			RouteWorld.building_into(plan, ground, b["height"], b["roof"], int(b["id"]), vertices, normals, colours)
		if vertices.is_empty():
			node.free()
			return empty
		var arrays := []
		arrays.resize(Mesh.ARRAY_MAX)
		arrays[Mesh.ARRAY_VERTEX] = vertices
		arrays[Mesh.ARRAY_NORMAL] = normals
		arrays[Mesh.ARRAY_COLOR] = colours
		var mesh := ArrayMesh.new()
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
		(node as MeshInstance3D).mesh = mesh
		node.material_override = building_material
	else:
		node = MultiMeshInstance3D.new()
		var multimesh := MultiMesh.new()
		multimesh.transform_format = MultiMesh.TRANSFORM_3D
		multimesh.use_custom_data = true
		multimesh.mesh = _tree_mesh
		var placed: Array = []
		for t in features:
			_terrain_under(t["latitude"], t["longitude"])
			var ground := terrain.height_at(t["latitude"], t["longitude"])
			if not is_nan(ground):
				placed.append([t, ground])
		multimesh.instance_count = placed.size()
		for i in placed.size():
			var t: Dictionary = placed[i][0]
			var p := Road.to_local(centre, t["latitude"], t["longitude"], placed[i][1])
			var crown: float = t["crown"]
			multimesh.set_instance_transform(i, Transform3D(Basis.from_scale(Vector3(crown, t["height"], crown)), p))
			multimesh.set_instance_custom_data(i, Color(RouteWorld._hash(int(t["id"])), 0.0, 0.0, 0.0))
		(node as MultiMeshInstance3D).multimesh = multimesh
		node.material_override = tree_material
	node.extra_cull_margin = TERRAIN_CULL_MARGIN
	world_node.add_child(node)
	return {"node": node, "latitude": centre.latitude, "longitude": centre.longitude}


## Reads the terrain's tiles under a place up to zoom 15, so the world stands on its finest heights.
func _terrain_under(latitude: float, longitude: float) -> void:
	for z in terrain.zooms:
		if z > 15:
			continue
		var f := RouteTerrain.tile_xy(latitude, longitude, z)
		if not terrain.tried(z, floori(f.x), floori(f.y)):
			terrain.load_tile(z, floori(f.x), floori(f.y))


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


## The world around a place for the parity check, as world.ts reads it: each building's id, height,
## roof, corners and ground; each tree's id, place, height and crown.
func _check_world(place: PackedFloat64Array) -> Dictionary:
	var found := world.around(place[0], place[1], 400.0)
	var buildings: Array = []
	for b in found["buildings"]:
		var footprint: PackedFloat64Array = b["footprint"]
		for i in footprint.size() / 2:
			_terrain_under(footprint[2 * i], footprint[2 * i + 1])
		var ground := RouteWorld.ground_of(terrain, footprint)
		buildings.append([b["id"], b["height"], b["roof"], footprint.size() / 2, null if is_nan(ground) else ground])
	var trees: Array = []
	for t in found["trees"]:
		trees.append([t["id"], t["latitude"], t["longitude"], t["height"], t["crown"]])
	return {"buildings": buildings, "trees": trees}


static func _xyz(v: Vector3) -> Array:
	return [v.x, v.y, v.z]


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
	var check_lens: Dictionary = JSON.parse_string(str(args.get("lens", "{}")))
	var out := {"length": line.track.length, "points": line.track.latitudes.size(), "at": []}
	for d in distances:
		var place := line.at(d)
		var origin := Road.Origin.new(place[0], place[1], place[2])
		var view := Road.camera_at(line, origin, d)
		var mesh := Road.MeshBuilder.new()
		Road.road_into(mesh, line, origin, d, d + 200.0, structures)
		var lens := Road.pose_with(line, origin, d, check_lens)
		var entry := {
			"lens": {"eye": _xyz(lens[0]), "forward": _xyz(lens[1]), "up": _xyz(lens[2])},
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
			if world != null:
				entry["world"] = _check_world(place)
		out["at"].append(entry)
	if terrain != null:
		out["tunnels"] = terrain.tunnels
		out["bridges"] = terrain.bridges
	var file := FileAccess.open(args["check"], FileAccess.WRITE)
	file.store_string(JSON.stringify(out))
	file.close()
