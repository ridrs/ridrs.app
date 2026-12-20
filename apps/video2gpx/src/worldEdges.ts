// SPDX-License-Identifier: AGPL-3.0-or-later
// Retaining walls, scarps and video faces as steps in one closed height field.
// A two-metre laser raster blurs a vertical wall into a slope several metres
// wide. Near an edge the ground therefore keeps the foot level on the low side
// and the crown level on the high side, then returns to the raster. The face
// itself is a strip of the edge's width (ten centimetres for a wall).

// Viewer metres. `high` is the side of the upper ground: +1 to the right of
// the line direction, using the road's right normal (-dz, dx).
export type EdgePoint = [x: number, z: number, top: number, low: number, width: number];
export interface EdgeLine {
  kind?: string;
  high: 1 | -1;
  points: EdgePoint[];
}

type Ground = (x: number, z: number) => number | null;
type Plan = { x: number; z: number };

// Beyond the end of a line the step fades into the raster.
export const FADE = 2;
const BUCKET = 8;
const EPS = 2e-3;

const clamp = (t: number) => Math.max(0, Math.min(1, t));
function ease(t: number) {
  t = clamp(t);
  return t * t * (3 - 2 * t);
}

interface Segment {
  id: number;
  ax: number;
  az: number;
  ux: number;
  uz: number;
  len: number;
  nx: number;
  nz: number;
  a: EdgePoint;
  b: EdgePoint;
  first: boolean;
  last: boolean;
  // Bisector normals at inner joints, for points in the wedge outside a bend.
  ja?: [number, number];
  jb?: [number, number];
  prev?: Segment;
  next?: Segment;
}

export interface Rail {
  id: number;
  // 0 the foot, 1 the crown; undefined for the shaping lines in the bands.
  kind?: 0 | 1;
  points: Plan[];
  // Subdivisions per input segment, shared by foot and crown for paired vertices.
  steps: number[];
}

export class Edges {
  readonly band: number;
  readonly segments: Segment[] = [];
  private buckets = new Map<string, Segment[]>();

  // `clearance` is the distance to another surface that keeps its own
  // triangulation, such as a shoreline cell. The correction fades out before it.
  constructor(
    readonly lines: EdgeLine[],
    private raw: Ground,
    step: number,
    private clearance: (x: number, z: number) => number = () => Infinity,
  ) {
    // Beyond the blur of the raster and of the preview grid's own interpolation.
    this.band = Math.max(3.5, step + 1.5);
    lines.forEach((line, id) => {
      const p = line.points;
      for (let i = 1; i < p.length; i++) {
        const [ax, az] = p[i - 1],
          [bx, bz] = p[i];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 1e-6) continue;
        const ux = (bx - ax) / len,
          uz = (bz - az) / len;
        const seg: Segment = {
          id, ax, az, ux, uz, len,
          nx: -uz * line.high,
          nz: ux * line.high,
          a: p[i - 1],
          b: p[i],
          first: i === 1,
          last: i === p.length - 1,
        };
        const r = this.reach(seg);
        const box = [Math.min(ax, bx) - r, Math.min(az, bz) - r, Math.max(ax, bx) + r, Math.max(az, bz) + r] as const;
        const prev = this.segments[this.segments.length - 1];
        if (prev && prev.id === id && !seg.first) {
          const bx = prev.nx + seg.nx,
            bz = prev.nz + seg.nz,
            bl = Math.hypot(bx, bz);
          if (bl > 1e-6) seg.ja = prev.jb = [bx / bl, bz / bl];
          seg.prev = prev;
          prev.next = seg;
        }
        this.segments.push(seg);
        for (let u = Math.floor(box[0] / BUCKET); u <= Math.floor(box[2] / BUCKET); u++)
          for (let v = Math.floor(box[1] / BUCKET); v <= Math.floor(box[3] / BUCKET); v++) {
            const key = u + "," + v;
            let list = this.buckets.get(key);
            if (!list) this.buckets.set(key, (list = []));
            list.push(seg);
          }
      }
    });
  }

  reach(seg: Segment) {
    return this.band + Math.max(seg.a[4], seg.b[4]) / 2 + FADE;
  }

  get empty() {
    return !this.segments.length;
  }

  // `raw` is the raster height here. `pinned` marks ground that the road
  // must not blend towards its own height: a face and the ground above it.
  // Every edge near the point contributes. The ground above a crown is a
  // lower bound that no other edge may cut into, so stacked terraces never
  // open a trench behind a wall. The ground below a foot is an upper bound
  // that yields to the face of another edge.
  correct(x: number, z: number, raw: number): { y: number; pinned: boolean; upper: number } {
    let lower = -Infinity,
      upper = Infinity,
      face: number | undefined,
      faceDistance = Infinity,
      pinned = false;
    const band = this.band;
    for (const seg of this.buckets.get(Math.floor(x / BUCKET) + "," + Math.floor(z / BUCKET)) ?? []) {
      let proj = (x - seg.ax) * seg.ux + (z - seg.az) * seg.uz;
      // A point exactly on a joint belongs to both segments.
      if (proj < 0 && proj > -1e-6) proj = 0;
      if (proj > seg.len && proj < seg.len + 1e-6) proj = seg.len;
      const t = Math.max(0, Math.min(seg.len, proj));
      const beyond = seg.first && proj < 0 ? -proj : seg.last && proj > seg.len ? proj - seg.len : 0;
      if (beyond >= FADE) continue;
      // Past an inner joint, measure across the bisector of the bend, but only
      // in the wedge outside the bend. Inside it the neighbour applies.
      const other = proj < 0 ? seg.prev : seg.next;
      const along = other ? (x - other.ax) * other.ux + (z - other.az) * other.uz : 0;
      const outside = !!other && (proj < 0 ? along > other.len : along < 0);
      const joint = !outside ? undefined : proj < 0 ? seg.ja : proj > seg.len ? seg.jb : undefined;
      if (!beyond && (proj < 0 || proj > seg.len) && !joint) continue;
      const [nx, nz] = joint ?? [seg.nx, seg.nz];
      const f = t / seg.len;
      const mix = (k: number) => seg.a[k] + f * (seg.b[k] - seg.a[k]);
      const hw = mix(4) / 2;
      const s = (x - seg.ax - seg.ux * t) * nx + (z - seg.az - seg.uz * t) * nz;
      if (Math.abs(s) - hw > band) continue;
      const top = mix(2),
        low = mix(3);
      const weight = 1 - ease(beyond / FADE);
      const blend = (y: number) => raw + weight * (y - raw);
      // Foot and crown vertices lie exactly on the boundary: count them to their side.
      if (s >= hw - EPS) {
        const v = Math.max(0, s - hw),
          d = band - v;
        const far = this.raw(x + nx * d, z + nz * d) ?? raw;
        // Never raise the ground by more than the step above its foot: a larger
        // lift means the edge does not fit the raster here.
        const terrace = Math.min(top + (far - top) * ease(v / band), Math.max(raw, low) + top - low + 0.5);
        lower = Math.max(lower, blend(Math.max(raw, terrace)));
        pinned = true;
      } else if (s <= -hw + EPS) {
        const v = Math.max(0, -s - hw),
          d = band - v;
        const far = this.raw(x - nx * d, z - nz * d) ?? raw;
        upper = Math.min(upper, blend(Math.min(raw, low + (far - low) * ease(v / band))));
      } else {
        const lo = Math.min(low, raw),
          hi = Math.max(top, raw);
        const distance = Math.hypot(s, beyond);
        if (distance < faceDistance) {
          faceDistance = distance;
          face = blend(lo + ((hi - lo) * (s + hw)) / (2 * hw));
        }
        pinned = true;
      }
    }
    // Crown before face before foot.
    const y = Math.max(face ?? Math.min(raw, upper), lower);
    if (y === raw && !pinned) return { y, pinned, upper: Infinity };
    const keep = ease(this.clearance(x, z) / FADE);
    if (keep < 1) {
      const kept = raw + keep * (y - raw);
      return { y: kept, pinned: pinned && keep > 0, upper: Infinity };
    }
    return { y, pinned, upper: face === undefined && lower === -Infinity ? upper : Infinity };
  }

  // Foot, crown and two shaping lines on either side, as offset polylines.
  // Each line also continues past both ends into the fading zone.
  rails(): Rail[] {
    const rails: Rail[] = [];
    this.lines.forEach((line, id) => {
      const p = line.points;
      if (p.length < 2 || !this.segments.some((s) => s.id === id)) return;
      const n = p.map((_, i) => {
        const a = p[Math.max(0, i - 1)],
          b = p[Math.min(p.length - 1, i + 1)];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return { ux: (b[0] - a[0]) / len, uz: (b[1] - a[1]) / len };
      });
      const steps = p.slice(1).map((q, i) => Math.max(1, Math.ceil(Math.hypot(q[0] - p[i][0], q[1] - p[i][1]))));
      const offsets: [number, (hw: number) => number, 0 | 1 | undefined][] = [
        [-1, (hw) => hw + this.band, undefined],
        [-1, (hw) => hw + this.band / 2, undefined],
        [-1, (hw) => hw, 0],
        [1, (hw) => hw, 1],
        [1, (hw) => hw + this.band / 2, undefined],
        [1, (hw) => hw + this.band, undefined],
      ];
      for (const [sign, distance, kind] of offsets) {
        const points = p.map(([x, z, , , width], i) => {
          // Miter at an interior vertex keeps the perpendicular offset to both segments.
          const { ux, uz } = n[i];
          const d = (sign * distance(width / 2)) * line.high;
          const prev = p[i - 1],
            next = p[i + 1];
          let scale = 1;
          if (prev && next) {
            const ax = x - prev[0],
              az = z - prev[1],
              la = Math.hypot(ax, az) || 1;
            const cos = (ax / la) * ux + (az / la) * uz;
            scale = 1 / Math.max(0.5, cos);
          }
          return { x: x - uz * d * scale, z: z + ux * d * scale };
        });
        // Fade zone: continue straight past both ends.
        const head = points[0],
          tail = points[points.length - 1];
        const extend = (q: Plan, u: { ux: number; uz: number }, sign: number) =>
          [FADE / 2, FADE].map((e) => ({ x: q.x + sign * u.ux * e, z: q.z + sign * u.uz * e }));
        rails.push({
          id,
          kind,
          points: [...extend(head, n[0], -1).reverse(), ...points, ...extend(tail, n[p.length - 1], 1)],
          steps: [1, 1, ...steps, 1, 1],
        });
      }
    });
    return rails;
  }
}
