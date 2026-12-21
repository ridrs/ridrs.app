# SPDX-License-Identifier: AGPL-3.0-or-later
extends Node3D

# Video2GPX owns the generated triangles and camera. Only the visible corridor
# needs to live in the WebAssembly heap at the same time.
var source: JavaScriptObject
var material := ShaderMaterial.new()
var loaded := {}
var pending := PackedInt32Array()
var revision := -1
var scene_id := 0
var first_frame := true
var last_size := Vector2i.ZERO
var last_pose := -1
var path_revision := 0
var flight_path := MeshInstance3D.new()
# MapAnything points (ADR 0229), optionally without the landscape.
var points := MeshInstance3D.new()
var point_material := ShaderMaterial.new()
var points_revision := 0
var show_terrain := true
@onready var camera: Camera3D = $Camera

func _ready() -> void:
	material.shader = preload("res://surface.gdshader")
	var ink := ShaderMaterial.new()
	ink.shader = preload("res://flight_path.gdshader")
	flight_path.material_override = ink
	add_child(flight_path)
	point_material.shader = preload("res://points.gdshader")
	points.material_override = point_material
	add_child(points)
	source = JavaScriptBridge.get_interface("videoWorld")

func _process(_delta: float) -> void:
	if source == null:
		return
	# Keep the last frame on screen while the user is inspecting a static view.
	var size := get_window().size
	var changed: bool = source.view != last_pose or size != last_size
	RenderingServer.render_loop_enabled = changed or not pending.is_empty() or first_frame
	if not RenderingServer.render_loop_enabled:
		return
	if changed:
		last_size = size
		last_pose = source.view
		flight_path.visible = source.showPath
		if flight_path.visible and path_revision != source.pathRevision:
			path_revision = source.pathRevision
			var mesh := ImmediateMesh.new()
			mesh.surface_begin(Mesh.PRIMITIVE_TRIANGLES)
			add_path(mesh, source.path, Color.WHITE)
			add_path(mesh, source.connections, Color.BLACK)
			mesh.surface_end()
			flight_path.mesh = mesh
		if source.showTerrain != show_terrain:
			show_terrain = source.showTerrain
			for tile in loaded.values():
				tile.visible = show_terrain
		point_material.set_shader_parameter("size", float(source.pointSize))
		if points_revision != source.pointsRevision:
			points_revision = source.pointsRevision
			points.mesh = point_mesh()
		var pose: JavaScriptObject = source.pose
		camera.position = Vector3(pose.x, pose.y, pose.z)
		camera.fov = source.fov
		var axes = source.axes
		if axes == null:
			camera.rotation = Vector3(pose.pitch, -pose.yaw, 0)
		else:
			# Rows of world-to-camera R are right, down and forward.
			camera.basis = Basis(axis(axes["0"]), -axis(axes["1"]), -axis(axes["2"])).orthonormalized()
	# Range IDs are local to one mesh. A stage switch invalidates all of them,
	# even when the camera and tile indices are unchanged.
	if source.scene != scene_id:
		scene_id = source.scene
		for tile in loaded.values():
			tile.queue_free()
		loaded.clear()
		first_frame = true
	if source.revision != revision:
		revision = source.revision
		select_tiles()
	var start := Time.get_ticks_usec()
	while not pending.is_empty():
		var id := pending[pending.size() - 1]
		pending.resize(pending.size() - 1)
		add_tile(id)
		if Time.get_ticks_usec() - start > 8000:
			break
	if first_frame and pending.is_empty():
		first_frame = false
		var rendered := scene_id
		await RenderingServer.frame_post_draw
		if source.scene == rendered:
			source.ready()

# Expand each pair in the shader. WebGL line primitives are only one pixel wide.
const PATH_CORNERS := [Vector2.ZERO, Vector2.DOWN, Vector2.RIGHT, Vector2.RIGHT, Vector2.DOWN, Vector2.ONE]

func add_path(mesh: ImmediateMesh, buffer: JavaScriptObject, color: Color) -> void:
	var points := JavaScriptBridge.js_buffer_to_packed_byte_array(buffer).to_vector3_array()
	mesh.surface_set_color(color)
	for i in range(0, points.size(), 2):
		mesh.surface_set_normal(points[i].direction_to(points[i + 1]))
		for corner in PATH_CORNERS:
			mesh.surface_set_uv(corner)
			mesh.surface_add_vertex(points[i + int(corner.x)])

func select_tiles() -> void:
	var visible := JavaScriptBridge.js_buffer_to_packed_byte_array(source.visible).to_int32_array()
	var keep := {}
	pending.clear()
	for id in visible:
		keep[id] = true
		if not loaded.has(id):
			pending.append(id)
	for id in loaded.keys():
		if not keep.has(id):
			loaded[id].queue_free()
			loaded.erase(id)

func add_tile(id: int) -> void:
	var tile: JavaScriptObject = source.mesh(id)
	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = JavaScriptBridge.js_buffer_to_packed_byte_array(tile.positions).to_vector3_array()
	arrays[Mesh.ARRAY_TEX_UV] = JavaScriptBridge.js_buffer_to_packed_byte_array(tile.slopes).to_vector2_array()
	arrays[Mesh.ARRAY_TEX_UV2] = JavaScriptBridge.js_buffer_to_packed_byte_array(tile.surface).to_vector2_array()
	# Alpha is coverage of a classified land sample.
	if tile.cover != null:
		var rgba := JavaScriptBridge.js_buffer_to_packed_byte_array(tile.cover)
		var colors := PackedColorArray()
		colors.resize(rgba.size() / 4)
		for i in colors.size():
			var k := 4 * i
			colors[i] = Color8(rgba[k], rgba[k+1], rgba[k+2], rgba[k+3])
		arrays[Mesh.ARRAY_COLOR] = colors
	arrays[Mesh.ARRAY_INDEX] = JavaScriptBridge.js_buffer_to_packed_byte_array(tile.indices).to_int32_array()
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	var instance := MeshInstance3D.new()
	instance.mesh = mesh
	instance.material_override = material
	instance.visible = show_terrain
	add_child(instance)
	loaded[id] = instance


func point_mesh() -> ArrayMesh:
	var positions := JavaScriptBridge.js_buffer_to_packed_byte_array(source.points).to_vector3_array()
	if positions.is_empty():
		return null
	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = positions
	arrays[Mesh.ARRAY_TEX_UV] = JavaScriptBridge.js_buffer_to_packed_byte_array(source.pointColors).to_vector2_array()
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_POINTS, arrays)
	return mesh


func axis(row: JavaScriptObject) -> Vector3:
	return Vector3(row["0"], row["1"], row["2"])
