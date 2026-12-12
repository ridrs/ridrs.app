// SPDX-License-Identifier: AGPL-3.0-or-later
// Direction arrows of the overview map (site/app.js): the parts of the video lines where the direction of the video can be shown.
// Where another shown video rides the same road the other way, the direction says nothing: those parts get no arrows.

const RAD = Math.PI / 180, M_PER_DEG = 111320;

/** Defaults: sample spacing along a line, how close another line must run to count as the same road, how opposite it must head. */
export const DIR = { stepM: 300, nearM: 40, oppositeCos: -0.7 };

// Cell size of the grid in degrees (~220 m north-south); a segment goes into every cell its bounding box touches.
const CELL = 0.002;
const cellKey = (cx, cy) => cx * 200003 + cy; // a number: string keys make the grid several times slower

/** [[lon, lat], …] → points at most stepM apart, the line's own vertices kept. */
function densify(line, stepM) {
  const out = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], [bx, by] = line[i];
    const k = Math.cos(((ay + by) / 2) * RAD);
    const d = Math.hypot((bx - ax) * k, by - ay) * M_PER_DEG;
    const n = Math.ceil(d / stepM);
    for (let j = 1; j < n; j++) out.push([ax + ((bx - ax) * j) / n, ay + ((by - ay) * j) / n]);
    out.push(line[i]);
  }
  return out;
}

/**
 * `lines`: [{id, coords: [[lon, lat], …], …props}]. Returns the runs of each line along which no other line runs the opposite way
 * within nearM: [{id, coords, …props}], each with at least two points, in the line's direction.
 */
export function arrowRuns(lines, opts = {}) {
  const { stepM, nearM, oppositeCos } = { ...DIR, ...opts };
  const dense = lines.map((l) => (l.coords?.length > 1 ? densify(l.coords, stepM) : []));
  // grid of segments: [line index, ax, ay, bx, by]
  const grid = new Map();
  dense.forEach((pts, li) => {
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
      const seg = [li, ax, ay, bx, by];
      for (let cx = Math.floor(Math.min(ax, bx) / CELL); cx <= Math.floor(Math.max(ax, bx) / CELL); cx++)
        for (let cy = Math.floor(Math.min(ay, by) / CELL); cy <= Math.floor(Math.max(ay, by) / CELL); cy++) {
          const key = cellKey(cx, cy);
          const list = grid.get(key);
          if (list) list.push(seg); else grid.set(key, [seg]);
        }
    }
  });
  // Is segment i of line li (from pts[i-1] to pts[i]) ridden the other way by another line near its middle?
  const opposed = (li, pts, i) => {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    const px = (ax + bx) / 2, py = (ay + by) / 2, k = Math.cos(py * RAD);
    const ux = (bx - ax) * k, uy = by - ay, ul = Math.hypot(ux, uy);
    if (!ul) return false;
    // only the cells within nearM; a segment in several cells is looked at more than once: harmless, the first hit answers
    const ry = nearM / M_PER_DEG, rx = ry / k;
    for (let cx = Math.floor((px - rx) / CELL); cx <= Math.floor((px + rx) / CELL); cx++)
      for (let cy = Math.floor((py - ry) / CELL); cy <= Math.floor((py + ry) / CELL); cy++) {
        const list = grid.get(cellKey(cx, cy));
        if (list) for (const s of list) {
          if (s[0] === li) continue;
          const vx = (s[3] - s[1]) * k, vy = s[4] - s[2], vl = Math.hypot(vx, vy);
          if (!vl || (ux * vx + uy * vy) / (ul * vl) > oppositeCos) continue;
          const wx = (px - s[1]) * k, wy = py - s[2];
          const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / (vl * vl)));
          if (Math.hypot(wx - t * vx, wy - t * vy) * M_PER_DEG <= nearM) return true;
        }
      }
    return false;
  };
  const out = [];
  dense.forEach((pts, li) => {
    const { coords: _, ...props } = lines[li];
    let run = null;
    for (let i = 1; i < pts.length; i++) {
      if (opposed(li, pts, i)) { run = null; continue; }
      if (!run) { run = [pts[i - 1]]; out.push({ ...props, coords: run }); }
      run.push(pts[i]);
    }
  });
  return out;
}
