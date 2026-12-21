// SPDX-License-Identifier: AGPL-3.0-or-later
// Render several named free-flight views against one immutable landscape.
// node scripts/world-check.mjs <landscape.json> <output folder> <views.json> [--without-streets|--scenery]
import { chromium } from "playwright-core";
import { build } from "vite";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const [file, dest, cameras, option] = process.argv.slice(2);
if (!file || !dest || !cameras || (option && !["--without-streets", "--scenery"].includes(option)))
  throw new Error("Usage: node scripts/world-check.mjs <landscape.json> <output folder> <views.json> [--without-streets|--scenery]");
const root = fileURLToPath(new URL("../", import.meta.url));
const views = JSON.parse(readFileSync(cameras, "utf8"));
if (!Object.keys(views).length) throw new Error("No cameras supplied");
for (const [name, camera] of Object.entries(views)) {
  if (!/^[a-z0-9-]+$/.test(name) || !["x", "y", "z", "yaw", "pitch"].every(k => Number.isFinite(camera[k])))
    throw new Error("Invalid camera " + name);
}
const width = 960, height = 600;
mkdirSync(dest, { recursive: true });

// Serve only the test bundle and the local Godot export, without a network server.
const bundle = await build({ root, configFile: false, publicDir: false, logLevel: "error", build: {
  write: false, lib: { entry: join(root, "scripts/world-check.ts"), formats: ["iife"], name: "check" },
} });
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on("pageerror", e => console.error(e));
  page.on("console", m => { if (m.type() === "error") console.error(m.text()); });
  await page.route("**/*", route => {
    const { origin, pathname: path } = new URL(route.request().url());
    if (origin !== "http://127.0.0.1") return route.abort();
    if (path === "/") return route.fulfill({ contentType: "text/html", body:
      '<!doctype html><style>body{margin:0;overflow:hidden}iframe{position:absolute;width:100%;height:100%;border:0}</style><body><script src="/check.js"></script></body>' });
    if (path === "/check.js") return route.fulfill({ contentType: "text/javascript", body: bundle[0].output[0].code });
    if (path === "/data") return route.fulfill({ path: resolve(file) });
    if (/^\/godot\/(runtime\/)?[a-z.]+$/.test(path)) return route.fulfill({ path: join(root, "public", path) });
    return route.abort();
  });
  await page.goto(option === "--without-streets" ? "http://127.0.0.1/?hide" : "http://127.0.0.1/", { waitUntil: "commit" });
  await page.waitForFunction(() => !!window.showPose, undefined, { timeout: 60000 });
  const metrics = await page.evaluate(() => window.metrics);
  writeFileSync(join(dest, "streets.json"), JSON.stringify(metrics, null, 2));
  console.log(metrics);
  if (metrics.missingPavement || metrics.folded) process.exitCode = 1;
  if (option === "--scenery" && !metrics.scenery) throw new Error("Missing scenery");
  for (const stage of option === "--scenery" ? [0,1,2,3,4] : [4]) {
    const folder = option === "--scenery" ? join(dest, String(stage)) : dest;
    mkdirSync(folder, { recursive: true });
    for (const [name, camera] of Object.entries(views)) {
      await page.evaluate(([pose, layer]) => window.showPose(pose, layer), [camera, stage]);
      await page.waitForSelector("iframe[data-ready]", { timeout: 60000 });
      await page.screenshot({ path: join(folder, name + ".jpg"), quality: 95 });
      console.log("Rendered", stage, name);
    }
  }
  writeFileSync(join(dest, "cameras.json"), JSON.stringify(views, null, 2));
} finally {
  await browser.close();
}
