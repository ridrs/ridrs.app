# SPDX-License-Identifier: AGPL-3.0-or-later
extends RefCounted
## The road kept around the rider, as the road view's RoadWindow: rebuilt once they moved
## REBUILD_AFTER m from where it was built, the next one built ahead meanwhile, SLICE m a frame
## (road.gd builds its pieces).

const Road = preload("res://road.gd")
const SmoothLine = preload("res://line.gd")

var line: SmoothLine
var structures: Road.Structures
var current: Builder = null
var next: Builder = null

func _init(of: SmoothLine, stretches: Road.Structures) -> void:
	line = of
	structures = stretches


func _valid(builder: Builder, distance: float) -> bool:
	return builder != null and distance >= builder.at and distance - builder.at < Road.REBUILD_AFTER


## The road for `distance`; `rebuilt` when it changed to another one.
func at(distance: float) -> Dictionary:
	var rebuilt := false
	var built := 0.0
	if not _valid(current, distance):
		var builder := next if next != null and _valid(next, distance) else Builder.new(line, distance, structures)
		built += builder.work(INF)
		current = builder
		next = null
		rebuilt = true
	var next_at := current.at + Road.REBUILD_AFTER
	if next_at < line.track.length and (next == null or next.at != next_at):
		next = Builder.new(line, next_at, structures)
	if not rebuilt and next != null and not next.done():
		built += next.work(Road.SLICE)
	return {"origin": current.origin, "mesh": current.result, "rebuilt": rebuilt, "built": built,
		"from": current.from, "to": current.to}


## The road for the rider from `at` m on, built a slice at a time: from BEHIND m behind to
## AHEAD + REBUILD_AFTER m ahead, its ends on the route's grid.
class Builder:
	var line: SmoothLine
	var at: float
	var origin: Road.Origin
	var from: float
	var to: float
	var structures: Road.Structures
	var mesh := Road.MeshBuilder.new()
	var cursor: float
	var last: Road.Section = null
	var result: ArrayMesh = null

	func _init(of: SmoothLine, distance: float, stretches: Road.Structures) -> void:
		line = of
		at = distance
		structures = stretches
		var place := line.at(clampf(distance, 0.0, line.track.length))
		origin = Road.Origin.new(place[0], place[1], place[2])
		from = maxf(0.0, floorf((distance - Road.BEHIND) / Road.STEP) * Road.STEP)
		to = minf(line.track.length, ceilf((distance + Road.AHEAD + Road.REBUILD_AFTER) / Road.STEP) * Road.STEP)
		cursor = from

	func done() -> bool:
		return result != null

	## Builds up to `metres` m more; returns how many it built.
	func work(metres: float) -> float:
		if result != null:
			return 0.0
		var start := cursor
		var end := minf(to, start + metres)
		var fresh: Array[Road.Section] = []
		for section in Road.sections(line, origin, start, end):
			if last == null or section.distance > last.distance:
				fresh.append(section)
		var all: Array[Road.Section] = []
		if last != null:
			all.append(last)
		all.append_array(fresh)
		Road._road(mesh, all, structures)
		if not fresh.is_empty():
			last = fresh[-1]
		for d in Road.posts_between(start, end):
			if d > start or start == from:
				Road._post(mesh, Road.section_at(line, origin, d))
		cursor = end
		if end >= to:
			result = mesh.build()
		return end - start
