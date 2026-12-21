// SPDX-License-Identifier: AGPL-3.0-or-later
import { cameraPath, type Comparison } from "./worldComparison";
import type { HybridMesh } from "./worldHybrid";
import { coverColors } from "./worldScenery";
import { godotMesh } from "./godotMesh";
import { el } from "./util";
import type { Terrain, WorldCamera } from "./world";

// Corridor tiles within this distance are loaded: the horizon ring leaves the corridor to them.
const VIEW = 8256;

export function godotView(terrain: Terrain, camera: WorldCamera, onReady: () => void, onError: (reason: string) => void) {
  const frame = el("iframe", {
    src: "/godot/index.html", title: "3D-Welt in Godot", tabIndex: -1,
  });
  let active = true;
  const timeout = window.setTimeout(() => bridge.fail("Zeitüberschreitung beim Laden der 3D-Welt."), 45000);
  let hybrid: HybridMesh | HybridMesh[] | undefined;
  const bridge = {
    pose: camera.pose,
    view: 0,
    axes: null as number[][] | null,
    fov: 65,
    revision: 0,
    scene: 0,
    path: new Float32Array(),
    connections: new Float32Array(),
    pathRevision: 0,
    showPath: false,
    visible: new Uint32Array(),
    // MapAnything points (ADR 0229): positions, colours packed as red + 256 × green and blue.
    showTerrain: true,
    points: new Float32Array(),
    pointColors: new Float32Array(),
    pointsRevision: 0,
    pointSize: 3,
    mesh(id: number) {
      if (hybrid) return Array.isArray(hybrid) ? hybrid[id] : hybrid;
      const range = terrain.ranges[id];
      const mesh = godotMesh(terrain, range);
      const grid = terrain.data.scenery?.cover;
      if (!grid || range.layer || !terrain.sceneryStage) return mesh;
      return { ...mesh, cover: coverColors(grid, mesh) };
    },
    ready() {
      if (!active) return;
      clearTimeout(timeout);
      frame.dataset.ready = "true";
      onReady();
    },
    fail(reason: string) {
      if (!active) return;
      dispose();
      onError("Godot konnte die 3D-Welt nicht darstellen. " + reason);
    },
  };
  Object.assign(frame, { videoWorld: bridge });

  let pathTrack: Comparison | undefined;
  function flightPath(track: Comparison | undefined, show: boolean) {
    if (track !== pathTrack) {
      pathTrack = track;
      bridge.path = track ? cameraPath(track) : new Float32Array();
      bridge.connections = track ? cameraPath(track, true) : new Float32Array();
      bridge.pathRevision++;
    }
    const available = bridge.path.length + bridge.connections.length > 0;
    bridge.showPath = show && available;
    return available;
  }

  // Refresh the selection after 128 m. Keep at least that much extra terrain
  // beyond the far plane, so moving within this interval never exposes holes.
  let lastX = Infinity, lastZ = Infinity;
  function lens(track?: Comparison) {
    if (!track) {
      frame.removeAttribute("style");
      bridge.fov = 65;
      return;
    }
    const [w, h] = track.size;
    const [fx, fy, cx, cy] = track.lens;
    const scale = Math.max(1, 2 * Math.max(cx, w - cx) / w, 2 * Math.max(cy, h - cy) / h);
    const height = scale * Math.max(1, fy / fx);
    bridge.fov = 360 / Math.PI * Math.atan(height * h / (2 * fy));
    frame.style.width = height * 100 + "%";
    frame.style.transformOrigin = "top left";
    frame.style.transform = "scaleX(" + fx / fy + ")";
    frame.style.height = height * 100 + "%";
    frame.style.left = (cx / w - height * fx / fy / 2) * 100 + "%";
    frame.style.top = (cy / h - height / 2) * 100 + "%";
  }

  // Points near the camera, selected again after 32 m.
  let points: PointSource | undefined, pointX = Infinity, pointZ = Infinity;
  function refreshPoints() {
    const { x, z } = camera.pose;
    pointX = x;
    pointZ = z;
    const picked = points?.(x, z);
    bridge.points = picked?.positions ?? new Float32Array();
    bridge.pointColors = picked?.colors ?? new Float32Array();
    bridge.pointsRevision++;
    bridge.view++;
  }
  function setPoints(source: PointSource | undefined, showTerrain: boolean, size = 3) {
    points = source;
    bridge.showTerrain = showTerrain;
    bridge.pointSize = size;
    refreshPoints();
  }

  function draw(axes?: number[][]) {
    bridge.axes = axes ?? null;
    bridge.view++;
    bridge.pose = camera.pose;
    const { x, z } = camera.pose;
    if (hybrid) return;
    if (points && Math.hypot(x - pointX, z - pointZ) >= 32) refreshPoints();
    if (Math.hypot(x - lastX, z - lastZ) < 128) return;
    lastX = x;
    lastZ = z;
    const span = terrain.data.cells * terrain.data.step;
    const selected: { id: number; distance: number }[] = [];
    terrain.ranges.forEach((range, id) => {
      const stage = terrain.sceneryStage;
      if (range.layer === "trees" && stage < 2 || range.layer === "houses" && stage < 3 ||
          range.layer === "windows" && stage < 4) return;
      const distance = Math.hypot(range.x - x, range.z - z);
      if (range.count && distance <= VIEW + (range.radius ?? span)) selected.push({ id, distance });
    });
    // Godot consumes the nearest entries first, from the end of the array.
    selected.sort((a, b) => b.distance - a.distance);
    bridge.visible = Uint32Array.from(selected, r => r.id);
    bridge.revision++;
  }

  function setHybrid(mesh?: HybridMesh | HybridMesh[]) {
    if (hybrid === mesh) return;
    hybrid = mesh;
    delete frame.dataset.ready;
    bridge.scene++;
    if (mesh) {
      // Paused cameras keep Godot asleep until the view revision changes.
      bridge.view++;
      bridge.visible = Uint32Array.from({ length: Array.isArray(mesh) ? mesh.length : 1 }, (_, i) => i);
      bridge.revision++;
    } else {
      lastX = lastZ = Infinity;
      draw(bridge.axes ?? undefined);
    }
  }

  function dispose() {
    active = false;
    clearTimeout(timeout);
    frame.remove();
  }
  function setTerrain(next: Terrain) {
    terrain = next;
    bridge.scene++;
    lastX = lastZ = Infinity;
    delete frame.dataset.ready;
    draw();
  }
  return { frame, draw, lens, flightPath, setTerrain, setPoints, setHybrid, dispose };
}

export type PointSource = (x: number, z: number) => { positions: Float32Array<ArrayBuffer>; colors: Float32Array<ArrayBuffer> };
