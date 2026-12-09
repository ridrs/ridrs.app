// Prototype: Gaussian smoothing over raw arc length (xy σ=6 m, elevation σ=25 m) at 1 m, then the same metrics.
import { readFileSync, writeFileSync } from 'node:fs';
const [file, out] = process.argv.slice(2);
const t = readFileSync(file, 'utf8');
const p = [...t.matchAll(/lat="([^"]+)" lon="([^"]+)"><ele>([^<]+)/g)].map((m) => [+m[1], +m[2], +m[3]]);
const R = 6371008.8, r = Math.PI / 180, c = Math.cos(p[0][0] * r);
const xy = p.map((q) => [(q[1] - p[0][1]) * r * R * c, (q[0] - p[0][0]) * r * R, q[2]]);
const s = [0]; for (let i = 1; i < xy.length; i++) s.push(s[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]));
const L = s.at(-1), n = Math.floor(L);
const raw = []; let j = 0;
for (let k = 0; k <= n; k++) { while (s[j + 1] < k) j++; const f = (k - s[j]) / (s[j + 1] - s[j] || 1); raw.push([0, 1, 2].map((d) => xy[j][d] + (xy[j + 1][d] - xy[j][d]) * f)); }
const blur = (dim, sigma) => { const R2 = Math.ceil(3 * sigma), w = []; for (let k = -R2; k <= R2; k++) w.push(Math.exp(-0.5 * (k / sigma) ** 2));
  return raw.map((_, i) => { let a = 0, b = 0; for (let k = -R2; k <= R2; k++) { const q = Math.min(n, Math.max(0, i + k)); a += w[k + R2] * raw[q][dim]; b += w[k + R2]; } return a / b; }); };
const X = blur(0, 6), Y = blur(1, 6), Z = blur(2, 25);
let dev = 0; for (let i = 0; i <= n; i++) dev = Math.max(dev, Math.hypot(X[i] - raw[i][0], Y[i] - raw[i][1]));
const devs = raw.map((q, i) => Math.hypot(X[i] - q[0], Y[i] - q[1])).sort((a, b) => a - b);
console.log(`smoothed at 1 m: max offset from GPX ${dev.toFixed(2)} m, p99 ${devs[Math.floor(.99 * devs.length)].toFixed(2)} m`);
const lines = [];
for (let i = 0; i <= n; i += 1) lines.push(`<trkpt lat="${(p[0][0] + Y[i] / R / r).toFixed(9)}" lon="${(p[0][1] + X[i] / R / r / c).toFixed(9)}"><ele>${Z[i].toFixed(4)}</ele></trkpt>`);
writeFileSync(out, `<gpx><trk><trkseg>\n${lines.join('\n')}\n</trkseg></trk></gpx>`);
