// SPDX-License-Identifier: AGPL-3.0-or-later
// Geometry is anchored to the triangles shown in the viewer, not to the full-resolution source DTM.
import type { ObjectMesh } from "./world";

type Point = [number, number, number];
type Corner = [number, number, number?]; // east, south, roof rise above eaves
interface House {
  rings: Corner[][];
  roof: Corner[];
  walls?: [Corner, Corner][];
  steps?: [Corner, Corner, Corner, Corner][];
  triangles: number[];
  height: number;
  heightSource?: string;
  levels: number;
  wallColor: Point;
  roofColor: Point;
}
export interface Scenery {
  houses: House[];
  trees: [x: number, z: number, height: number, radius: number, type: number][];
  cover: { x0: number; z0: number; rows: number; cols: number; step: number; cells: string; legend: string[] };
  summary: { buildings: number; heightSource: { estimate?: number; lidar?: number }; formSource?: { lidar?: number }; roofSource: { local?: number } };
}
export type Layer = "trees" | "houses" | "windows";
type Ground = (x: number, z: number) => number | null;
const colors: Record<string, Point> = {
  wood: [66, 94, 58], scrub: [112, 132, 79], grass: [155, 169, 97], field: [183, 162, 104],
  orchard: [132, 147, 78], olive: [149, 154, 104], citrus: [116, 135, 66], vine: [163, 159, 89],
  bare: [184, 164, 139], built: [178, 165, 145], house: [177, 158, 133], street: [150, 143, 125],
};

// The original material still owns water, pavement, cliffs and the shore.
export function coverColors(grid: Scenery["cover"], { positions, surface }: ObjectMesh) {
  const palette = grid.legend.map(key => colors[key]);
  const rgba = new Uint8Array(positions.length / 3 * 4);
  let used = false;
  for (let i = 0; i < positions.length / 3; i++) {
    if (surface[i*2] !== 100 || surface[i*2+1] !== -1) continue;
    const c = Math.round((positions[3*i] - grid.x0) / grid.step);
    const r = Math.round((positions[3*i+2] - grid.z0) / grid.step);
    if (c < 0 || c >= grid.cols || r < 0 || r >= grid.rows) continue;
    const rgb = palette[grid.cells.charCodeAt(r*grid.cols+c)-65];
    if (!rgb) continue;
    rgba.set(rgb, i*4);
    rgba[i*4+3] = 255;
    used = true;
  }
  return used ? rgba : undefined;
}

export class Batch {
  positions: number[] = [];
  slopes: number[] = [];
  surface: number[] = [];
  indices: number[] = [];

  vertex(x: number, y: number, z: number, rgb: Point, shade: number) {
    this.positions.push(x, y, z);
    this.slopes.push(rgb[0]*shade/255, rgb[1]*shade/255);
    this.surface.push(-128, rgb[2]*shade/255);
    return this.positions.length/3-1;
  }
  quad(a: number, b: number, c: number, d: number) {
    this.indices.push(a, b, c, a, c, d);
  }
  mesh(): ObjectMesh {
    return { positions: Float32Array.from(this.positions), slopes: Float32Array.from(this.slopes),
      surface: Float32Array.from(this.surface), indices: Uint32Array.from(this.indices) };
  }
}

function building(h: House, ground: Ground, body: Batch, windows: Batch) {
  const heights = h.rings.flatMap(ring => ring.map(([x, z]) => ground(x, z)));
  if (!heights.length || heights.some(y => y == null || !Number.isFinite(y))) return;
  // Corner probes alone miss a wall crossing a road or a water channel.
  for (const ring of h.rings) {
    for (let i = 0; i < ring.length; i++) {
      const [x,z] = ring[i], [a,b] = ring[(i+1)%ring.length];
      const steps = Math.ceil(Math.hypot(a-x,b-z)/1.5);
      for (let j = 1; j < steps; j++) {
        const y = ground(x+(a-x)*j/steps, z+(b-z)*j/steps);
        if (y == null || !Number.isFinite(y)) return;
      }
    }
  }
  const levels = (heights as number[]).sort((a,b) => a-b);
  const low = levels[0], high = levels[levels.length-1];
  if (high-low > Math.max(12, h.height*1.6)) return;
  const mid = Math.floor(levels.length/2);
  const datum = (levels[mid] + levels[Math.floor((levels.length-1)/2)])/2;
  // Do not lift observed roofs to clear an incompatible hillside.
  const surveyed = h.heightSource === "lidar" || h.heightSource === "height";
  const eaves = surveyed ? datum + h.height : Math.max(high+1.6, datum + h.height);
  if (!h.walls && eaves < high+.3) return;
  const edges = h.walls ?? h.rings.flatMap(ring =>
    ring.map((p,i): [Corner,Corner] => [p, ring[(i+1)%ring.length]]));
  // A low wing must clear its own hillside, even when the opposite wing is much taller.
  if (h.walls) {
    for (const [[x,z,u=0],[a,b,v=0]] of edges) {
      const n = Math.max(1,Math.ceil(Math.hypot(a-x,b-z)/1.5));
      for (let j=0; j<=n; j++) {
        const y = ground(x+(a-x)*j/n,z+(b-z)*j/n);
        if (y == null || !Number.isFinite(y) || y+.3 > eaves+u+(v-u)*j/n) return;
      }
    }
  }
  const base = eaves - h.height;
  const rise = h.height / h.levels;
  for (const [[x,z,u=0],[a,b,v=0]] of edges) {
    const length = Math.hypot(a-x, b-z);
    if (length < 0.01) continue;
    const dx = (a-x)/length, dz = (b-z)/length;
    // Exterior rings are CCW in the x,z plane. Courtyards use the opposite winding.
    const light = 0.74 + 0.32*Math.max(0, -0.84*dz-0.54*dx);
    const wall = (s: number, y: number, shade: number) => body.vertex(x+dx*s, y, z+dz*s, h.wallColor, light*shade);
    body.quad(wall(0,low-1,.70), wall(length,low-1,.70), wall(length,eaves+v,1), wall(0,eaves+u,1));
    const bays = Math.floor(length/3);
    if (!bays || rise < 2) continue;
    for (let j = 0; j < bays; j++) {
      const s = length*(j+.5)/bays;
      const gx = x+dx*s+dz*.06, gz = z+dz*s-dx*.06;
      const y = ground(gx, gz);
      if (y === null) continue;
      const ceiling = eaves+u+(v-u)*s/length-.55*Math.abs(v-u)/length;
      const floors = h.walls ? Math.ceil((ceiling-base)/rise) : h.levels;
      for (let floor = 0; floor < floors; floor++) {
        const sill = base + (floor+.28)*rise;
        if (sill < y+.2) continue;
        const glass: Point = (j+floor)%4 === 1 ? [88, 98, 97] : [57, 69, 72];
        const corner = (w: number, dy: number) => windows.vertex(gx+w*dx, sill+dy, gz+w*dz, glass, light);
        const top = Math.min(1.65, .5*rise);
        if (sill+top > ceiling-.12) break;
        windows.quad(corner(-.55,0), corner(.55,0), corner(.55,top), corner(-.55,top));
      }
    }
  }
  for (const step of h.steps ?? []) {
    const [a,b,c,d] = step.map(([x,z,r=0]) => body.vertex(x,eaves+r,z,h.wallColor,.84));
    body.quad(a,b,c,d);
  }
  // Independent triangle normals keep ridges sharp even when they share coordinates.
  for (let i = 0; i < h.triangles.length; i += 3) {
    const [a, b, c] = h.triangles.slice(i,i+3).map(k => h.roof[k]);
    const ux = b[0]-a[0], uz = b[1]-a[1], uy = (b[2]??0)-(a[2]??0);
    const vx = c[0]-a[0], vz = c[1]-a[1], vy = (c[2]??0)-(a[2]??0);
    const nx = uy*vz-uz*vy, ny = uz*vx-ux*vz, nz = ux*vy-uy*vx;
    const sun = Math.sign(ny)*(-.6*nx+.7*ny+.38*nz)/(Math.hypot(nx,ny,nz)||1);
    for (const [x,z,r=0] of [a,b,c]) body.indices.push(body.vertex(x, eaves+r, z, h.roofColor, .68+.36*Math.max(0,sun)));
  }
}

const foliage: Point[] = [[82, 121, 61], [83, 129, 42], [126, 143, 75], [133, 153, 99], [126, 151, 59]];
function plant(batch: Batch, [x,z,h,r,kind]: Scenery["trees"][number], ground: Ground) {
  const y = ground(x,z);
  if (y == null || !Number.isFinite(y)) return;
  const angle = (x*5+z*13)%6.28;
  const shade = .91+.12*Math.cos(angle*2)+.09*Math.sin(x*.044+z*.064);
  const rgb: Point = [...foliage[kind]];
  // Broadleaf stands vary in hue as well as value. Offset the upper ring by half a facet.
  rgb[0] += 11*Math.cos(x*.054-z*.045);
  rgb[2] += 12*Math.sin(z*.03);
  const foot = batch.vertex(x, y-.7, z, rgb, .40*shade);
  const top = batch.vertex(x+.16*r*Math.cos(angle), y+h, z+.16*r*Math.sin(angle), rgb, 1.17*shade);
  const sides = 5;
  for (let j = 0; j < sides; j++) {
    for (let tier = 0; tier < 2; tier++) {
      const a = angle+(j+.5*tier)*2*Math.PI/sides;
      const dx = Math.cos(a), dz = Math.sin(a);
      const light = .64+.31*tier+.24*(-.84*dx+.54*dz);
      const radius = r*(1-.24*tier+.12*Math.cos(3*a+angle));
      batch.vertex(x+radius*dx, y+h*(.38+.39*tier+.09*Math.sin(3*a)), z+radius*dz, rgb, light*shade);
    }
    const k = top+1+2*j, next = top+1+2*((j+1)%sides);
    batch.indices.push(foot,k,next, k,next,k+1, k+1,next,next+1, top,next+1,k+1);
  }
}

export function sceneryMeshes(scene: Scenery, ground: Ground, skipped: number[] = []) {
  const tiles = new Map<string,{ x: number; z: number; layer: Layer; batch: Batch }>();
  function tile(x: number, z: number, layer: Layer) {
    const a = Math.floor(x/192), b = Math.floor(z/192), key = [a,b,layer].join(",");
    let t = tiles.get(key);
    if (!t) {
      t = { x: (a+.5)*192, z: (b+.5)*192, layer, batch: new Batch() };
      tiles.set(key,t);
    }
    return t.batch;
  }
  for (const [i, house] of scene.houses.entries()) {
    const [x,z] = house.rings[0][0];
    const walls = tile(x,z,"houses");
    const start = walls.indices.length;
    building(house, ground, walls, tile(x,z,"windows"));
    if (walls.indices.length === start) skipped.push(i);
  }
  const result: { x: number; z: number; layer: Layer; mesh: ObjectMesh }[] = [];
  function pack() {
    for (const {x,z,layer,batch} of tiles.values()) {
      if (batch.indices.length) result.push({x,z,layer,mesh:batch.mesh()});
    }
    tiles.clear();
  }
  pack();
  // Release the temporary number arrays as each band of crowns is packed.
  for (const [i,p] of scene.trees.entries()) {
    if (i && i%8192 === 0) pack();
    plant(tile(p[0],p[1],"trees"), p, ground);
  }
  pack();
  return result;
}
