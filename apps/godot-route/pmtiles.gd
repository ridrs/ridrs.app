# SPDX-License-Identifier: AGPL-3.0-or-later
class_name PMTiles
extends RefCounted
## A PMTiles v3 file read by byte ranges (https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md):
## its header, its metadata and the tiles asked for, through the root and leaf directories.

const COMPRESSION_NONE := 1
const COMPRESSION_GZIP := 2

var _file: FileAccess
var _root_offset := 0
var _root_length := 0
var _metadata_offset := 0
var _metadata_length := 0
var _leaf_offset := 0
var _data_offset := 0
var _internal_compression := 0
var _tile_compression := 0
var _directories := {}


## The file at `path`; null if it is no PMTiles v3 file.
static func open(path: String) -> PMTiles:
	var file := FileAccess.open(path, FileAccess.READ)
	if file == null:
		push_error("ridrs route: cannot read %s" % path)
		return null
	var header := file.get_buffer(127)
	if header.size() < 127 or header.slice(0, 7).get_string_from_ascii() != "PMTiles" or header[7] != 3:
		push_error("ridrs route: %s is no PMTiles v3 file" % path)
		return null
	var tiles := PMTiles.new()
	tiles._file = file
	tiles._root_offset = header.decode_u64(8)
	tiles._root_length = header.decode_u64(16)
	tiles._metadata_offset = header.decode_u64(24)
	tiles._metadata_length = header.decode_u64(32)
	tiles._leaf_offset = header.decode_u64(40)
	tiles._data_offset = header.decode_u64(56)
	tiles._internal_compression = header[97]
	tiles._tile_compression = header[98]
	return tiles


func _read(offset: int, length: int) -> PackedByteArray:
	_file.seek(offset)
	return _file.get_buffer(length)


static func _inflate(bytes: PackedByteArray, compression: int) -> PackedByteArray:
	if compression == COMPRESSION_GZIP:
		return bytes.decompress_dynamic(-1, FileAccess.COMPRESSION_GZIP)
	return bytes


## The metadata, parsed from its JSON.
func metadata() -> Dictionary:
	var text := _inflate(_read(_metadata_offset, _metadata_length), _internal_compression).get_string_from_utf8()
	var parsed = JSON.parse_string(text)
	return parsed if parsed is Dictionary else {}


## The tile id of z/x/y: the tiles of the zooms before, then the Hilbert curve's index at zoom z.
static func tile_id(z: int, x: int, y: int) -> int:
	var acc := 0
	for i in z:
		acc += 1 << (2 * i)
	var n := 1 << z
	var d := 0
	var px := x
	var py := y
	var s := n >> 1
	while s > 0:
		var rx := 1 if (px & s) > 0 else 0
		var ry := 1 if (py & s) > 0 else 0
		d += s * s * ((3 * rx) ^ ry)
		if ry == 0:
			if rx == 1:
				px = s - 1 - px
				py = s - 1 - py
			var t := px
			px = py
			py = t
		s >>= 1
	return acc + d


static func _varint(bytes: PackedByteArray, at: Array) -> int:
	var value := 0
	var shift := 0
	while true:
		var byte := bytes[at[0]]
		at[0] += 1
		value |= (byte & 0x7F) << shift
		if byte < 0x80:
			return value
		shift += 7
	return value


## A directory's entries: [ids, run lengths, lengths, offsets].
func _directory(offset: int, length: int) -> Array:
	if _directories.has(offset):
		return _directories[offset]
	var bytes := _inflate(_read(offset, length), _internal_compression)
	var at := [0]
	var count := _varint(bytes, at)
	var ids := PackedInt64Array()
	var runs := PackedInt64Array()
	var lengths := PackedInt64Array()
	var offsets := PackedInt64Array()
	ids.resize(count)
	runs.resize(count)
	lengths.resize(count)
	offsets.resize(count)
	var last := 0
	for i in count:
		last += _varint(bytes, at)
		ids[i] = last
	for i in count:
		runs[i] = _varint(bytes, at)
	for i in count:
		lengths[i] = _varint(bytes, at)
	for i in count:
		var value := _varint(bytes, at)
		offsets[i] = offsets[i - 1] + lengths[i - 1] if value == 0 and i > 0 else value - 1
	var entries := [ids, runs, lengths, offsets]
	_directories[offset] = entries
	return entries


## The tile's bytes, decompressed; empty where the file has none.
func tile(z: int, x: int, y: int) -> PackedByteArray:
	var id := tile_id(z, x, y)
	var offset := _root_offset
	var length := _root_length
	for depth in 4:
		var entries := _directory(offset, length)
		var ids: PackedInt64Array = entries[0]
		# The last entry whose id is at most the tile's.
		var low := 0
		var high := ids.size() - 1
		var found := -1
		while low <= high:
			var middle := (low + high) >> 1
			if ids[middle] <= id:
				found = middle
				low = middle + 1
			else:
				high = middle - 1
		if found < 0:
			return PackedByteArray()
		var run: int = entries[1][found]
		if run == 0:
			offset = _leaf_offset + entries[3][found]
			length = entries[2][found]
			continue
		if id - ids[found] >= run:
			return PackedByteArray()
		return _inflate(_read(_data_offset + entries[3][found], entries[2][found]), _tile_compression)
	return PackedByteArray()
