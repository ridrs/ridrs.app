// SPDX-License-Identifier: AGPL-3.0-or-later
// The world along the route (ADR 0168): buildings and trees, their colours in the mesh (sRGB), lit by
// the sun. Their places in the road's frame; the earth falls away below the eye as under the terrain,
// in the model's units, so a tree's instance scale keeps it on the ground.
shader_type spatial;

#include "res://air.gdshaderinc"

// The share of light a surface reflects as a mirror would (Godot's SPECULAR): needles reflect
// almost none, or a cone lit at a grazing angle burns out white.
uniform float sheen = 0.5;

varying vec3 place;
varying float tint;

void vertex() {
	place = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	VERTEX.y -= fall(place) / max(length(MODEL_MATRIX[1].xyz), 1e-3);
	tint = INSTANCE_CUSTOM.x;
}

void fragment() {
	vec3 colour = linear(COLOR.rgb) * (0.85 + 0.3 * tint);
	colour *= 0.92 + 0.16 * mix(0.5, fine(place.xz, 1.5), near(place, 300.0));
	ALBEDO = colour;
	ROUGHNESS = 0.9;
	SPECULAR = sheen;
	if (class_colour.a > 0.5) {
		ALBEDO = vec3(0.0);
		SPECULAR = 0.0;
		METALLIC = 0.0;
		ROUGHNESS = 1.0;
		EMISSION = class_colour.rgb;
	}
}
