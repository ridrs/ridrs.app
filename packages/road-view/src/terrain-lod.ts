// SPDX-License-Identifier: AGPL-3.0-or-later

import { type Origin, toLocal, type Vec3 } from './geometry.ts';
import { latitudeOf, longitudeOf, type Terrain, tileSize, tileXY } from './terrain.ts';

/**
 * The terrain drawn in levels of detail (ADR 0163): pieces on the Web Mercator tile grid, a
 * piece split into its four quarters while the eye is nearer to it than `TERRAIN.split` times
 * its size, down to `TERRAIN.finest`. Every piece is a grid of `TERRAIN.grid` × `TERRAIN.grid`
 * cells with its heights from the finest tile loaded; along its edges a skirt hangs down, so
 * where a finer piece meets a coarser one no gap opens.
 */
export const TERRAIN = Object.freeze({
  /** Cells along a piece's side. */
  grid: 32,
  /** A piece is split while the eye is nearer to it than this many times its size. */
  split: 2,
  /** The finest pieces: at 47° N 107 m, a point every 3.3 m, as the pixels of zoom 15. */
  finest: 18,
  /** m around the eye the terrain is drawn. */
  reach: 30_000,
  /** m a skirt hangs below a piece's edge at least, and in parts of its size. */
  skirt: 10,
  skirtShare: 0.1,
});

/** What the view sees: far, and how far its fog lets it see; a plain under the road only without terrain. */
export interface Air {
  readonly plain: boolean;
  /** m to the far clipping plane. */
  readonly far: number;
  /** m at which the fog has taken about 63 % of a colour. */
  readonly fog: number;
}

/** The air of a road view with or without terrain. */
export function airOf(terrain: Terrain | undefined): Air {
  return terrain
    ? { plain: false, far: TERRAIN.reach, fog: 8000 }
    : { plain: true, far: 4000, fog: 1400 };
}

/** A place: WGS 84 degrees. */
export interface Place {
  readonly latitude: number;
  readonly longitude: number;
}

/** A piece of the terrain: the tile `z/x/y` of the Web Mercator grid. */
export interface PieceKey {
  readonly z: number;
  readonly x: number;
  readonly y: number;
}

/** m from a place to the nearest point of a tile's square (0 inside). */
function distanceTo(eye: Place, piece: PieceKey): number {
  const [fx, fy] = tileXY(eye.latitude, eye.longitude, piece.z);
  const dx = Math.max(piece.x - fx, 0, fx - (piece.x + 1));
  const dy = Math.max(piece.y - fy, 0, fy - (piece.y + 1));
  return Math.hypot(dx, dy) * tileSize(piece.z, eye.latitude);
}

/** The tile of zoom `z` that holds the piece (z at most the piece's). */
export function ancestor(piece: PieceKey, z: number): PieceKey {
  const shift = 2 ** (piece.z - z);
  return { z, x: Math.floor(piece.x / shift), y: Math.floor(piece.y / shift) };
}

/** The coarsest tiles of the file within `TERRAIN.reach` of the eye. */
export function roots(terrain: Terrain, eye: Place): PieceKey[] {
  const z = terrain.zooms.at(-1) as number;
  const size = tileSize(z, eye.latitude);
  const reach = Math.ceil(TERRAIN.reach / size) + 1;
  const [fx, fy] = tileXY(eye.latitude, eye.longitude, z);
  const out: PieceKey[] = [];
  for (let dx = -reach; dx <= reach; dx += 1) {
    for (let dy = -reach; dy <= reach; dy += 1) {
      const piece = { z, x: Math.floor(fx) + dx, y: Math.floor(fy) + dy };
      if (distanceTo(eye, piece) <= TERRAIN.reach) out.push(piece);
    }
  }
  return out;
}

/** The pieces to draw for the eye, among the roots the file has. */
export function selectPieces(terrain: Terrain, eye: Place): PieceKey[] {
  const out: PieceKey[] = [];
  const visit = (piece: PieceKey) => {
    const near = distanceTo(eye, piece) < TERRAIN.split * tileSize(piece.z, eye.latitude);
    if (piece.z < TERRAIN.finest && near) {
      for (const [dx, dy] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ] as const) {
        const child = { z: piece.z + 1, x: piece.x * 2 + dx, y: piece.y * 2 + dy };
        if (distanceTo(eye, child) <= TERRAIN.reach) visit(child);
      }
    } else {
      out.push(piece);
    }
  };
  for (const root of roots(terrain, eye)) {
    if (terrain.loaded(root.z, root.x, root.y)) visit(root);
  }
  return out;
}

/**
 * The tile a piece takes its heights from: the finest zoom at most the piece's whose tile is
 * loaded. `wanted` gets the tiles to load first: the finer ones not yet tried.
 */
export function dataOf(
  terrain: Terrain,
  piece: PieceKey,
  wanted?: PieceKey[],
): PieceKey | undefined {
  for (const z of terrain.zooms) {
    if (z > piece.z) continue;
    const tile = ancestor(piece, z);
    const state = terrain.loaded(tile.z, tile.x, tile.y);
    if (state === undefined) wanted?.push(tile);
    if (state) return tile;
  }
  return undefined;
}

/** Loads the tiles the pieces around the eye need: the roots, then each piece's finest tile. */
export async function loadAround(terrain: Terrain, eye: Place): Promise<void> {
  await Promise.all(roots(terrain, eye).map((root) => terrain.load(root.z, root.x, root.y)));
  for (;;) {
    const wanted: PieceKey[] = [];
    for (const piece of selectPieces(terrain, eye)) dataOf(terrain, piece, wanted);
    if (wanted.length === 0) return;
    await Promise.all(wanted.map((tile) => terrain.load(tile.z, tile.x, tile.y)));
  }
}

/**
 * A piece's mesh in the frame of its centre at sea level (`origin`): per vertex the position and
 * the normal, the grid's `(grid + 1)²` vertices first, then each edge's skirt, its vertices
 * `skirt` m below the edge's. Drawn with `pieceIndices`.
 */
export interface PieceMesh {
  readonly key: PieceKey;
  /** The tile its heights come from. */
  readonly data: PieceKey;
  readonly origin: Origin;
  /** x, y, z, then the normal's x, y, z, for each vertex. */
  readonly vertices: Float32Array;
  /** m between neighbouring points of the grid. */
  readonly spacing: number;
  /** m the skirt hangs below the edge. */
  readonly skirt: number;
  /** The grid's heights, row by row from the north. */
  readonly heights: Float64Array;
  /** The latitudes of the grid's rows and longitudes of its columns. */
  readonly latitudes: Float64Array;
  readonly longitudes: Float64Array;
}

/** The vertices of a piece's grid and skirts, in order: the grid row by row, then the 4 × (grid + 1) skirt points. */
export function pieceMesh(terrain: Terrain, key: PieceKey, data: PieceKey): PieceMesh {
  const n = TERRAIN.grid;
  const latitudes = new Float64Array(n + 1);
  const longitudes = new Float64Array(n + 1);
  for (let i = 0; i <= n; i += 1) {
    latitudes[i] = latitudeOf(key.y + i / n, key.z);
    longitudes[i] = longitudeOf(key.x + i / n, key.z);
  }
  const centre: Origin = {
    latitude: latitudeOf(key.y + 0.5, key.z),
    longitude: longitudeOf(key.x + 0.5, key.z),
    elevation: 0,
  };
  const heights = new Float64Array((n + 1) * (n + 1));
  const points: Vec3[] = [];
  for (let row = 0; row <= n; row += 1) {
    for (let col = 0; col <= n; col += 1) {
      const latitude = latitudes[row] as number;
      const longitude = longitudes[col] as number;
      const height = terrain.heightAt(latitude, longitude, data.z) ?? 0;
      heights[row * (n + 1) + col] = height;
      points.push(toLocal(centre, latitude, longitude, height));
    }
  }
  const size = tileSize(key.z, centre.latitude);
  const spacing = size / n;
  const skirt = Math.max(TERRAIN.skirt, size * TERRAIN.skirtShare);
  const vertices = new Float32Array(((n + 1) * (n + 1) + 4 * (n + 1)) * 6);
  const point = (row: number, col: number) => points[row * (n + 1) + col] as Vec3;
  let at = 0;
  const put = (p: Vec3, normal: Vec3) => {
    vertices.set(p, at);
    vertices.set(normal, at + 3);
    at += 6;
  };
  const normals: Vec3[] = [];
  for (let row = 0; row <= n; row += 1) {
    for (let col = 0; col <= n; col += 1) {
      const east = point(row, Math.min(n, col + 1));
      const west = point(row, Math.max(0, col - 1));
      const south = point(Math.min(n, row + 1), col);
      const north = point(Math.max(0, row - 1), col);
      // The tangents east and south (+z); their cross product south × east points up.
      const tx: Vec3 = [east[0] - west[0], east[1] - west[1], east[2] - west[2]];
      const tz: Vec3 = [south[0] - north[0], south[1] - north[1], south[2] - north[2]];
      const nx = tz[1] * tx[2] - tz[2] * tx[1];
      const ny = tz[2] * tx[0] - tz[0] * tx[2];
      const nz = tz[0] * tx[1] - tz[1] * tx[0];
      const length = Math.hypot(nx, ny, nz) || 1;
      const normal: Vec3 = [nx / length, ny / length, nz / length];
      normals.push(normal);
      put(point(row, col), normal);
    }
  }
  for (const [row, col] of skirtEdge(n)) {
    const p = point(row, col);
    put([p[0], p[1] - skirt, p[2]], normals[row * (n + 1) + col] as Vec3);
  }
  return { key, data, origin: centre, vertices, spacing, skirt, heights, latitudes, longitudes };
}

/** The grid points along the edges, as the skirts take them: north, east, south, west, each `grid + 1`. */
function skirtEdge(n: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i <= n; i += 1) out.push([0, i]);
  for (let i = 0; i <= n; i += 1) out.push([i, n]);
  for (let i = 0; i <= n; i += 1) out.push([n, n - i]);
  for (let i = 0; i <= n; i += 1) out.push([n - i, 0]);
  return out;
}

/** The triangles of every piece's mesh: the grid's, then the skirts' (the same for all pieces). */
export function pieceIndices(): Uint32Array {
  const n = TERRAIN.grid;
  const out: number[] = [];
  const v = (row: number, col: number) => row * (n + 1) + col;
  for (let row = 0; row < n; row += 1) {
    for (let col = 0; col < n; col += 1) {
      out.push(v(row, col), v(row + 1, col), v(row, col + 1));
      out.push(v(row, col + 1), v(row + 1, col), v(row + 1, col + 1));
    }
  }
  const base = (n + 1) * (n + 1);
  const edge = skirtEdge(n);
  for (let side = 0; side < 4; side += 1) {
    for (let i = 0; i < n; i += 1) {
      const k = side * (n + 1) + i;
      const [r0, c0] = edge[k] as [number, number];
      const [r1, c1] = edge[k + 1] as [number, number];
      // Both faces: a skirt is seen from whichever side the gap opens.
      out.push(v(r0, c0), base + k, v(r1, c1), v(r1, c1), base + k, base + k + 1);
      out.push(v(r0, c0), v(r1, c1), base + k, v(r1, c1), base + k + 1, base + k);
    }
  }
  return new Uint32Array(out);
}

/** The height of a piece's surface at a place inside it, bilinear in its grid. */
export function surfaceAt(mesh: PieceMesh, latitude: number, longitude: number): number {
  const n = TERRAIN.grid;
  const [fx, fy] = tileXY(latitude, longitude, mesh.key.z);
  const gx = Math.min(Math.max((fx - mesh.key.x) * n, 0), n);
  const gy = Math.min(Math.max((fy - mesh.key.y) * n, 0), n);
  const c0 = Math.min(Math.floor(gx), n - 1);
  const r0 = Math.min(Math.floor(gy), n - 1);
  const tx = gx - c0;
  const ty = gy - r0;
  const h = (r: number, c: number) => mesh.heights[r * (n + 1) + c] as number;
  return (
    (h(r0, c0) * (1 - tx) + h(r0, c0 + 1) * tx) * (1 - ty) +
    (h(r0 + 1, c0) * (1 - tx) + h(r0 + 1, c0 + 1) * tx) * ty
  );
}

/** Where a piece's centre lies in the frame of `origin`: the offset its mesh is drawn at. */
export function pieceOffset(mesh: PieceMesh, origin: Origin): Vec3 {
  return toLocal(origin, mesh.origin.latitude, mesh.origin.longitude, 0);
}

/**
 * The terrain's pieces for a moving eye: selects them, asks for the tiles they want (the roots
 * around the eye first), and builds a piece's mesh again when a finer tile for it has arrived, at
 * most `budget` a call.
 */
export class TerrainPieces {
  private readonly meshes = new Map<string, PieceMesh>();

  constructor(readonly terrain: Terrain) {}

  /** The meshes to draw for the eye; pieces whose heights are not loaded yet are left out. */
  at(eye: Place, budget = Number.POSITIVE_INFINITY): { meshes: PieceMesh[]; built: number } {
    const pieces = selectPieces(this.terrain, eye);
    const wanted: PieceKey[] = [];
    const keep = new Set<string>();
    const meshes: PieceMesh[] = [];
    let built = 0;
    for (const piece of pieces) {
      const k = `${piece.z}/${piece.x}/${piece.y}`;
      keep.add(k);
      const data = dataOf(this.terrain, piece, wanted);
      if (!data) continue;
      let mesh = this.meshes.get(k);
      if ((!mesh || mesh.data.z !== data.z) && built < budget) {
        mesh = pieceMesh(this.terrain, piece, data);
        this.meshes.set(k, mesh);
        built += 1;
      }
      if (mesh) meshes.push(mesh);
    }
    for (const k of this.meshes.keys()) if (!keep.has(k)) this.meshes.delete(k);
    // The roots not tried yet: pieces are chosen only among loaded roots, so without them the view
    // would never ask for a tile.
    for (const root of roots(this.terrain, eye)) {
      if (this.terrain.loaded(root.z, root.x, root.y) === undefined) wanted.push(root);
    }
    for (const tile of wanted) void this.terrain.load(tile.z, tile.x, tile.y);
    return { meshes, built };
  }
}
