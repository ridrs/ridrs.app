// SPDX-License-Identifier: AGPL-3.0-or-later
import { Terrain, WorldCamera } from "../src/world";
import { godotView } from "../src/godotView";

async function start() {
  const terrain = new Terrain(await (await fetch("/data")).json());
  const camera = new WorldCamera(terrain);
  const view = godotView(terrain, camera, () => {}, console.error);
  Object.assign(window, {
    showPose(pose: WorldCamera["pose"]) {
      Object.assign(camera.pose, pose);
      // Request a scene revision so data-ready waits for the last tile
      // and the rendered frame even after a jump across the whole route.
      view.setTerrain(terrain);
    },
  });
  document.body.append(view.frame);
}
void start();
