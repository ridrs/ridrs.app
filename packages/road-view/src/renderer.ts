// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Track } from '@ridrs/ride';
import {
  COLOURS,
  cameraAt,
  lookAt,
  type Mesh,
  multiply,
  perspective,
  plainAt,
  plainMesh,
  ROAD,
  RoadWindow,
} from './geometry.ts';

/** The view's lens and air: a 60° field of view, and fog that hides the road's end. */
export const VIEW = Object.freeze({
  fovY: Math.PI / 3,
  near: 0.3,
  far: 4000,
  /** m at which the fog has taken about 63 % of a colour. */
  fog: 1400,
});

/** As `groundAt`: the ground's outer edges and the plain lie at the frame's plain. */
const ROAD_VERTEX = `#version 300 es
in vec3 position;
in vec3 colour;
in vec3 right;
in float ground;
uniform mat4 viewProjection;
uniform float plain;
out vec3 shade;
out vec3 place;
void main() {
  vec3 p = position;
  if (ground == 2.0) {
    p.y = plain;
  } else if (ground != 0.0) {
    float height = max(0.0, p.y + ${ROAD.groundBelow.toFixed(4)} - plain);
    float out_ = ground * (${ROAD.ground.toFixed(4)} + height * ${ROAD.bankRun.toFixed(4)});
    p = vec3(p.x + right.x * out_, plain, p.z + right.z * out_);
  }
  shade = colour;
  place = p;
  gl_Position = viewProjection * vec4(p, 1.0);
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
 * (the headless scenarios, an old system). The canvas keeps the size of its element times the
 * device's pixel ratio.
 */
export function createRoadView(canvas: HTMLCanvasElement, track: Track): RoadView | undefined {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false });
  if (!gl) return undefined;
  const road = compile(gl, ROAD_VERTEX, ROAD_FRAGMENT);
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
  };
  const skyUniforms = { horizon: uniform(sky, 'horizon'), zenith: uniform(sky, 'zenith') };

  const window = new RoadWindow(track);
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
        perspective(VIEW.fovY, aspect, VIEW.near, VIEW.far),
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
      gl.useProgram(road);
      gl.uniformMatrix4fv(roadUniforms.viewProjection, false, viewProjection);
      gl.uniform3fv(roadUniforms.eye, camera.eye);
      gl.uniform3fv(roadUniforms.horizon, COLOURS.horizon);
      gl.uniform1f(roadUniforms.fog, VIEW.fog);
      gl.uniform1f(roadUniforms.plain, plainAt(track, built.origin, Math.max(0, distance)));
      gl.bindVertexArray(plainArray.vao);
      gl.drawArrays(gl.TRIANGLES, 0, plain.count);
      gl.bindVertexArray(roadArray.vao);
      gl.drawArrays(gl.TRIANGLES, 0, mesh?.count ?? 0);
      gl.bindVertexArray(null);
    },
    dispose() {
      roadArray.dispose();
      plainArray.dispose();
      gl.deleteVertexArray(skyVao);
      gl.deleteProgram(road);
      gl.deleteProgram(sky);
    },
  };
}
