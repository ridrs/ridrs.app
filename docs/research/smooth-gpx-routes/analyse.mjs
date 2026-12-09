// Measures a route GPX as the road view uses it: heading kinks per point, elevation steps,
// and the camera's yaw/pitch over time at a steady speed, like cameraAt in road-view.
import { readFileSync } from 'node:fs';

const file = process.argv[2];
const speed = Number(process.argv[3] ?? 8); // m/s
const fps = 60;
const text = readFileSync(file, 'utf8');
const pts = [...text.matchAll(/<trkpt lat="([^"]+)" lon="([^"]+)"><ele>([^<]+)<\/ele>/g)].map((m) => ({
  lat: +m[1], lon: +m[2], ele: +m[3],
}));
const R = 6371008.8, rad = Math.PI / 180;
const lat0 = pts[0].lat;
const xy = pts.map((p) => [(p.lon - pts[0].lon) * rad * R * Math.cos(lat0 * rad), (p.lat - pts[0].lat) * rad * R, p.ele]);
const dist = [0];
for (let i = 1; i < xy.length; i++) dist.push(dist[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]));
const L = dist.at(-1);
console.log(`points ${pts.length}, length ${(L / 1000).toFixed(1)} km, mean spacing ${(L / (pts.length - 1)).toFixed(2)} m`);

// heading change at each vertex
const turns = [];
for (let i = 1; i + 1 < xy.length; i++) {
  const h1 = Math.atan2(xy[i][1] - xy[i - 1][1], xy[i][0] - xy[i - 1][0]);
  const h2 = Math.atan2(xy[i + 1][1] - xy[i][1], xy[i + 1][0] - xy[i][0]);
  let d = (h2 - h1) / rad; d = ((d + 540) % 360) - 180;
  turns.push(Math.abs(d));
}
const q = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s[Math.floor(p * (s.length - 1))]; };
const nonzero = turns.filter((t) => t > 0.05);
console.log(`vertex turn °: share >0.05° ${(nonzero.length / turns.length * 100).toFixed(1)}%  p50 ${q(nonzero, .5).toFixed(2)} p90 ${q(nonzero, .9).toFixed(2)} p99 ${q(nonzero, .99).toFixed(2)} max ${turns.reduce((a, b) => Math.max(a, b), 0).toFixed(1)}`);
// runs: how far apart are the kinks (sharp vertices >1°) -> OSM node spacing
const sharp = []; for (let i = 0; i < turns.length; i++) if (turns[i] > 1) sharp.push(dist[i + 1]);
const gaps = sharp.slice(1).map((d, i) => d - sharp[i]);
console.log(`kinks >1°: ${sharp.length}, spacing p50 ${q(gaps, .5).toFixed(1)} m; straight runs between them collinear`);
// edge displacement: at a vertex turning θ the outer edge (3 m off) breaks by θ; at 3 m off the visible kink
// elevation
const de = []; for (let i = 1; i + 1 < xy.length; i++) de.push(Math.abs((xy[i + 1][2] - xy[i][2]) - (xy[i][2] - xy[i - 1][2])));
console.log(`elevation 2nd diff (m per 5 m): p50 ${q(de, .5).toFixed(2)} p90 ${q(de, .9).toFixed(2)} p99 ${q(de, .99).toFixed(2)} -> gradient jumps p90 ${(q(de, .9) / 5 * 100).toFixed(1)} %`);

// camera like cameraAt: eye = linear point at d, target = mean of points 20..65 m ahead
const seg = (d) => { let lo = 0, hi = dist.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (dist[m] <= d) lo = m; else hi = m - 1; } return lo; };
const at = (d) => { d = Math.min(Math.max(d, 0), L); const i = Math.min(seg(d), xy.length - 2); const f = (d - dist[i]) / (dist[i + 1] - dist[i] || 1); return [0, 1, 2].map((k) => xy[i][k] + (xy[i + 1][k] - xy[i][k]) * f); };
const cam = (d) => {
  const e = at(d); e[2] += 1.6;
  const t = [20, 35, 50, 65].map((m) => at(d + m)); const mt = [0, 1, 2].map((k) => t.reduce((s, p) => s + p[k], 0) / 4); mt[2] += 1.2;
  return { yaw: Math.atan2(mt[1] - e[1], mt[0] - e[0]), pitch: Math.atan2(mt[2] - e[2], Math.hypot(mt[0] - e[0], mt[1] - e[1])), y: e[2] };
};
const dt = 1 / fps; const N = Math.min(Math.floor((L - 100) / speed / dt), fps * 60 * 30);
let prev = cam(0), prevRate = 0, prevVy = 0; const yawAcc = [], pitchRate = [], vyJump = [];
for (let n = 1; n < N; n++) {
  const c = cam(n * dt * speed);
  let dy = c.yaw - prev.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  const rate = dy / dt; // rad/s
  yawAcc.push(Math.abs(rate - prevRate) / dt / rad); // °/s²
  pitchRate.push(Math.abs(c.pitch - prev.pitch) / dt / rad);
  const vy = (c.y - prev.y) / dt; vyJump.push(Math.abs(vy - prevVy)); prevVy = vy;
  prevRate = rate; prev = c;
}
console.log(`camera @ ${speed} m/s, ${fps} fps, ${(N * dt / 60).toFixed(0)} min:`);
console.log(`  yaw accel °/s²  p50 ${q(yawAcc, .5).toFixed(1)} p90 ${q(yawAcc, .9).toFixed(1)} p99 ${q(yawAcc, .99).toFixed(1)}  (smooth driving: a few °/s²)`);
console.log(`  eye vertical speed jump m/s per frame p90 ${q(vyJump, .9).toFixed(3)} p99 ${q(vyJump, .99).toFixed(3)}; frames with jump >0.01: ${(vyJump.filter((v) => v > 0.01).length / vyJump.length * 100).toFixed(1)} %`);
console.log(`  period of eye-height kinks: every ${(L / (pts.length - 1) / speed * 1000).toFixed(0)} ms (a GPX point every ${(L / (pts.length - 1)).toFixed(1)} m)`);
