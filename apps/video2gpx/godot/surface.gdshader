// SPDX-License-Identifier: AGPL-3.0-or-later
shader_type spatial;
render_mode unshaded, cull_disabled, fog_disabled;

varying vec3 relative;
varying vec3 normal_slope;
varying vec2 world;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx)*vec3(0.1031,0.1030,0.0973));
  q += dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),f.x),
             mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),f.x),f.y);
}
void vertex() {
  world = VERTEX.xz;
  relative = VERTEX - CAMERA_POSITION_WORLD;
  normal_slope = vec3(UV.x, 1.0, UV.y);
}

void fragment() {
  float edge = UV2.x;
  float shore = UV2.y;
  vec3 n = normalize(cross(dFdx(relative), dFdy(relative)));
  if (n.y < 0.0) n = -n;
  // A wall face has no upward side: turn it towards the viewer, so adjacent
  // triangles of one face never alternate between lit and unlit.
  if (abs(n.y) < 0.35 && dot(n, relative) > 0.0) n = -n;
  vec3 face = n;
  n = normalize(mix(n, normalize(normal_slope), 0.8 - 0.44 * smoothstep(0.4, 1.5, edge) + 0.49 * smoothstep(1.5, 6.0, edge)));
  float bank = shore <= -2.0 ? 1.0-smoothstep(0.2, 5.0, -2.0-shore) : 0.0;
  // A facet this steep is rock or masonry, whichever vertices the raster
  // smoothed: without this a face between two terrain edges shows grass stripes.
  float steep = edge > 0.45 ? 1.0 - smoothstep(0.3, 0.55, face.y) : 0.0;
  n = normalize(mix(n, face, max(bank, steep)*0.87));
  float sun = max(dot(n, normalize(vec3(-0.65, 0.76, 0.42))), 0.0);
  vec3 ground = mix(vec3(0.65, 0.61, 0.52), vec3(0.48, 0.63, 0.41), smoothstep(0.57, 0.97, n.y));
  ground = mix(ground, vec3(0.6, 0.56, 0.48), steep);
  if (bank > 0.0) {
    vec3 rock = vec3(0.57,0.53,0.46);
    vec3 gravel = vec3(0.76,0.695,0.565);
    vec3 beach = mix(rock, gravel, smoothstep(0.75,0.99,face.y));
    beach *= 0.76 + 0.24*smoothstep(0.0,0.65,-2.0-shore);
    ground = mix(ground, beach, bank);
  }
  float aa = clamp(fwidth(edge) * 0.55, 0.015, 0.55);
  vec3 asphalt = vec3(0.31, 0.325, 0.35);
  vec3 verge = vec3(0.61, 0.565, 0.49);
  // The pavement is provisional: its width is an estimate. Diagonal hatching marks the whole surface,
  // more strongly within a metre of the estimated edge; it fades before turning into moire.
  float footprint_r = length(fwidth(world));
  float hatch_detail = 1.0 - smoothstep(0.08, 0.6, footprint_r);
  float hatch = smoothstep(0.42, 0.5, abs(fract((world.x + world.y) / 1.4) - 0.5)) * hatch_detail;
  float near_edge = smoothstep(-1.2, -0.2, edge);
  asphalt = mix(asphalt, vec3(0.47, 0.47, 0.46), hatch * mix(0.35, 0.9, near_edge));
  vec3 road = mix(asphalt, verge, smoothstep(-aa, aa, edge));
  ground = mix(road, ground, smoothstep(0.45 - aa, 0.7 + aa, edge));
  vec3 lit = ground * (vec3(0.37, 0.43, 0.54) + sun * vec3(0.82, 0.77, 0.62));
  if (edge < -120.0) {
    // Measured colours already include illumination. UV stores red/green, UV2.y blue.
    lit = vec3(UV, shore);
  } else if (edge < -90.0) {
    // Separate meshes use UV2 for material and shade (worldDbgt.ts).
    vec3 color = vec3(0.69, 0.64, 0.55);
    if (edge < -107.5) color = vec3(0.97, 0.95, 0.84);
    else if (edge < -105.5) color = vec3(0.28, 0.49, 0.24);
    else if (edge < -104.5) color = vec3(0.44, 0.32, 0.22);
    else if (edge < -103.5) color = vec3(0.75, 0.43, 0.29);
    else if (edge < -102.5) color = vec3(0.99, 0.88, 0.69);
    else if (edge < -101.5) color = vec3(0.56, 0.55, 0.36);
    if (edge > -101.5) {
      vec2 stone = vec2(world.x * abs(face.z) + world.y * abs(face.x), relative.y + CAMERA_POSITION_WORLD.y);
      color *= 0.94 + 0.12 * noise(stone * vec2(3.0, 6.0));
    }
    float diffuse = abs(dot(face, normalize(vec3(-0.65, 0.76, 0.42))));
    lit = color * shore * (0.66 + 0.42 * diffuse);
  } else if (shore >= 0.0) {
    // Opaque, stationary ripples fade before becoming subpixel in a grazing view.
    float footprint = length(fwidth(world));
    float detail = 1.0 - smoothstep(0.14, 1.1, footprint);
    float swell = noise(world*vec2(0.085,0.18));
    vec2 p = world*vec2(0.45,2.1) + vec2(1.7,-3.2)*swell;
    float waves = 0.6*noise(p) + 0.4*noise(p*2.7 + 4.0*swell);
    float glint = smoothstep(0.69,0.94,waves) * detail;
    float grazing = 1.0 - abs(normalize(relative).y);
    float reflection = pow(grazing, 3.0);
    vec3 surface = mix(vec3(0.16,0.66,0.68), vec3(0.034,0.32,0.49), smoothstep(0.0,24.0,shore));
    surface += (0.03*(swell-0.5) + 0.075*(waves-0.5)*detail + 0.12*glint) * vec3(0.78,1.0,1.0);
    lit = mix(surface, vec3(0.62,0.81,0.94), 0.72*reflection);
  }
  // Aerial perspective: near detail stays clear, ridges 20 km away keep a faint silhouette.
  float haze = 1.0 - exp(-length(relative) / 9000.0);
  ALBEDO = mix(lit, vec3(0.79, 0.89, 0.98), haze);
}
