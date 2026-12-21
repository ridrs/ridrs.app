// SPDX-License-Identifier: AGPL-3.0-or-later
// Pair two sets of world-check renders with the same poses. All media stays local.
import assert from "node:assert/strict";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [beforeShort, afterShort, beforeFull, afterFull, destination] = process.argv.slice(2);
if (!destination) throw new Error("Usage: node scripts/coast-check.mjs <before-2m> <after-2m> <before-8m> <after-8m> <folder>");
const titles = {
  close: "Felsbuchten", cove: "Bucht", beach: "Kiesstrand", vietri: "Vietri",
  rocks: "Klippen", cliff: "Steilküste", needle: "Felssporn", cape: "Kap", amalfi: "Hafen",
};

// Metres from the Amalfi driving line origin, as in world_landscape.build.
// Earth looks at the shore from further out so nearby cliffs stay in frame.
function earthLink({x, z, yaw, pitch, y}, name) {
  const rad = Math.PI / 180, lat = 40.6728726060357, lon = 14.72867028644781;
  const reach = { close: 190, beach: 120, vietri: z - 610, needle: 255, cape: 320, cliff: 310 }[name] ?? y / Math.tan(-pitch);
  const targetLat = lat - (z - reach * Math.cos(yaw)) / 111195;
  const targetLon = lon + (x + reach * Math.sin(yaw)) / (111195 * Math.cos(lat * rad));
  const heading = Math.round((yaw / rad + 360) % 360);
  const tilt = Math.min(65, Math.round(90 + pitch / rad));
  const distance = Math.round(1.65 * Math.hypot(reach, y));
  return `https://earth.google.com/web/@${targetLat.toFixed(6)},${targetLon.toFixed(6)},0a,${distance}d,35y,${heading}h,${tilt}t,0r`;
}

function pairs(area, before, after, step) {
  const cameras = JSON.parse(readFileSync(new URL(`./coast-${area}.json`, import.meta.url)));
  const poses = dir => JSON.parse(readFileSync(join(dir, "cameras.json")));
  const first = poses(before), second = poses(after);
  return Object.entries(cameras).map(([name, camera]) => {
    assert.deepEqual(first[name], camera, "Different baseline camera " + name);
    assert.deepEqual(second[name], camera, "Different comparison camera " + name);
    const image = dir => "data:image/jpeg;base64," + readFileSync(join(dir, name + ".jpg")).toString("base64");
    return { title: titles[name], step, camera, before: image(before), after: image(after), earth: earthLink(camera, name) };
  });
}
const views = [...pairs("vietri", beforeShort, afterShort, 2), ...pairs("amalfi", beforeFull, afterFull, 8)];
mkdirSync(destination, {recursive: true});
writeFileSync(join(destination, "index.html"), `<!doctype html>
<html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Amalfiküste · Video2GPX</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;width:min(96vw,1040px);background:#10232b;color:#f4f3ea;font:15px system-ui}
header,footer,nav{display:flex;align-items:center;gap:12px;flex-wrap:wrap}header{margin:18px 0 12px}
h1{font-size:22px;margin:0 auto 0 0}a,button,select{font:inherit;padding:7px 12px;color:inherit;border:1px solid #45626b;border-radius:8px;background:#1a353f;cursor:pointer;text-decoration:none}
a{background:#98e6d3;color:#0f3236;font-weight:600}button:hover,select:hover{background:#244a55}
main{width:min(100%,calc((100vh - 170px)*1.6));margin:auto;min-width:min(100%,440px)}
figure{position:relative;margin:0;aspect-ratio:8/5;overflow:hidden;border-radius:10px;background:#152f39}
img{width:100%;height:100%;object-fit:contain;display:block;position:absolute}
#old{clip-path:inset(0 calc(100% - var(--split)) 0 0)}
i{position:absolute;height:100%;left:var(--split);width:2px;background:#faf9ef;box-shadow:0 0 3px #0006}
input{width:100%;accent-color:#98e6d3;cursor:ew-resize;margin:10px 0}footer{justify-content:space-between}small{color:#acc6cc}
@media(max-width:720px){small{order:3;flex:1 0 100%}header{margin-top:8px}h1{width:100%}}
</style>
<header><h1>Amalfiküste</h1><nav><button id="prev" aria-label="Vorige Ansicht">←</button><select aria-label="Ansicht"></select><button id="next" aria-label="Nächste Ansicht">→</button></nav>
<a id="earth" target="_blank" rel="noopener noreferrer">Google Earth ↗</a></header>
<main><figure><img id="new" alt="Neue Küste"><img id="old" alt="Bisherige Küste"><i></i></figure>
<input type="range" min="0" max="100" value="50" aria-label="Anteil vorher">
<footer><button id="before">Vorher</button><small></small><button id="after">Nachher</button></footer></main>
<script>
const views = ${JSON.stringify(views)};
const get = id => document.getElementById(id);
const select = document.querySelector("select"), slider = document.querySelector("input");
views.forEach((v,i) => select.add(new Option(v.step + " m · " + v.title, i)));
function show(index) {
  select.selectedIndex = (index + views.length) % views.length;
  const view = views[select.selectedIndex];
  get("old").src=view.before; get("new").src=view.after; get("earth").href=view.earth;
  document.querySelector("small").textContent = "Kamera " + (select.selectedIndex+1) + " / " + views.length + "   ·   " + view.camera.y + " m über dem Meer   ·   OSM © OpenStreetMap-Mitwirkende";
}
function split(value) {
  slider.value = value;
  document.querySelector("figure").style.setProperty("--split", slider.value+"%");
}
slider.oninput = () => split(slider.value);
get("before").onclick = () => split(100);
get("after").onclick = () => split(0);
select.onchange = () => show(select.selectedIndex);
get("prev").onclick = () => show(select.selectedIndex-1);
get("next").onclick = () => show(select.selectedIndex+1);
show(0); split(50);
</script></html>`);
