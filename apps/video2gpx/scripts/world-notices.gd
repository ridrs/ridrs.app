# SPDX-License-Identifier: AGPL-3.0-or-later
extends SceneTree

# Use the notices from the exact Godot installation that produced the export.
func _init() -> void:
	var file := FileAccess.open(OS.get_cmdline_user_args()[0], FileAccess.WRITE)
	if not file:
		quit(1)
		return
	file.store_line(Engine.get_license_text())
	for component in Engine.get_copyright_info():
		file.store_line("\n" + component.name)
		for part in component.parts:
			file.store_line("\n".join(part.copyright))
			file.store_line(part.license)
	var licenses := Engine.get_license_info()
	for key in licenses:
		file.store_line("\n" + key + "\n" + licenses[key])
	file.close()
	quit()
