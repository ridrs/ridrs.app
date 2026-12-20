// SPDX-License-Identifier: AGPL-3.0-or-later
shader_type spatial;
render_mode unshaded, cull_disabled, fog_disabled, depth_test_disabled, depth_draw_never;

void vertex() {
  vec4 point = PROJECTION_MATRIX * MODELVIEW_MATRIX * vec4(VERTEX, 1.0);
  vec4 tangent = PROJECTION_MATRIX * MODELVIEW_MATRIX * vec4(NORMAL, 0.0);
  // Project the segment direction without dividing by the depth of either end.
  vec2 along = (tangent.xy * point.w - point.xy * tangent.w) * VIEWPORT_SIZE;
  along /= max(length(along), 0.00001);
  vec2 across = vec2(-along.y, along.x);
  // Overlap the ends slightly so bends have no hairline cracks.
  vec2 offset = (UV.y - 0.5) * 3.0 * across + (UV.x - 0.5) * along;
  point.xy += offset * 2.0 * point.w / VIEWPORT_SIZE;
  POSITION = point;
}

void fragment() {
  ALBEDO = mix(vec3(1.0, 0.81, 0.16), vec3(1.0, 0.30, 0.24), COLOR.r);
  // Keep the nearby line prominent when distant bends overlap in projection.
  ALPHA = mix(1.0, 0.45, smoothstep(100.0, 600.0, length(VERTEX)));
}
