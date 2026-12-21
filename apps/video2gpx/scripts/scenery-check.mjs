// SPDX-License-Identifier: AGPL-3.0-or-later
// Write a local, offline comparison of the five layers rendered by world-check.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const folder = process.argv[2];
const read = file => JSON.parse(readFileSync(join(folder,file), "utf8"));
const { scenery: scene, route } = read("scenery-first-five.json");
const { checks, profiles } = read("evidence.json");
const metrics = read("review/streets.json");
assert.deepEqual(metrics.scenery, scene.summary);
const poses = read("review/cameras.json");
assert.deepEqual(poses, JSON.parse(readFileSync(new URL("./distance-vietri.json",import.meta.url))));
for (const name in poses) for (let i=0; i<=4; i++) assert.ok(existsSync(join(folder, "review", String(i), name+".jpg")));
const { cover, houses, summary, credits } = scene;
const validation = existsSync(join(folder,"validation.json")) ? read("validation.json") : null;
if (validation) assert.equal(validation.sceneSHA256, createHash("sha256").update(readFileSync(join(folder,"scenery-first-five.json"))).digest("hex"));
if (profiles) {
  assert.equal(profiles.length, houses.length);
  profiles.forEach((rows,i) => {
    const m = houses[i].survey;
    if (m.eaves) {
      assert.equal(rows.length, m.train+m.test);
      assert.equal(rows.filter(row => row[4]).length, m.test);
    }
  });
}
const comparison = validation?.external ? read("comparison.json") : {};
const differences = validation?.diagnostics ? read("differences.json") : [];
const previous = process.argv[3];
if (previous) {
  const input = existsSync(join(previous,"4/cameras.json")) ? join(previous,"4") : previous;
  assert.deepEqual(poses, JSON.parse(readFileSync(join(input,"cameras.json"))));
  mkdirSync(join(folder,"review/previous"), {recursive:true});
  for (const name in poses) copyFileSync(join(previous,"4",name+".jpg"), join(folder,"review/previous",name+".jpg"));
}
const payload = JSON.stringify({ validation, comparison, differences, profiles, previous:!!previous, cover, houses, route, summary, checks, skipped: metrics.skippedHouses, credits }).replaceAll("<","\\u003c");
const template = readFileSync(new URL("./scenery-check.html",import.meta.url), "utf8");
writeFileSync(join(folder, "review/index.html"), template.replace("/*DATA*/", () => payload));
