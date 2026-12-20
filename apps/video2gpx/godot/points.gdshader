// SPDX-License-Identifier: AGPL-3.0-or-later
// MapAnything points (ADR 0229). UV carries the colour: red + 256 × green, blue.
shader_type spatial;
render_mode unshaded, cull_disabled, fog_disabled;

uniform float size = 3.0;

void vertex() {
  POINT_SIZE = size;
}

void fragment() {
  vec3 srgb = vec3(mod(UV.x, 256.0), floor(UV.x / 256.0), UV.y) / 255.0;
  // The colours come from video frames in sRGB. Albedo is linear.
  ALBEDO = pow(srgb, vec3(2.2));
}
