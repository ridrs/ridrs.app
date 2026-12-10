// SPDX-License-Identifier: AGPL-3.0-or-later
// The terrain (ADR 0163, 0167): a piece's vertices in the frame of its centre at sea level, placed in
// the road's frame by its node; lit by the sun. Meadow and wood below the tree line, alpine meadow
// above, rock where steep, snow up high, each edge broken by noise fixed to the ground.
shader_type spatial;
render_mode cull_disabled;

#include "res://air.gdshaderinc"

/// In a tunnel, m from the eye to its exit: the terrain nearer than that lies in the mountain the
/// tunnel runs through, and where the elevation model draws it lower than the vault, inside the tube.
uniform float hidden_within = 0.0;

varying vec3 place;
varying vec3 up;
varying float elevation;

void vertex() {
	elevation = VERTEX.y;
	place = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	up = (MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz;
	VERTEX.y -= fall(place);
}

void fragment() {
	// Seen from below the ground: the eye is in a tunnel, under a hill the elevation model draws
	// lower than the vault.
	if (dot(up, eye - place) < 0.0 || distance(place, eye) < hidden_within) {
		discard;
	}
	vec3 n = normalize((INV_VIEW_MATRIX * vec4(NORMAL, 0.0)).xyz);
	if (n.y < 0.0) {
		n = -n;
	}
	vec2 plan = place.xz;
	float steep = 1.0 - n.y;
	float large = wide(plan, 0.001953125);
	float middle = wide(plan, 0.015625);
	float small = mix(0.5, fine_around(place, n, 0.25), near(place, 600.0));
	float lift = (large - 0.5) * 300.0 + (middle - 0.5) * 80.0;
	float height = elevation + lift;

	vec3 meadow = mix(vec3(0.20, 0.34, 0.10), vec3(0.31, 0.43, 0.15), middle);
	vec3 wood = vec3(0.09, 0.16, 0.07);
	float woods = smoothstep(0.48, 0.56, large * 0.6 + middle * 0.4) * (1.0 - smoothstep(1700.0, 1950.0, height))
		* (1.0 - smoothstep(0.55, 0.7, steep));
	vec3 ground = mix(meadow, wood, woods);
	vec3 alpine = mix(vec3(0.36, 0.42, 0.20), vec3(0.46, 0.44, 0.29), middle);
	ground = mix(ground, alpine, smoothstep(1900.0, 2250.0, height));
	vec3 rock = mix(vec3(0.38, 0.36, 0.33), vec3(0.52, 0.50, 0.46), middle);
	float rocky = smoothstep(0.28, 0.42, steep + (small - 0.5) * 0.15 + smoothstep(2400.0, 2900.0, height) * 0.15);
	ground = mix(ground, rock, rocky);
	float snow = smoothstep(2650.0, 2950.0, height) * (1.0 - smoothstep(0.38, 0.6, steep + (small - 0.5) * 0.2));
	ground = mix(ground, vec3(0.93, 0.94, 0.96), snow);
	ground *= 0.88 + 0.24 * small;

	ALBEDO = linear(ground);
	ROUGHNESS = mix(0.95, 0.55, snow);
	NORMAL = normalize((VIEW_MATRIX * vec4(n, 0.0)).xyz);
	if (class_colour.a > 0.5) {
		ALBEDO = vec3(0.0);
		SPECULAR = 0.0;
		METALLIC = 0.0;
		ROUGHNESS = 1.0;
		EMISSION = class_colour.rgb;
	}
}
