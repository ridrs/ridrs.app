// SPDX-License-Identifier: AGPL-3.0-or-later
shader_type spatial;
render_mode unshaded, cull_disabled, fog_disabled;

varying vec3 relative;
varying vec3 normal_slope;
varying vec2 world;
varying float terrace;
varying vec4 land;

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
  land = COLOR.r < 0.99 ? COLOR : vec4(0.0);
  terrace = abs(UV2.y + 1.25) < 0.01 ? 1.0 : 0.0;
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
  // A narrow cut in the laser terrain has very uneven triangle sizes.
  // Keep the large-scale slope continuous across its triangulation.
  if (terrace > 0.0) {
    vec3 hill = normalize(normal_slope);
    n = normalize(mix(n, hill, 0.67 * terrace));
    steep = mix(steep, 1.0 - smoothstep(0.35, 0.78, n.y), terrace);
  }
  float sun = max(dot(n, normalize(vec3(-0.65, 0.76, 0.42))), 0.0);
  vec3 ground = mix(vec3(0.65, 0.61, 0.52), vec3(0.48, 0.63, 0.41), smoothstep(0.57, 0.97, n.y));
  ground = mix(ground, vec3(0.6, 0.56, 0.48), steep);
  if (land.a > 0.0) {
    vec3 classified = land.rgb / max(land.a, 0.001);
    classified *= 0.88 + 0.16 * noise(world * 0.036) + 0.1 * noise(world * 0.21);
    ground = mix(ground, classified, land.a * smoothstep(0.34, 0.70, n.y));
  }
  if (bank > 0.0) {
    vec3 rock = vec3(0.57,0.53,0.46);
    vec3 gravel = vec3(0.76,0.695,0.565);
    vec3 beach = mix(rock, gravel, smoothstep(0.75,0.99,face.y));
    beach *= 0.76 + 0.24*smoothstep(0.0,0.65,-2.0-shore);
    ground = mix(ground, beach, bank);
  }
  // UV2.x above the dry terrain sentinel carries metres into the 32 m coastal band.
  // Shallow, level ground reads as gravel. Steep slopes retain limestone facets.
  float footprint_r = length(fwidth(world));
  float height = relative.y + CAMERA_POSITION_WORLD.y;
  if (edge > 100.0 && shore < 0.0) {
    float distance_inland = 132.0 - edge;
    float variation = noise(world * 0.083) - 0.5;
    float beach = smoothstep(0.73, 0.975, 0.65 * n.y + 0.35 * face.y)
                * (1.0 - smoothstep(2.4, 5.4, height));
    float cliff = 1.0 - smoothstep(0.52, 0.88, n.y);
    float reach = mix(mix(10.0, 27.0, cliff), 29.0, beach);
    float coast = 1.0 - smoothstep(reach * 0.54, reach, distance_inland + 3.5 * variation);
    float grain = (noise(world * 3.3) - 0.5) * (1.0 - smoothstep(0.05, 0.36, footprint_r));
    float strata = noise(vec2(dot(world, vec2(0.057, 0.083)), height * 0.16 + variation));
    vec3 stone = vec3(0.705, 0.645, 0.56) + vec3(0.12 * variation + 0.07 * (strata - 0.5));
    vec3 gravel = vec3(0.845, 0.755, 0.625) + vec3(0.05 * variation + 0.085 * grain);
    float dry = smoothstep(0.03, 0.78, height + 0.15 * variation);
    vec3 strand = mix(stone, gravel, beach);
    strand *= mix(vec3(0.61, 0.65, 0.69), vec3(1.0), dry);
    // Soft reflected skylight on shaded pale rock.
    strand += vec3(0.14, 0.17, 0.20) * cliff * (1.0 - smoothstep(0.0, 0.52, sun)) * dry;
    ground = mix(ground, strand, coast);
  }
  float aa = clamp(fwidth(edge) * 0.55, 0.015, 0.55);
  vec3 asphalt = vec3(0.31, 0.325, 0.35);
  vec3 verge = vec3(0.61, 0.565, 0.49);
  // The pavement is provisional: its width is an estimate. Diagonal hatching marks the whole surface,
  // more strongly within a metre of the estimated edge; it fades before turning into moire.
  float hatch_detail = 1.0 - smoothstep(0.08, 0.6, footprint_r);
  float hatch = smoothstep(0.42, 0.5, abs(fract((world.x + world.y) / 1.4) - 0.5)) * hatch_detail;
  float near_edge = smoothstep(-1.2, -0.2, edge);
  if (abs(shore + 1.5) < 0.01) {
    // Nearby OSM streets have no surveyed lane paint. Keep the aggregate
    // anchored in metres and filter it out before it shimmers at distance.
    float grain = (noise(world * 4.0) - 0.5) * (1.0 - smoothstep(0.045, 0.22, footprint_r));
    float wear = noise(world * 0.27) - 0.5;
    asphalt = vec3(0.425, 0.421, 0.412) + vec3(0.055 * wear + 0.07 * grain);
    asphalt = mix(asphalt, verge, 0.32 * smoothstep(-0.45 - aa, aa, edge));
  } else {
    asphalt = mix(asphalt, vec3(0.47, 0.47, 0.46), hatch * mix(0.35, 0.9, near_edge));
  }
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
    // Broad colour fields stay fixed to the seabed. Break up the wash
    // along the coast, filtering the narrow crest at grazing angles.
    float shoal = noise(world * 0.067 + 0.6 * swell) - 0.5;
    float depth = shore * (1.0 + 0.44 * shoal + 0.17 * (swell - 0.5));
    vec3 lagoon = mix(vec3(0.42,0.755,0.705), vec3(0.09,0.555,0.585), smoothstep(0.0,6.0,depth));
    vec3 surface = mix(lagoon, vec3(0.035,0.305,0.455), smoothstep(2.0,26.0,depth));
    float wash = 0.25 + 0.85 * swell + 0.32 * (waves - 0.5) * detail;
    float softness = 0.19 + min(0.9, footprint * 0.45);
    float foam = 1.0 - smoothstep(wash - softness, wash + softness, shore);
    foam *= (0.25 + 0.58 * smoothstep(0.27,0.82,swell)) * (1.0 - smoothstep(0.75,3.8,footprint));
    surface = mix(surface, vec3(0.93,0.985,0.94), foam);
    surface += (0.03*(swell-0.5) + 0.075*(waves-0.5)*detail + 0.12*glint) * vec3(0.78,1.0,1.0);
    lit = mix(surface, vec3(0.62,0.81,0.94), 0.72*reflection);
  }
  // Aerial perspective: near detail stays clear, ridges 20 km away keep a faint silhouette.
  float haze = 1.0 - exp(-length(relative) / 9000.0);
  ALBEDO = mix(lit, vec3(0.79, 0.89, 0.98), haze);
}
