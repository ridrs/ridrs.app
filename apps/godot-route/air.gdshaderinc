// SPDX-License-Identifier: AGPL-3.0-or-later
// What the road and the terrain share (the road view's shaders, ADR 0160 and 0163): the colours
// are sRGB as the road view's, Godot shades in linear light; the earth's surface falls away below
// the eye's horizontal plane by d² / 2R; the sun from the south-west, high.

const float EARTH_DIAMETER = 12742017.6;
const vec3 SUN = vec3(-0.4, 0.85, 0.35);

vec3 linear(vec3 c) {
	return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}

float fall(vec3 p, vec3 eye) {
	vec2 d = p.xz - eye.xz;
	return dot(d, d) / EARTH_DIAMETER;
}

float air(vec3 place, vec3 eye, float fog) {
	return 1.0 - exp(-pow(distance(place, eye) / fog, 2.0));
}
