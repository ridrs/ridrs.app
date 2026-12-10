// SPDX-License-Identifier: AGPL-3.0-or-later
// What the road and the terrain share (ADR 0166, 0167). Colours are sRGB as the road view's; Godot
// shades in linear light. The earth's surface falls away below the eye's horizontal plane by d² / 2R.
// `eye` is the camera's place, set by route.gd each frame: the shadow pass draws from the sun, so the
// fall and the road's nudge must not follow the camera of the pass.
//
// The surfaces' grain is value noise in metres. The scene's frame moves with the rider (road.gd),
// so route.gd keeps where the frame's origin lies in a fixed frame (east, up, south), modulo
// FINE_PERIOD and WIDE_PERIOD: noise whose lattice repeats with that period stays put on the ground
// when the frame moves.

const float EARTH_DIAMETER = 12742017.6;
const float FINE_PERIOD = 64.0;
const float WIDE_PERIOD = 16384.0;

uniform vec3 eye;
/// In the capture mode's classes (ADR 0165): a flat colour of the class (alpha 1), drawn unlit.
uniform vec4 class_colour = vec4(0.0);
uniform vec3 anchor_fine;
uniform vec3 anchor_wide;

vec3 linear(vec3 c) {
	return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}

float fall(vec3 p) {
	vec2 d = p.xz - eye.xz;
	return dot(d, d) / EARTH_DIAMETER;
}

float hash(vec2 cell) {
	return fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
}

/// Value noise in [0, 1] at p (in cells), its lattice repeating every `period` cells.
float noise(vec2 p, float period) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	vec2 j = mod(i + 1.0, period);
	i = mod(i, period);
	float a = hash(i);
	float b = hash(vec2(j.x, i.y));
	float c = hash(vec2(i.x, j.y));
	float d = hash(j);
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float octaves(vec2 p, float period) {
	return 0.5 * noise(p, period) + 0.3 * noise(p * 2.0, period * 2.0) + 0.2 * noise(p * 4.0, period * 4.0);
}

/// Noise of three octaves from `cells` per metre on, fixed to the ground's plan: fine within
/// FINE_PERIOD m.
float fine(vec2 plan, float cells) {
	return octaves((plan + anchor_fine.xz) * cells, FINE_PERIOD * cells);
}

/// As fine, for features of tens of metres to kilometres.
float wide(vec2 plan, float cells) {
	return octaves((plan + anchor_wide.xz) * cells, WIDE_PERIOD * cells);
}

/// As fine, projected from above and from the sides and blended by the surface's normal (in the
/// scene's frame), so steep faces are not smeared.
float fine_around(vec3 place, vec3 n, float cells) {
	vec3 p = (place + anchor_fine) * cells;
	float period = FINE_PERIOD * cells;
	vec3 w = pow(abs(n), vec3(4.0));
	w /= w.x + w.y + w.z;
	return w.y * octaves(p.xz, period) + w.x * octaves(p.zy, period) + w.z * octaves(p.xy, period);
}

/// 1 near the eye, 0 from `far` m on: detail that would shimmer farther off fades out.
float near(vec3 place, float far) {
	return 1.0 - smoothstep(far * 0.3, far, distance(place, eye));
}
