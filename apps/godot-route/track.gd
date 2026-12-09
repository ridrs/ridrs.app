# SPDX-License-Identifier: AGPL-3.0-or-later
class_name RouteTrack
extends RefCounted
## The route as the rider follows it, as @ridrs/ride's `parseRouteLine` and `buildTrack` read a GPX:
## every track point with a position, in order; a point without an elevation takes the last one
## known (the first known for the points before it); a point at the same place as the one before is
## left out. Each point at its distance along the path, great-circle (haversine) metres.

const EARTH_RADIUS := 6371008.8

var latitudes := PackedFloat64Array()
var longitudes := PackedFloat64Array()
var elevations := PackedFloat64Array()
var distances := PackedFloat64Array()
## m from the first point to the last.
var length := 0.0


## The track of a GPX file; null with fewer than two points.
static func from_gpx(path: String) -> RouteTrack:
	var parser := XMLParser.new()
	if parser.open(path) != OK:
		push_error("ridrs route: cannot read %s" % path)
		return null
	var lats := PackedFloat64Array()
	var lons := PackedFloat64Array()
	var eles := []
	var in_point := false
	var in_ele := false
	var ele_text := ""
	var lat := 0.0
	var lon := 0.0
	while parser.read() == OK:
		match parser.get_node_type():
			XMLParser.NODE_ELEMENT:
				var name := parser.get_node_name()
				if name == "trkpt":
					lat = float(parser.get_named_attribute_value_safe("lat"))
					lon = float(parser.get_named_attribute_value_safe("lon"))
					in_point = parser.get_named_attribute_value_safe("lat").is_valid_float() \
						and parser.get_named_attribute_value_safe("lon").is_valid_float()
					ele_text = ""
					if parser.is_empty():
						if in_point:
							lats.append(lat)
							lons.append(lon)
							eles.append(null)
						in_point = false
				elif name == "ele" and in_point:
					in_ele = true
			XMLParser.NODE_TEXT:
				if in_ele:
					ele_text += parser.get_node_data()
			XMLParser.NODE_ELEMENT_END:
				var name := parser.get_node_name()
				if name == "ele":
					in_ele = false
				elif name == "trkpt":
					if in_point:
						lats.append(lat)
						lons.append(lon)
						var text := ele_text.strip_edges()
						eles.append(float(text) if text.is_valid_float() else null)
					in_point = false
	var track := RouteTrack.new()
	var elevation := 0.0
	for e in eles:
		if e != null:
			elevation = e
			break
	for i in lats.size():
		if eles[i] != null:
			elevation = eles[i]
		var last := track.latitudes.size() - 1
		if last >= 0 and track.latitudes[last] == lats[i] and track.longitudes[last] == lons[i]:
			continue
		track.latitudes.append(lats[i])
		track.longitudes.append(lons[i])
		track.elevations.append(elevation)
	if track.latitudes.size() < 2:
		push_error("ridrs route: %s has fewer than two track points" % path)
		return null
	track.distances.append(0.0)
	for i in range(1, track.latitudes.size()):
		track.distances.append(track.distances[i - 1] + track._haversine(i - 1, i))
	track.length = track.distances[track.distances.size() - 1]
	return track


func _haversine(a: int, b: int) -> float:
	var d_lat := deg_to_rad(latitudes[b] - latitudes[a])
	var d_lon := deg_to_rad(longitudes[b] - longitudes[a])
	var h := sin(d_lat / 2) ** 2 \
		+ cos(deg_to_rad(latitudes[a])) * cos(deg_to_rad(latitudes[b])) * sin(d_lon / 2) ** 2
	return 2 * EARTH_RADIUS * asin(minf(1.0, sqrt(h)))


## The last point at or before `distance`.
func _segment_at(distance: float) -> int:
	var low := 0
	var high := distances.size() - 1
	while low < high:
		var middle := ceili((low + high) / 2.0)
		if distances[middle] <= distance:
			low = middle
		else:
			high = middle - 1
	return low


## The place at `distance` (held at the ends), written to `out` at `at`: latitude, longitude, elevation.
func place_into(distance: float, out: PackedFloat64Array, at: int) -> void:
	var d := clampf(distance, 0.0, length)
	var i := _segment_at(d)
	if i + 1 >= distances.size():
		out[at] = latitudes[i]
		out[at + 1] = longitudes[i]
		out[at + 2] = elevations[i]
		return
	var from := distances[i]
	var to := distances[i + 1]
	var f := clampf((d - from) / (to - from), 0.0, 1.0) if to > from else 0.0
	out[at] = latitudes[i] + (latitudes[i + 1] - latitudes[i]) * f
	out[at + 1] = longitudes[i] + (longitudes[i + 1] - longitudes[i]) * f
	out[at + 2] = elevations[i] + (elevations[i + 1] - elevations[i]) * f
