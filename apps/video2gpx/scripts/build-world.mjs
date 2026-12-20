// SPDX-License-Identifier: AGPL-3.0-or-later
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = fileURLToPath(new URL("../", import.meta.url));
const mac = "tools/godot/Godot.app/Contents/MacOS/Godot";
const godot = process.env.RIDRS_GODOT || ["../../../", "../../../../"]
  .map(dir => join(root, dir, mac)).find(p => existsSync(p)) || "godot";
// Export a clean copy. Running the editor must not change the source tree or trigger Vite reloads.
const build = join(root, "build");
mkdirSync(build, { recursive: true });
const temp = mkdtempSync(join(build, "world-"));
const out = join(root, "public/godot/runtime");
try {
  const project = join(temp, "project");
  cpSync(join(root, "godot"), project, { recursive: true, filter: path => !path.endsWith("/.godot") });
  function run(...args) {
    const result = spawnSync(godot, ["--headless", "--path", project, ...args], { encoding: "utf8" });
    if (result.status !== 0 || /ERROR:/.test(result.stderr ?? "")) {
      throw new Error([result.error, result.stdout, result.stderr,
        "Install Godot 4.7 with matching Web export templates and set RIDRS_GODOT to the executable."].join("\n"));
    }
  }
  run("--export-release", "Web", join(temp, "world.html"));
  run("--script", join(root, "scripts/world-notices.gd"), "--", join(temp, "world.txt"));
  mkdirSync(out, { recursive: true });
  for (const ext of ["js", "wasm", "pck", "txt"]) copyFileSync(join(temp, "world." + ext), join(out, "world." + ext));
} finally {
  rmSync(temp, { recursive: true, force: true });
}
