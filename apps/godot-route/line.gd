# SPDX-License-Identifier: AGPL-3.0-or-later
extends RefCounted
## The line the road is drawn along, as @ridrs/road-view's `SmoothLine` (ADR 0160): the GPX sampled
## every metre of its distance, its place smoothed with a Gaussian of σ 6 m and its height of σ 25 m,
## continued beyond the route's ends by its point reflection; between samples a Catmull-Rom curve.

const SIGMA := 6.0
const ELEVATION_SIGMA := 25.0
const RouteTrack = preload("res://track.gd")

const CHUNK := 256
const CHUNKS := 32
const PER_DEGREE := PI / 180.0 * RouteTrack.EARTH_RADIUS

var track: RouteTrack
var _place: PackedFloat64Array
var _height: PackedFloat64Array
var _reach: int
var _cache := {}
var _order: Array[int] = []


func _init(of: RouteTrack) -> void:
	track = of
	_place = _kernel(SIGMA)
	_height = _kernel(ELEVATION_SIGMA)
	_reach = (_height.size() - 1) / 2


static func _kernel(sigma: float) -> PackedFloat64Array:
	var reach := ceili(3 * sigma)
	var weights := PackedFloat64Array()
	weights.resize(2 * reach + 1)
	var sum := 0.0
	for k in range(-reach, reach + 1):
		var weight := exp(-0.5 * (k / sigma) ** 2)
		weights[k + reach] = weight
		sum += weight
	for i in weights.size():
		weights[i] /= sum
	return weights


## The GPX at `distance`, continued beyond its ends by its point reflection.
func _raw_into(distance: float, out: PackedFloat64Array, at: int) -> void:
	var length := track.length
	if distance >= 0 and distance <= length:
		track.place_into(distance, out, at)
		return
	var end := 0.0 if distance < 0 else length
	var mirrored := PackedFloat64Array([0, 0, 0])
	var here := PackedFloat64Array([0, 0, 0])
	track.place_into(minf(length, maxf(0.0, 2 * end - distance)), mirrored, 0)
	track.place_into(end, here, 0)
	for c in 3:
		out[at + c] = 2 * here[c] - mirrored[c]


func _chunk_at(index: int) -> PackedFloat64Array:
	if _cache.has(index):
		_order.erase(index)
		_order.append(index)
		return _cache[index]
	var first := index * CHUNK
	var count := CHUNK + 2 * _reach
	var raws := PackedFloat64Array()
	raws.resize(count * 3)
	for j in count:
		_raw_into(first - _reach + j, raws, j * 3)
	var samples := PackedFloat64Array()
	samples.resize(CHUNK * 3)
	var place_reach := (_place.size() - 1) / 2
	for i in CHUNK:
		var latitude := 0.0
		var longitude := 0.0
		var elevation := 0.0
		for k in range(-place_reach, place_reach + 1):
			var r := (i + _reach + k) * 3
			var weight := _place[k + place_reach]
			latitude += weight * raws[r]
			longitude += weight * raws[r + 1]
		for k in range(-_reach, _reach + 1):
			elevation += _height[k + _reach] * raws[(i + _reach + k) * 3 + 2]
		samples[i * 3] = latitude
		samples[i * 3 + 1] = longitude
		samples[i * 3 + 2] = elevation
	_cache[index] = samples
	_order.append(index)
	if _order.size() > CHUNKS:
		_cache.erase(_order.pop_front())
	return samples


## The sample at whole metre `k`: latitude, longitude, elevation.
func sample(k: int) -> PackedFloat64Array:
	var index := floori(k / float(CHUNK))
	var samples := _chunk_at(index)
	var i := (k - index * CHUNK) * 3
	return PackedFloat64Array([samples[i], samples[i + 1], samples[i + 2]])


## The line at `distance` m: latitude, longitude, elevation.
func at(distance: float) -> PackedFloat64Array:
	var k := floori(distance)
	var t := distance - k
	var b := sample(k)
	if t == 0:
		return b
	var a := sample(k - 1)
	var c := sample(k + 1)
	var d := sample(k + 2)
	var out := PackedFloat64Array([0, 0, 0])
	for i in 3:
		var p0 := a[i]
		var p1 := b[i]
		var p2 := c[i]
		var p3 := d[i]
		out[i] = p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)))
	return out


## The direction at whole metre `k` seen from above: a unit vector, m east (x) and north (y).
func _heading_at_sample(k: int) -> Vector2:
	var a := sample(k - 1)
	var b := sample(k + 1)
	var east := (b[1] - a[1]) * PER_DEGREE * cos(deg_to_rad(b[0]))
	var north := (b[0] - a[0]) * PER_DEGREE
	var length := sqrt(east * east + north * north)
	return Vector2(0, 1) if length < 1e-9 else Vector2(east / length, north / length)


## The direction at `distance` m seen from above: a unit vector, m east (x) and north (y).
func heading(distance: float) -> Vector2:
	var k := floori(distance)
	var f := distance - k
	var a := _heading_at_sample(k)
	if f == 0:
		return a
	var b := _heading_at_sample(k + 1)
	var east := a.x + (b.x - a.x) * f
	var north := a.y + (b.y - a.y) * f
	var length := sqrt(east * east + north * north)
	return a if length < 1e-9 else Vector2(east / length, north / length)


## The degrees the line turns over the metre around whole metre `k`, either way.
func turn(k: int) -> float:
	var a := _heading_at_sample(k - 1)
	var b := _heading_at_sample(k + 1)
	return absf(atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y)) * 90.0 / PI
