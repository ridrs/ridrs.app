// SPDX-License-Identifier: AGPL-3.0-or-later
// The road, its banks and the plain (geometry.ts' `groundAt`), lit by the sun (ADR 0167): the
// ground's outer edges and the plain lie at the frame's plain. CUSTOM0 holds the road's right vector
// (x, z), the vertex's ground and the surface's kind (road.gd's MeshBuilder).
shader_type spatial;
render_mode cull_disabled;

#include "res://air.gdshaderinc"

uniform float plain;
uniform float banks;
/// Each vertex moves this share of the way to the eye: the same pixel, a little nearer, so the
/// road wins over the terrain 0.1 m under it far off (the road view's polygon offset).
uniform float nearer = 0.002;
/// Under a tunnel's vault, as in the Ötztal's tunnels: the share of the sky's light that reaches
/// in, the lamps' warm light, a row of lamps along the vault's top every LAMP_EVERY m, the walls
/// painted light up to PAINTED_TO m, red reflectors on the kerb every REFLECTOR_EVERY m. Each a
/// divisor of road.gd's MARK_PERIOD.
uniform float covered_sky = 0.06;
uniform vec3 lamps = vec3(1.0, 0.66, 0.34);
uniform float lamp_light = 0.06;
const float LAMP_EVERY = 12.0;
const float LAMP_FROM = 6.12;
const float PAINTED_TO = 3.2;
const float REFLECTOR_EVERY = 25.0;

varying vec3 shade;
varying vec3 place;
varying flat float kind;
/// For a covered surface: its distance on the route (modulo road.gd's MARK_PERIOD) and its height
/// above the road.
varying vec2 mark;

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
	kind = CUSTOM0.w;
	mark = CUSTOM0.xy;
	place = p;
	p.y -= fall(p);
	VERTEX = mix(p, eye, nearer);
}

void fragment() {
	vec3 n = normalize(cross(dFdx(place), dFdy(place)));
	if (dot(n, eye - place) < 0.0) {
		n = -n;
	}
	vec3 colour = linear(shade);
	float rough = 0.85;
	float metal = 0.0;
	float specular = 0.5;
	vec2 plan = place.xz;
	float base = kind;
	bool covered = base >= 10.0;
	if (covered) {
		base -= 10.0;
	}
	if (base == 1.0) {
		// Asphalt: a grain of stones, darker patches of repairs and wear.
		float grain = mix(0.5, fine(plan, 6.0), near(place, 60.0));
		float patches = wide(plan, 0.0625);
		colour *= (0.82 + 0.3 * grain) * (0.88 + 0.2 * patches);
		rough = 0.9;
		specular = 0.12;
	} else if (base == 2.0) {
		// Grass: meadow and greener hollows, tufts close by.
		float meadow = wide(plan, 0.03125);
		float tufts = mix(0.5, fine(plan, 2.0), near(place, 80.0));
		colour = mix(colour * vec3(1.1, 1.0, 0.75), colour * vec3(0.8, 0.95, 0.8), meadow);
		colour *= 0.8 + 0.35 * tufts;
		rough = 0.95;
	} else if (base == 3.0 || base == 4.0) {
		// Concrete, and the tunnel's walls: stains running down, a fine grain.
		float stains = fine_around(place * vec3(1.0, 0.1, 1.0), n, 0.5);
		float grain = mix(0.5, fine_around(place, n, 4.0), near(place, 50.0));
		colour *= (0.85 + 0.2 * stains) * (0.9 + 0.15 * grain);
		rough = 0.92;
	} else if (base == 5.0) {
		rough = 0.35;
		metal = 0.8;
	} else if (base == 6.0) {
		// Paint: a little worn.
		colour *= 0.9 + 0.12 * mix(0.5, fine(plan, 8.0), near(place, 40.0));
		rough = 0.6;
	}
	vec3 glow = vec3(0.0);
	if (covered) {
		float at_lamp = 0.5 + 0.5 * cos(6.2831853 * mark.x / LAMP_EVERY);
		if (base == 4.0) {
			// The walls painted light, the vault above them grey; a lamp's spot at its top.
			vec3 wall = mix(vec3(0.78, 0.74, 0.66), vec3(0.38, 0.37, 0.35), smoothstep(PAINTED_TO, PAINTED_TO + 0.3, mark.y));
			colour = linear(wall) * (colour / linear(vec3(0.3, 0.3, 0.29)));
			if (mark.y > LAMP_FROM && fract(mark.x / LAMP_EVERY) < 0.06) {
				glow = lamps * 3.0;
			}
		} else if (base == 3.0 && abs(n.y) < 0.5 && mark.y > 0.04 && mark.y < 0.16 && fract(mark.x / REFLECTOR_EVERY) < 0.008) {
			glow = vec3(1.0, 0.12, 0.05) * 4.0;
		}
		// The lamps' light, brighter under each lamp.
		EMISSION = colour * lamps * lamp_light * (0.7 + 0.3 * at_lamp) + glow;
		AO = covered_sky;
		AO_LIGHT_AFFECT = 1.0;
	}
	ALBEDO = colour;
	ROUGHNESS = rough;
	METALLIC = metal;
	SPECULAR = specular;
	NORMAL = normalize((VIEW_MATRIX * vec4(n, 0.0)).xyz);
	if (class_colour.a > 0.5) {
		ALBEDO = vec3(0.0);
		SPECULAR = 0.0;
		METALLIC = 0.0;
		ROUGHNESS = 1.0;
		EMISSION = class_colour.rgb;
	}
}
