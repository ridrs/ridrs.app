// SPDX-License-Identifier: AGPL-3.0-or-later
// The road, its banks and the plain (geometry.ts' `groundAt`): the ground's outer edges and the
// plain lie at the frame's plain. CUSTOM0 holds the road's right vector (x, z) and the vertex's ground.
shader_type spatial;
render_mode unshaded, cull_disabled, fog_disabled;

#include "res://air.gdshaderinc"

uniform float plain;
uniform float banks;
uniform vec3 horizon;
uniform float fog;
/// Each vertex moves this share of the way to the eye: the same pixel, a little nearer, so the
/// road wins over the terrain 0.1 m under it far off (the road view's polygon offset).
uniform float nearer = 0.002;

varying vec3 shade;
varying vec3 place;

void vertex() {
	vec3 p = VERTEX;
	float ground = CUSTOM0.z;
	if (ground == 2.0) {
		p.y = plain;
	} else if (ground != 0.0 && banks > 0.5) {
		float height = max(0.0, p.y + 0.05 - plain);
		float out_ = ground * (30.0 + height * 1.5);
		p = vec3(p.x + CUSTOM0.x * out_, plain, p.z + CUSTOM0.y * out_);
	}
	shade = COLOR.rgb;
	place = p;
	vec3 eye = CAMERA_POSITION_WORLD;
	p.y -= fall(p, eye);
	VERTEX = mix(p, eye, nearer);
}

void fragment() {
	vec3 normal = normalize(cross(dFdx(place), dFdy(place)));
	float light = 0.78 + 0.22 * abs(dot(normal, normalize(SUN)));
	ALBEDO = linear(mix(shade * light, horizon, air(place, CAMERA_POSITION_WORLD, fog)));
}
