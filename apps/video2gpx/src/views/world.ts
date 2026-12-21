// SPDX-License-Identifier: AGPL-3.0-or-later
// Stage 5 "3D Welt": the landscape of the route (ADR 0231) in the Godot preview (ADR 0232).
// The reconstructed camera follows its own path over the mapped road (ADR 0233).
import { api, type Api } from "../api";
import { routePath } from "../app/router";
import { getPlayer } from "../videoPanel";
import { S, bus } from "../state";
import { banner, btn, chip, setBtnLabel } from "../ui/components";
import { icon } from "../ui/icons";
import { el } from "../util";
import { Terrain, landscape, type WorldData } from "../world";
import { cameraLabel } from "../worldComparison";
import { fusionSources, hybridManifest, type HybridSource } from "../worldHybrid";
import { worldViewer } from "../worldViewer";

const m = (v: number) => v.toLocaleString("de-DE", { maximumFractionDigits: 1 }) + " m";

function details(terrain: Terrain, firstFive: boolean) {
  const { data, coverage, lidarCoverage } = terrain;
  const pct = Math.floor(coverage * 100);
  const mapped = data.road?.filter(sample => (sample[5] ?? 0) > 0).length ?? 0;
  const share = (mapped / data.route.length).toLocaleString("de-DE", { style: "percent", maximumFractionDigits: 1 });
  const water = data.tiles.some(t => t.wet || t.shore) || data.offshore?.length;
  const waterLabel = data.waterUnavailable ? "Gewässerdaten nicht lesbar" : water ? "Gewässer aus OSM" : "Keine bestätigten Gewässer";
  const lift = data.lift;
  const check = data.video?.frameSummary;
  const percentage = (n: number) => n.toLocaleString("de-DE", { style: "percent", maximumFractionDigits: 1 });
  return el("div", { class: "stack-s" },
    el("div", { class: "row wrap" },
      chip(firstFive ? "Erste 5 Minuten" : "Gesamte Route"), chip(`${data.step} m Geländeraster`),
      chip(mapped ? `Amtliche Breite an ${share} der Routenpunkte` : "Straßenbreite geschätzt"),
      chip(waterLabel, data.waterUnavailable ? "warn" : ""),
      chip(`Gelände an ${pct} % der Routenpunkte`, pct < 100 ? "warn" : "ok"),
      chip(`LiDAR an ${Math.floor(lidarCoverage * 100)} % der Routenpunkte`),
      data.horizon && chip("Horizontgelände berechnet"),
      data.video && chip(cameraLabel(data.video))),
    data.scenery && el("p", { class: "help" },
      `Fernlandschaft · ${data.scenery.summary.buildings} Grundrisse, davon ${data.scenery.summary.heightSource.estimate ?? 0} mit geschätzter Höhe. ` +
      `Aus LiDAR abgeleitet sind ${data.scenery.summary.heightSource.lidar ?? 0} Höhen und ${data.scenery.summary.formSource?.lidar ?? 0} Dachformen. ` +
      `${data.scenery.summary.roofSource.local ?? 0} Dachfarben aus mindestens drei Satellitenpixeln. Fenster und Baumpositionen sind modelliert. ${terrain.skippedHouses.length} Grundrisse ohne sicheren Bodenanschluss ausgeblendet.`),
    check && check.controlPoints > 0 && data.video && el("p", { class: "help" },
      `Bei ${data.video.size.join(" × ")} liegen ${percentage(check.withinPixel / check.controlPoints)} der Kontrollpunkte innerhalb eines Pixels, ` +
      `mit reiner Interpolation ${percentage(check.baselineWithinPixel / check.controlPoints)}. ` +
      `Von ${check.frames.toLocaleString("de-DE")} Bildern sind ${check.interpolated.toLocaleString("de-DE")} interpoliert und ${check.unmatched.toLocaleString("de-DE")} ohne Zuordnung.`),
    el("p", { class: "help" }, "Straße vorläufig: Die Mittellinie (helle Linie) ist kartiert und recht sicher. Die Breite ist geschätzt, die Schraffur markiert das."),
    el("p", { class: "help" }, data.streets?.length
      ? "Weitere OSM-Straßen folgen den LiDAR-Terrassen. Breiten und Anschlüsse sind geschätzt. Brücken, Tunnel und Abschnitte ohne ausreichende Messdaten fehlen."
      : data.streets ? "Keine weiteren Straßen mit passendem LiDAR-Profil gefunden."
      : "Für weitere OSM-Straßen die Landschaft neu aufbauen."),
    data.blend && !!data.blend.cells && el("p", { class: "help" },
      `${data.blend.cells.toLocaleString("de-DE")} Geländezellen ohne LiDAR an das LiDAR angeglichen, im Median um ${m(data.blend.medianM)}.`),
    lift && el("p", { class: "help" },
      `Gelände entlang der Straße an das Höhenprofil angehoben: Abstand im Median ${m(lift.gapMedian)}, von ${m(lift.gapRange[0])} bis ${m(lift.gapRange[1])}. Voll bis ${lift.full} m neben der Route, ausgeblendet bis ${lift.fade} m.`),
    !!data.uncertainLakes && el("p", { class: "help" },
      `Unklarer Wasserstand bei ${data.uncertainLakes === 1 ? "einem Binnengewässer" : data.uncertainLakes + " Binnengewässern"}. Dort bleibt das Gelände erhalten.`),
    el("p", { class: "help wrap-any" }, data.sources.join(" · ")));
}

export function mountWorld(main: HTMLElement, load: Api["worldLandscape"] = (id, firstFive, build) => api.worldLandscape(id, firstFive, build)) {
  const firstFive = el("input", { type: "checkbox", checked: true });
  const message = el("div", { "aria-live": "polite" });
  const start = btn("Landschaft aufbauen", () => void run(true), { kind: "primary", icon: "play", attrs: { "data-primary": "" } });
  const camera = btn("Kamerabahn berechnen", () => void run(false, "camera"));
  const frames = btn("Einzelbilder präzisieren", () => void run(false, "frames"));
  const cancel = btn("Berechnung abbrechen", () => {
    if (S.cur) void api.worldCameraCancel(S.cur.app.id).catch(e => message.replaceChildren(banner("bad", String(e))));
  });
  const output = el("div");
  const info = el("div");
  const root = el("div", { class: "world-view", hidden: true },
    el("section", { class: "panel stack" },
      el("div", { class: "row wrap between" }, el("h2", {}, "3D-Landschaft"),
        el("label", { class: "row" }, firstFive, "Nur die ersten 5 Minuten aufbauen"),
        start),
      el("p", { class: "help" }, "Geländemodelle entlang der Route, an das Höhenprofil der Straße angepasst, mit Fahrbahn und Gewässern."),
      el("div", { class: "row wrap" }, camera, frames, cancel),
      el("p", { class: "help" }, "Die Kamera folgt Bildpunkten im Video. Die Berechnung umfasst alle Einzelbilder. Wo die Bildspuren fehlen, bleibt die Position geschätzt."),
      message),
    el("section", { class: "panel stack" }, el("h2", {}, "Vorschau"), output, info));
  main.append(root);

  let generation = 0, viewer: ReturnType<typeof worldViewer> | undefined;
  let fitting = false;
  let saved: WorldData | undefined, busy = false, opened = false, hadVideo = false;

  function update() {
    firstFive.disabled = start.disabled = busy;
    camera.disabled = busy || !saved;
    frames.hidden = !saved?.video?.poses.length || saved.video.automatic?.method === "flow";
    frames.disabled = busy || !saved?.video?.poses.length;
    cancel.hidden = !fitting;
    setBtnLabel(start, busy && !fitting ? "Läuft" : saved ? "Neu aufbauen" : "Landschaft aufbauen");
  }

  function empty(text: string) {
    output.replaceChildren(el("div", { class: "world-empty" }, icon("mountain"), text));
    info.replaceChildren();
  }

  function reset() {
    generation++;
    viewer?.dispose();
    viewer = saved = undefined;
    fitting = opened = busy = false;
    message.replaceChildren();
    empty("Baue die Landschaft für die Geländeansicht auf.");
    update();
  }

  function fail(e: unknown, token = generation) {
    if (token !== generation) return;
    viewer?.dispose();
    viewer = undefined;
    output.replaceChildren(banner("bad", String(e instanceof Error ? e.message : e)));
    info.replaceChildren();
  }

  function show(data: WorldData, hybrid?: HybridSource) {
    const token = generation;
    try {
      const terrain = new Terrain(landscape(data));
      // Another video clock needs another video pane: build the viewer anew.
      if (viewer && !!data.video !== hadVideo) { viewer.dispose(); viewer = undefined; }
      hadVideo = !!data.video;
      if (viewer) viewer.setTerrain(terrain, data.video ?? undefined);
      else {
        const app = S.cur?.app, path = app?.video;
        const source = data.video && app && path
          ? { track: data.video, url: async (other?: string) => {
            // The analysis preview plays everywhere; the source (4K VP9 in Matroska, say) may not.
            const preview = other ? null : await api.worldVideo(app.id).catch(() => null);
            return api.mediaUrl(preview ?? await api.videoPlayback(app.id, other ?? path, app.probe?.codec ?? ""));
          } } : undefined;
        viewer = worldViewer(terrain, update, e => fail(e, token), undefined, source, hybrid);
        output.replaceChildren(viewer.host);
      }
      info.replaceChildren(details(terrain, firstFive.checked));
    } catch (e) { fail(e, token); }
  }

  async function run(build: boolean, fit?: "camera" | "frames") {
    if (!S.cur || !S.result || busy) return;
    const token = generation, id = S.cur.app.id;
    fitting = !!fit;
    opened = busy = true;
    message.replaceChildren();
    update();
    if (!saved) empty(build ? "Landschaft wird aufgebaut …" : "Gespeicherte Landschaft wird geladen …");
    try {
      if (fit) {
        message.textContent = fit === "frames" ? "Einzelbilder werden vorbereitet …" : "Kamerabahn wird vorbereitet …";
        await api.worldCamera(id, firstFive.checked, fit === "frames", (phase, current, total) => {
          if (token === generation) message.textContent = `${phase} · ${current} von ${total}`;
        });
        if (token !== generation) return;
        message.replaceChildren();
      }
      let data = await load(id, firstFive.checked, build);
      if (token === generation && build && (saved?.video?.frames || saved?.scenery) && data) {
        data = await load(id, firstFive.checked, false);
      }
      if (token !== generation) return;
      if (!data) { empty("Baue die Landschaft für die Geländeansicht auf."); return; }
      let hybrid: HybridSource | undefined;
      if (!viewer || !!data.video !== hadVideo) {
        try {
          const index = await api.worldHybrid(id, null);
          if (index.byteLength) {
            const ride = hybridManifest(JSON.parse(new TextDecoder().decode(index)), id);
            const { error, ...sources } = await fusionSources(ride, (part, key) => api.worldHybrid(id, part, key));
            hybrid = { ride, read: part => api.worldHybrid(id, part), ...sources };
            if (error && token === generation) message.replaceChildren(banner("bad", error));
          }
        } catch (e) {
          if (token === generation) message.replaceChildren(banner("bad", "Variante A konnte nicht geladen werden. " + String(e)));
        }
        if (token !== generation) return;
      }
      saved = data;
      show(data, hybrid);
    } catch (e) {
      if (token !== generation) return;
      message.replaceChildren(banner("bad", String(e instanceof Error ? e.message : e),
        fit ? undefined : el("a", { href: routePath.project(id, "ergebnis", "hoehe") }, "Höhendaten prüfen")));
      if (!saved) empty("Keine Vorschau verfügbar.");
    } finally {
      if (token === generation) { fitting = busy = false; update(); }
    }
  }

  function restore() {
    if (!root.hidden && !opened) void run(false);
  }
  reset();
  firstFive.onchange = () => { reset(); restore(); };
  bus.on("project", reset);
  bus.on("result", () => { reset(); restore(); });
  bus.on("stage", (stage: string | null) => {
    if (stage !== "welt") { viewer?.pause(); viewer?.close(); }
    else getPlayer()?.pause();
    root.hidden = stage !== "welt";
    restore();
  });
}
