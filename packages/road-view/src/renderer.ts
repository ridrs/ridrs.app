// SPDX-License-Identifier: AGPL-3.0-or-later

import { EARTH_RADIUS, type Track } from '@ridrs/ride';
import {
  COLOURS,
  cameraAt,
  lookAt,
  type Mesh,
  multiply,
  NO_STRUCTURES,
  type Origin,
  perspective,
  plainAt,
  plainMesh,
  ROAD,
  RoadWindow,
  type Vec3,
} from './geometry.ts';
import { type LinePlace, lineOf } from './line.ts';
import type { Terrain } from './terrain.ts';
import { airOf, type PieceMesh, pieceIndices, pieceOffset, TerrainPieces } from './terrain-lod.ts';

/** The view's lens: a 60° field of view. How far it sees and its fog are `airOf` the terrain. */
export const VIEW = Object.freeze({
  fovY: Math.PI / 3,
  near: 0.3,
  /** Pieces of the terrain whose meshes are built in one frame, at most. */
  terrainBudget: 6,
});

/** The earth's surface falls away below the eye's horizontal plane by d² / 2R. */
const CURVATURE = `float fall(vec3 p, vec3 eye) { vec2 d = p.xz - eye.xz; return dot(d, d) / ${(2 * EARTH_RADIUS).toFixed(1)}; }`;

/** As `groundAt`: the ground's outer edges and the plain lie at the frame's plain. */
const ROAD_VERTEX = `#version 300 es
in vec3 position;
in vec3 colour;
in vec3 right;
in float ground;
uniform mat4 viewProjection;
uniform float plain;
uniform float banks;
uniform vec3 eye;
out vec3 shade;
out vec3 place;
${CURVATURE}
void main() {
  vec3 p = position;
  if (ground == 2.0) {
    p.y = plain;
  } else if (ground != 0.0 && banks > 0.5) {
    float height = max(0.0, p.y + ${ROAD.groundBelow.toFixed(4)} - plain);
    float out_ = ground * (${ROAD.ground.toFixed(4)} + height * ${ROAD.bankRun.toFixed(4)});
    p = vec3(p.x + right.x * out_, plain, p.z + right.z * out_);
  }
  shade = colour;
  place = p;
  p.y -= fall(p, eye);
  gl_Position = viewProjection * vec4(p, 1.0);
}`;

/**
 * The terrain (ADR 0163): a piece's vertices in the frame of its centre at sea level, moved to
 * the road's frame by `offset`; coloured by height and slope, lit by the sun, fogged.
 */
const TERRAIN_VERTEX = `#version 300 es
in vec3 position;
in vec3 normal;
uniform mat4 viewProjection;
uniform vec3 offset;
uniform vec3 eye;
out vec3 place;
out vec3 facing;
out float elevation;
${CURVATURE}
void main() {
  vec3 p = position + offset;
  place = p;
  facing = normal;
  elevation = position.y;
  p.y -= fall(p, eye);
  gl_Position = viewProjection * vec4(p, 1.0);
}`;

const TERRAIN_FRAGMENT = `#version 300 es
precision highp float;
in vec3 place;
in vec3 facing;
in float elevation;
uniform vec3 eye;
uniform vec3 horizon;
uniform float fog;
out vec4 colour;
void main() {
  vec3 n = normalize(facing);
  float steep = 1.0 - n.y;
  // Woods and meadows below the tree line, alpine meadow above, rock where steep, snow up high.
  vec3 low = mix(vec3(0.27, 0.40, 0.20), vec3(0.36, 0.50, 0.25), smoothstep(400.0, 1200.0, elevation));
  vec3 ground = mix(low, vec3(0.50, 0.55, 0.33), smoothstep(1800.0, 2200.0, elevation));
  ground = mix(ground, vec3(0.52, 0.50, 0.47), smoothstep(0.25, 0.45, steep));
  float snow = smoothstep(2700.0, 3000.0, elevation) * (1.0 - smoothstep(0.35, 0.55, steep));
  ground = mix(ground, vec3(0.94, 0.95, 0.97), snow);
  float light = 0.55 + 0.45 * max(0.0, dot(n, normalize(vec3(-0.4, 0.85, 0.35))));
  float air = 1.0 - exp(-pow(distance(place, eye) / fog, 2.0));
  colour = vec4(mix(ground * light, horizon, air), 1.0);
}`;

const ROAD_FRAGMENT = `#version 300 es
precision highp float;
in vec3 shade;
in vec3 place;
uniform vec3 eye;
uniform vec3 horizon;
uniform float fog;
out vec4 colour;
void main() {
  // Per pixel: the plain's corners lie km away, a distance interpolated between them would fog it all.
  float air = 1.0 - exp(-pow(distance(place, eye) / fog, 2.0));
  // The sun from the south-west, high: a face turned to it is lighter, so slopes show.
  vec3 normal = normalize(cross(dFdx(place), dFdy(place)));
  float light = 0.78 + 0.22 * abs(dot(normal, normalize(vec3(-0.4, 0.85, 0.35))));
  colour = vec4(mix(shade * light, horizon, air), 1.0);
}`;

/** The sky: one triangle over the whole screen, from the horizon's colour below to the zenith's above. */
const SKY_VERTEX = `#version 300 es
out float height;
void main() {
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0;
  height = corner.y;
  gl_Position = vec4(corner, 0.999, 1.0);
}`;

const SKY_FRAGMENT = `#version 300 es
precision mediump float;
in float height;
uniform vec3 horizon;
uniform vec3 zenith;
out vec4 colour;
void main() {
  colour = vec4(mix(horizon, zenith, clamp(height, 0.0, 1.0)), 1.0);
}`;

function compile(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('WebGL could not make a shader');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(`A shader of the road view does not compile: ${gl.getShaderInfoLog(shader)}`);
    }
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`The road view's shaders do not link: ${gl.getProgramInfoLog(program)}`);
  }
  return program;
}

/** A route drawn as a road, for one canvas. */
export interface RoadView {
  /** Draws the road as the rider sees it at `distance` m on the route. */
  draw(distance: number): void;
  dispose(): void;
}

/**
 * The road view of `track` in `canvas`, drawn with WebGL 2; none where the canvas has no WebGL 2
 * (the headless scenarios, an old system). With the route's `terrain` the road runs through it
 * (ADR 0163), without on a plain. The canvas keeps the size of its element times the device's
 * pixel ratio.
 */
export function createRoadView(
  canvas: HTMLCanvasElement,
  track: Track,
  terrain?: Terrain,
): RoadView | undefined {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false });
  if (!gl) return undefined;
  const air = airOf(terrain);
  const road = compile(gl, ROAD_VERTEX, ROAD_FRAGMENT);
  const ground = terrain ? createTerrainDrawing(gl, terrain) : undefined;
  const sky = compile(gl, SKY_VERTEX, SKY_FRAGMENT);
  const skyVao = gl.createVertexArray();
  /** A vertex array with a buffer for each of a mesh's attributes. */
  const meshArray = () => {
    const vao = gl.createVertexArray();
    const buffers = {
      positions: gl.createBuffer(),
      colours: gl.createBuffer(),
      rights: gl.createBuffer(),
      grounds: gl.createBuffer(),
    };
    gl.bindVertexArray(vao);
    for (const [buffer, name, size] of [
      [buffers.positions, 'position', 3],
      [buffers.colours, 'colour', 3],
      [buffers.rights, 'right', 3],
      [buffers.grounds, 'ground', 1],
    ] as const) {
      const location = gl.getAttribLocation(road, name);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
    }
    gl.bindVertexArray(null);
    const upload = (next: Mesh) => {
      for (const key of ['positions', 'colours', 'rights', 'grounds'] as const) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffers[key]);
        gl.bufferData(gl.ARRAY_BUFFER, next[key], gl.STATIC_DRAW);
      }
    };
    const dispose = () => {
      for (const buffer of Object.values(buffers)) gl.deleteBuffer(buffer);
      gl.deleteVertexArray(vao);
    };
    return { vao, upload, dispose };
  };
  const roadArray = meshArray();
  const plainArray = meshArray();
  const plain = plainMesh();
  plainArray.upload(plain);
  const uniform = (program: WebGLProgram, name: string) => gl.getUniformLocation(program, name);
  const roadUniforms = {
    viewProjection: uniform(road, 'viewProjection'),
    eye: uniform(road, 'eye'),
    horizon: uniform(road, 'horizon'),
    fog: uniform(road, 'fog'),
    plain: uniform(road, 'plain'),
    banks: uniform(road, 'banks'),
  };
  const skyUniforms = { horizon: uniform(sky, 'horizon'), zenith: uniform(sky, 'zenith') };

  const window = new RoadWindow(track, terrain?.structures ?? NO_STRUCTURES);
  let mesh: Mesh | undefined;

  const upload = (next: Mesh) => {
    mesh = next;
    roadArray.upload(next);
  };

  const fit = () => {
    const ratio = globalThis.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    return width / height;
  };

  return {
    draw(distance) {
      const aspect = fit();
      const built = window.at(Math.max(0, distance));
      if (built.rebuilt || !mesh) upload(built.mesh);
      const camera = cameraAt(track, built.origin, Math.max(0, distance));
      const viewProjection = multiply(
        perspective(VIEW.fovY, aspect, VIEW.near, air.far),
        lookAt(camera.eye, camera.target),
      );

      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(sky);
      gl.uniform3fv(skyUniforms.horizon, COLOURS.horizon);
      gl.uniform3fv(skyUniforms.zenith, COLOURS.zenith);
      gl.bindVertexArray(skyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      ground?.draw(
        viewProjection,
        camera.eye,
        built.origin,
        lineOf(track).at(Math.max(0, distance)),
        air.fog,
      );
      gl.useProgram(road);
      gl.uniformMatrix4fv(roadUniforms.viewProjection, false, viewProjection);
      gl.uniform3fv(roadUniforms.eye, camera.eye);
      gl.uniform3fv(roadUniforms.horizon, COLOURS.horizon);
      gl.uniform1f(roadUniforms.fog, air.fog);
      gl.uniform1f(roadUniforms.plain, plainAt(track, built.origin, Math.max(0, distance)));
      gl.uniform1f(roadUniforms.banks, air.plain ? 1 : 0);
      if (air.plain) {
        gl.bindVertexArray(plainArray.vao);
        gl.drawArrays(gl.TRIANGLES, 0, plain.count);
      }
      // The terrain lies 0.1 m under the road; far off the depth buffer cannot tell them apart.
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(-1, -4);
      gl.bindVertexArray(roadArray.vao);
      gl.drawArrays(gl.TRIANGLES, 0, mesh?.count ?? 0);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.bindVertexArray(null);
    },
    dispose() {
      roadArray.dispose();
      plainArray.dispose();
      ground?.dispose();
      gl.deleteVertexArray(skyVao);
      gl.deleteProgram(road);
      gl.deleteProgram(sky);
    },
  };
}

/**
 * The terrain's pieces on the GPU: one vertex buffer each, the triangles shared, built a few a
 * frame as the rider moves and the tiles arrive.
 */
function createTerrainDrawing(gl: WebGL2RenderingContext, terrain: Terrain) {
  const program = compile(gl, TERRAIN_VERTEX, TERRAIN_FRAGMENT);
  const indices = pieceIndices();
  const indexBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  const location = {
    position: gl.getAttribLocation(program, 'position'),
    normal: gl.getAttribLocation(program, 'normal'),
  };
  const uniforms = {
    viewProjection: gl.getUniformLocation(program, 'viewProjection'),
    offset: gl.getUniformLocation(program, 'offset'),
    eye: gl.getUniformLocation(program, 'eye'),
    horizon: gl.getUniformLocation(program, 'horizon'),
    fog: gl.getUniformLocation(program, 'fog'),
  };
  const pieces = new TerrainPieces(terrain);
  const uploaded = new Map<PieceMesh, { vao: WebGLVertexArrayObject; buffer: WebGLBuffer }>();
  const upload = (mesh: PieceMesh) => {
    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(location.position);
    gl.vertexAttribPointer(location.position, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(location.normal);
    gl.vertexAttribPointer(location.normal, 3, gl.FLOAT, false, 24, 12);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bindVertexArray(null);
    const kept = { vao, buffer };
    uploaded.set(mesh, kept);
    return kept;
  };
  return {
    draw(viewProjection: Float32Array, eye: Vec3, origin: Origin, place: LinePlace, fog: number) {
      const { meshes } = pieces.at(place, VIEW.terrainBudget);
      const drawn = new Set(meshes);
      for (const [mesh, kept] of uploaded) {
        if (drawn.has(mesh)) continue;
        gl.deleteBuffer(kept.buffer);
        gl.deleteVertexArray(kept.vao);
        uploaded.delete(mesh);
      }
      gl.useProgram(program);
      gl.uniformMatrix4fv(uniforms.viewProjection, false, viewProjection);
      gl.uniform3fv(uniforms.eye, eye);
      gl.uniform3fv(uniforms.horizon, COLOURS.horizon);
      gl.uniform1f(uniforms.fog, fog);
      for (const mesh of meshes) {
        const kept = uploaded.get(mesh) ?? upload(mesh);
        gl.uniform3fv(uniforms.offset, pieceOffset(mesh, origin));
        gl.bindVertexArray(kept.vao);
        gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_INT, 0);
      }
      gl.bindVertexArray(null);
    },
    dispose() {
      for (const kept of uploaded.values()) {
        gl.deleteBuffer(kept.buffer);
        gl.deleteVertexArray(kept.vao);
      }
      uploaded.clear();
      gl.deleteBuffer(indexBuffer);
      gl.deleteProgram(program);
    },
  };
}
