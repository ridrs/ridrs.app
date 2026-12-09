// SPDX-License-Identifier: AGPL-3.0-or-later
// The terrain (ADR 0163): a piece's vertices in the frame of its centre at sea level, placed in the
// road's frame by its node; coloured by height and slope, lit by the sun, fogged.
shader_type spatial;
render_mode unshaded, cull_disabled, fog_disabled;

#include "res://air.gdshaderinc"

uniform vec3 horizon;
uniform float fog;

varying vec3 place;
varying vec3 facing;
varying float elevation;

void vertex() {
	elevation = VERTEX.y;
	facing = NORMAL;
	place = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	VERTEX.y -= fall(place, CAMERA_POSITION_WORLD);
}

void fragment() {
	vec3 n = normalize(facing);
	float steep = 1.0 - n.y;
	// Woods and meadows below the tree line, alpine meadow above, rock where steep, snow up high.
	vec3 low = mix(vec3(0.27, 0.40, 0.20), vec3(0.36, 0.50, 0.25), smoothstep(400.0, 1200.0, elevation));
	vec3 ground = mix(low, vec3(0.50, 0.55, 0.33), smoothstep(1800.0, 2200.0, elevation));
	ground = mix(ground, vec3(0.52, 0.50, 0.47), smoothstep(0.25, 0.45, steep));
	float snow = smoothstep(2700.0, 3000.0, elevation) * (1.0 - smoothstep(0.35, 0.55, steep));
	ground = mix(ground, vec3(0.94, 0.95, 0.97), snow);
	float light = 0.55 + 0.45 * max(0.0, dot(n, normalize(SUN)));
	ALBEDO = linear(mix(ground * light, horizon, air(place, CAMERA_POSITION_WORLD, fog)));
}
