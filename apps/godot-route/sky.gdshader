// SPDX-License-Identifier: AGPL-3.0-or-later
// The sky as the road view's: the horizon's colour on the screen's lower half, to the zenith's at its top.
shader_type sky;

#include "res://air.gdshaderinc"

uniform vec3 horizon;
uniform vec3 zenith;

void sky() {
	float height = clamp(1.0 - 2.0 * SCREEN_UV.y, 0.0, 1.0);
	COLOR = linear(mix(horizon, zenith, height));
}
