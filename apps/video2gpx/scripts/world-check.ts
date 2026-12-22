// SPDX-License-Identifier: AGPL-3.0-or-later
import { Terrain, WorldCamera } from "../src/world";
import { roadSections, streetSections, crossSection } from "../src/worldRoad";
import { footprint, outsideRoad, type GroundPoint, type Footprint } from "../src/worldRoadCut";
import { godotView } from "../src/godotView";

// Measure plan overlap using the renderer's own clipping planes. A shared
// junction is expected to register here. Inspect the largest pairs visually.
function overlaps(terrain: Terrain) {
  const strips: { id: number; cut: Footprint; p: GroundPoint[]; q: GroundPoint[] }[] = [];
  function collect(id: number, sections: ReturnType<typeof roadSections>) {
    for (const { a, b } of sections) {
      const p = crossSection(a), q = crossSection(b);
      strips.push({ id, cut: footprint(p[0], p[5], q[0], q[5]), p, q });
    }
  }
  const streets = terrain.data.streets ?? [];
  if (streets.length) collect(-1, roadSections(terrain.data));
  streets.forEach((s, i) => collect(i, streetSections(s)));
  strips.sort((a, b) => a.cut.minX - b.cut.minX);
  const pairs = new Map<string, number>();
  let ridePavement = 0, rideWithShoulders = 0, betweenStreets = 0;
  for (const [i, a] of strips.entries()) {
    for (let j = i + 1; j < strips.length; j++) {
      const b = strips[j];
      if (b.cut.minX >= a.cut.maxX) break;
      if (a.id === b.id || a.cut.maxZ <= b.cut.minZ || a.cut.minZ >= b.cut.maxZ) continue;
      const intersection = (l: number, r: number) => {
        const face = [a.p[l], a.q[l], a.q[r], a.p[r]];
        let value = area(face);
        outsideRoad(face, [footprint(b.p[l], b.p[r], b.q[l], b.q[r])], part => { value -= area(part); });
        return value > 1e-7 ? value : 0;
      };
      const pavement = intersection(1, 4);
      if (a.id === -1 || b.id === -1) {
        ridePavement += pavement;
        rideWithShoulders += intersection(0, 5);
      } else if (pavement) {
        betweenStreets += pavement;
        const key = [Math.min(a.id, b.id), Math.max(a.id, b.id)].join("/");
        pairs.set(key, (pairs.get(key) ?? 0) + pavement);
      }
    }
  }
  const largest = [...pairs].sort((a, b) => b[1] - a[1]).slice(0, 5);
  return { ridePavement, rideWithShoulders, betweenStreets, largest };
}

function area(points: GroundPoint[]) {
  let sum = 0;
  const a = points[0];
  for (let i = 2; i < points.length; i++) {
    const b = points[i - 1], c = points[i];
    sum += (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
  }
  return Math.abs(sum) / 2;
}

// Compare nominal shoulders with the lifted laser grid before cutting the mesh.
// Keep missing laser coverage separate and inspect the actual packed pavement too.
function measure(terrain: Terrain) {
  const streets = terrain.data.streets ?? [];
  const metrics = { visible: location.search !== "?hide", runs: streets.length, metres: 0, maxGrade: 0, missingPavement: 0,
    strips: 0, folded: 0, samples: 0, missingLaserEdges: 0, edgesOverOneMetre: 0, measuredEdges: 0,
    maxStripGrade: 0, maxStripGradeChange: 0 };
  const errors: number[] = [];
  for (const [index, street] of streets.entries()) {
    const banks = terrain.data.streetBanks?.[index];
    let previous: number | undefined;
    for (const { a, b } of streetSections(street, banks)) {
      const grade = (b.height - a.height) / Math.hypot(b.x - a.x, b.z - a.z);
      metrics.maxStripGrade = Math.max(metrics.maxStripGrade, Math.abs(grade));
      if (previous !== undefined) {
        metrics.maxStripGradeChange = Math.max(metrics.maxStripGradeChange, Math.abs(grade - previous));
      }
      previous = grade;
      const p = crossSection(a), q = crossSection(b);
      const ring = [p[0], q[0], q[5], p[5]];
      metrics.strips++;
      if (ring.some((u, j) => {
        const v = ring[(j + 1) % 4], w = ring[(j + 2) % 4];
        return (v.x - u.x) * (w.z - v.z) < (v.z - u.z) * (w.x - v.x);
      })) metrics.folded++;
    }
    for (const [i, [x, y, z, half]] of street.entries()) {
      const [ax, ay, az] = street[Math.max(0, i - 1)];
      const [bx, , bz] = street[Math.min(street.length - 1, i + 1)];
      const ds = Math.hypot(x - ax, z - az);
      metrics.samples++;
      metrics.metres += ds;
      if (ds) metrics.maxGrade = Math.max(metrics.maxGrade, Math.abs(y - ay) / ds);
      if (terrain.pavementHeight(x, z) === null) metrics.missingPavement++;
      const length = Math.hypot(bx - ax, bz - az) || 1;
      for (const side of [-1, 1]) {
        const r = side * half / length;
        const h = terrain.lidar(x - r * (bz - az), z + r * (bx - ax));
        if (h === null) metrics.missingLaserEdges++;
        else {
          metrics.measuredEdges++;
          if (Math.abs(h - y) > 1) metrics.edgesOverOneMetre++;
        }
        // Check the two optional source rails against the final triangles.
        const relief = banks?.[i]?.[side < 0 ? 0 : 1];
        if (relief == null) continue;
        const d = side * (half + 2.35) / length;
        const u = x - d * (bz - az), v = z + d * (bx - ax);
        if (terrain.pavementHeight(u, v) !== null) continue;
        const actual = terrain.height(u, v);
        if (actual !== null) errors.push(Math.abs(actual - y - relief));
      }
    }
  }
  errors.sort((a, b) => a - b);
  return { ...metrics, bankSamples: errors.length, bankErrorP90: errors[Math.floor(errors.length * 0.9)] ?? null,
    overlapM2: overlaps(terrain) };
}

async function start() {
  const data = await (await fetch("/data")).json();
  const terrain = new Terrain(location.search === "?hide" ? { ...data, streets: [] } : data);
  const camera = new WorldCamera(terrain);
  const view = godotView(terrain, camera, () => {}, console.error);
  Object.assign(window, {
    metrics: { ...measure(terrain), scenery: terrain.data.scenery?.summary, skippedHouses: terrain.skippedHouses,
      triangles: Object.fromEntries(["trees", "houses", "windows"].map(layer => [layer,
        terrain.ranges.filter(r => r.layer === layer).reduce((sum, r) => sum + r.count/3, 0)])) },
    showPose(pose: WorldCamera["pose"], stage = 4) {
      terrain.sceneryStage = stage;
      Object.assign(camera.pose, pose);
      // Request a scene revision so data-ready waits for the last tile
      // and the rendered frame even after a jump across the whole route.
      view.setTerrain(terrain);
    },
  });
  document.body.append(view.frame);
}
void start();
