// SPDX-License-Identifier: AGPL-3.0-or-later
import { api } from "./api";
import { btn, segmented, setBtnLabel } from "./ui/components";
import { el } from "./util";
import { WorldCamera, Terrain } from "./world";
import { atTime, videoClock, type Comparison, type VideoSource } from "./worldComparison";
import { fusionMeshes, hybridStream, hybridPart, timeAtStation, worldStages, type WorldStage, type FusionKey, type HybridSource } from "./worldHybrid";
import { godotView, type PointSource } from "./godotView";

const km = (s: number) => (s / 1000).toFixed(2).replace(".", ",") + " km";

export function worldViewer(terrain: Terrain, onReady: () => void, onError: (reason: string) => void, stages?: HTMLElement, source?: VideoSource, hybrid?: HybridSource) {
  const camera = new WorldCamera(terrain);
  const loading = el("div", { class: "world-empty", role: "status" }, "Godot lädt die 3D-Welt …");
  const meshNotice = el("div", { class: "world-no-position", hidden: true });
  const renderer = godotView(terrain, camera, () => {
    loading.remove();
    streets.disabled = false;
    if (!pendingMesh) meshNotice.hidden = true;
    expand.hidden = full;
    onReady();
  }, onError);
  const surface = el("div", { class: "world-surface", tabIndex: -1 }, renderer.frame, loading);
  const screens = el("div", { class: "world-screens" }, surface);
  const keys = new Set<string>();
  let free = false, frame = 0, last = 0;
  let nativeWindow: import("@tauri-apps/api/window").Window | undefined;
  // Route, free flight and, with a video clock, the video beside the 3D view: in the preview and in full screen alike.
  type Mode = "route" | "fly" | "video";
  let stage: WorldStage = "lidar", active: WorldStage = "lidar", pendingMesh = false;
  const choices = worldStages(hybrid);
  const fusion: Partial<Record<FusionKey, ReturnType<typeof fusionMeshes>>> = {};
  let selection = 0;
  surface.append(meshNotice);
  // Share one camera across all processing stages, including LiDAR.
  // Keep the full video timeline when it extends beyond the local reconstruction.
  function comparison(next?: Comparison) {
    const ride = hybrid?.ride.track;
    if (!ride || !next) return next ?? ride;
    return next.samples[0][0] < ride.samples[0][0] || next.samples.at(-1)![0] > ride.samples.at(-1)![0] ? next : ride;
  }
  const routeEnd = () => Math.max(terrain.length, hybrid?.ride.track.samples.at(-1)?.[1] ?? 0);
  const outside = el("span", { class: "small", hidden: true }, "Außerhalb der Rekonstruktion · LiDAR mit Straße");
  const meshStatus = el("span", { class: "small", role: "status", hidden: true });
  const stream = hybrid && hybridStream(hybrid.ride, hybrid.read, (mesh, i) => {
    meshStatus.hidden = i === undefined;
    meshStatus.textContent = i === undefined ? "" : (mesh ? "Abschnitt " : "Lade Abschnitt ") + (i + 1) + " / " + hybrid.ride.count;
    pendingMesh = i !== undefined && !mesh;
    meshNotice.hidden = !pendingMesh;
    meshNotice.textContent = meshStatus.textContent;
    if (pendingMesh) return;
    if (mesh && renderer.frame.dataset.ready && !renderer.frame.hasAttribute("data-hybrid")) {
      meshNotice.hidden = false;
      meshNotice.textContent = "Variante A wird dargestellt …";
    }
    renderer.frame.removeAttribute("data-fusion");
    renderer.frame.toggleAttribute("data-hybrid", !!mesh);
    renderer.setHybrid(mesh);
  }, reason => {
    meshNotice.hidden = meshStatus.hidden = false;
    meshNotice.textContent = meshStatus.textContent = reason;
  });
  // Keep the entire joined surface in project coordinates while scrubbing or flying.
  // A slow transfer must never replace a newly selected view.
  function showStage() {
    if (!hybrid) return;
    const available = inRange && hybridPart(hybrid.ride, shown) !== undefined;
    outside.hidden = available || stage === "lidar";
    const next = available ? stage : "lidar";
    if (active !== next) {
      active = next;
      ++selection;
      if (next === "lidar") stream?.clear();
      else if (next !== "hybrid") void selectFusion(next, selection);
    }
    if (active === "hybrid") stream?.show(shown);
  }
  async function selectFusion(key: FusionKey, id: number) {
    const source = hybrid?.[key];
    if (!source) return;
    if (renderer.frame.dataset.fusion === key) {
      // A quick toggle can return to the still-visible mesh during a transfer.
      pendingMesh = false;
      meshNotice.hidden = !!renderer.frame.dataset.ready;
      meshStatus.textContent = key === "fusion" ? "Fusion" : "Fusion 2";
      return;
    }
    // Leave the last revision on screen until the other one is complete. A
    // terrain reload here would flash the baseline between the two views.
    if (!renderer.frame.dataset.fusion) stream?.clear();
    pendingMesh = true;
    meshStatus.hidden = meshNotice.hidden = false;
    const label = key === "fusion" ? "Fusion" : "Fusion 2";
    meshNotice.textContent = label + " wird geladen …";
    meshStatus.textContent = label;
    try {
      fusion[key] ??= fusionMeshes(source.parts, source.read, signal, n => {
        if (selection === id) meshStatus.textContent = label + " · " + n + " / " + source.parts;
      });
      const meshes = await fusion[key];
      if (id !== selection || signal.aborted) return;
      pendingMesh = false;
      meshStatus.textContent = label + " · durchgehende Fahrbahn und Straßenränder";
      meshNotice.textContent = "Godot baut die Landschaft auf …";
      renderer.frame.dataset.fusion = key;
      renderer.setHybrid(meshes);
    } catch (e) {
      delete fusion[key];
      if (id !== selection || signal.aborted) return;
      pendingMesh = false;
      meshStatus.textContent = meshNotice.textContent = label + " konnte nicht geladen werden. " + String(e);
    }
  }
  const modes: [Mode, string][] = [["route", "Route"], ["fly", "Freiflug"]];
  if (source) modes.push(["video", "Mit Video"]);
  const mode = segmented<Mode>("Ansicht", modes, "route", v => {
    stop();
    if (comparing && v !== "video") movie.pause();
    comparing = v === "video";
    free = v === "fly";
    if (comparing && track) {
      shown = Math.max(track.samples[0][0], Math.min(shown, track.samples.at(-1)![0]));
      if (movie.readyState && Math.abs(movie.currentTime - shown) > .005) seekTime(shown);
    }
    if (v === "route") seekRoute(camera.distance);
    surface.focus();
    update();
  });
  const processing = segmented<WorldStage>("Bearbeitungsstand", choices, stage, v => {
    stage = v;
    update();
    if (!comparing) surface.focus();
  });
  const selectors = el("div", { class: "world-selectors" },
    el("div", { class: "world-choice" }, el("span", { class: "small" }, "Ansicht"), mode.el));
  if (hybrid) selectors.append(el("div", { class: "world-choice" },
    el("span", { class: "small" }, "Bearbeitungsstand"), processing.el));
  const readout = el("span", { class: "world-position tnum" });
  const slider = el("input", { type: "range", min: 0, max: routeEnd(), step: "any", "aria-label": "Position auf der Route",
    oninput: () => { seekRoute(slider.valueAsNumber); update(); } });
  const back = btn("−10 m", () => jump(-10), { size: "sm", title: "10 Meter zurück" });
  const next = btn("+10 m", () => jump(10), { size: "sm", title: "10 Meter vor" });
  const scrub = el("div", { class: "row world-scrub" }, back, slider, next);
  const hint = el("p", { class: "small" });
  const gap = el("span", { class: "chip warn" });
  const showPath = el("input", { type: "checkbox", checked: true, onchange: () => update() });
  const streets = el("input", { type: "checkbox", checked: terrain.showStreets, onchange: () => {
    // Re-cutting a long corridor can take several seconds. Keep the camera
    // still and let the webview paint the status before starting the mesh.
    stop();
    streets.disabled = true;
    const current = terrain;
    loading.textContent = "Straßen und Gelände werden neu aufgebaut …";
    surface.append(loading);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (signal.aborted || current !== terrain) return;
      try {
        const next = new Terrain(current.data, streets.checked);
        next.sceneryStage = current.sceneryStage;
        setTerrain(next);
        surface.focus();
      } catch (error) {
        onError(String(error));
      }
    }));
  } });
  const layers = el("select", { "aria-label": "Fernlandschaft", onchange: () => {
    terrain.sceneryStage = Number(layers.value);
    renderer.setTerrain(terrain);
    surface.focus();
  } }, ...["Aus", "Boden", "+ Bewuchs", "+ Gebäude", "+ Fenster"].map((name, i) => el("option", { value: String(i) }, name)));
  const layerLabel = el("label", { class: "row" }, "Fernlandschaft", layers);
  const streetLabel = el("label", { class: "row" }, streets, "Weitere OSM-Straßen");
  const pathLabel = el("label", { class: "row" }, showPath, "Fahrlinie aus Video");
  const pathKey = el("span", { class: "world-path-key small" },
    el("span", {}, "Aus Bildspuren"), el("span", {}, "Übergang oder Schätzung"));
  const routeControls = el("div", { class: "stack-s" }, el("div", { class: "row wrap between" }, readout, streetLabel, layerLabel, pathLabel, gap), pathKey, scrub, hint);
  const controls = el("div", { class: "world-controls stack-s" }, selectors, routeControls);
  const expand = btn("Vollbild", () => void open(), { icon: "expand", size: "sm" });
  expand.hidden = true;
  const bar = el("div", { class: "world-bar row between", hidden: true },
    stages ?? "", btn("Vollbild beenden", close, { icon: "cross" }));
  let track = comparison(source?.track);
  let comparing = false;
  const movie = el("video", { muted: true, playsInline: true, preload: "metadata", "aria-label": "Originalvideo" });
  const imageStatus = el("span", { class: "world-image-status", role: "status" }, "Video wird geladen …");
  const moviePane = el("div", { class: "world-movie" }, movie, imageStatus);
  const missing = el("div", { class: "world-no-position", hidden: true }, "Keine Streckenzuordnung");
  surface.append(missing);
  const play = btn("Abspielen", togglePlayback, { size: "sm" });
  const time = el("input", { type: "range", step: "any", "aria-label": "Videozeit",
    oninput: () => seekTime(time.valueAsNumber) });
  const timeline = el("div", { class: "world-scrub row" }, play,
    btn("−1 s", () => seekTime(movie.currentTime - 1), { size: "sm" }), time,
    btn("+1 s", () => seekTime(movie.currentTime + 1), { size: "sm" }));
  const timeLabel = el("span", { class: "world-clock tnum" });
  const compareControls = el("div", { class: "stack-s" }, timeLabel, timeline);
  if (hybrid) controls.append(meshStatus, outside);
  if (source) {
    screens.prepend(moviePane);
    selectors.after(compareControls);
  }
  // Moving an iframe to another parent would reload Godot. Promote its existing
  // non-modal dialog to the top layer and only move the controls.
  const dialog = el("dialog", { class: "world-preview", open: true, "aria-label": "3D Welt" }, screens, expand, bar);
  const host = el("div", { class: "stack" }, dialog, controls);
  let full = false;
  const listeners = new AbortController();
  const { signal } = listeners;
  let shown = track?.samples[0][0] ?? 0, inRange = true;
  let animation = 0;
  let original: string | undefined;
  let usingOriginal = false;
  let loadingId = 0;
  let frameCallback = 0;
  const sourceLabel = el("span", { class: "world-source" });
  moviePane.append(sourceLabel);

  function sync(t: number) {
    if (!track || !comparing) return;
    const end = track.samples.at(-1)![0];
    if (t >= end && !movie.paused) { movie.pause(); movie.currentTime = end; }
    shown = Math.max(track.samples[0][0], Math.min(end, t));
    inRange = true;
    showStage();
    const sample = atTime(track, shown);
    missing.hidden = !!sample;
    const label = !sample ? "Keine Position" : sample.kind === "measured" ? "Messkamera"
      : sample.kind === "local" ? "Einzelbild nur lokal nachgeführt"
      : sample.kind === "tracked" ? "Einzelbild nachgeführt"
      : sample.kind === "visual" ? "Aus Bildspuren geschätzt" : sample.kind === "blend" ? "Kameraübergang"
      : "Perspektive aus Route geschätzt";
    time.value = String(shown);
    time.setAttribute("aria-valuetext", videoClock(shown));
    timeLabel.textContent = videoClock(shown) + " / " + videoClock(end) + " · " + label +
      (sample ? " · " + km(sample.distance) : "");
    if (!sample) return;
    camera.distance = sample.distance;
    if (sample.C) {
      const [x, y, z] = sample.C;
      const forward = sample.R?.[2];
      camera.pose = { x, y, z, yaw: forward ? Math.atan2(forward[0], -forward[2]) : 0,
        pitch: forward ? Math.atan2(forward[1], Math.hypot(forward[0], forward[2])) : 0 };
    } else {
      const here = terrain.point(sample.distance);
      const a = terrain.point(Math.max(0, sample.distance - 2));
      const b = terrain.point(Math.min(terrain.length, sample.distance + 4));
      camera.pose = { ...here, y: (sample.height ?? here.y) + track.height, yaw: Math.atan2(b.x - a.x, a.z - b.z),
        pitch: sample.pitch ?? Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z)) };
    }
    renderer.draw(sample.R);
  }

  function seekTime(t: number) {
    if (!track) return;
    movie.currentTime = Math.max(track.samples[0][0], Math.min(track.samples.at(-1)![0], t));
  }

  function togglePlayback() {
    if (!movie.paused) { movie.pause(); return; }
    if (track && movie.currentTime >= track.samples.at(-1)![0]) seekTime(track.samples[0][0]);
    void movie.play().catch(() => { imageStatus.textContent = "Wiedergabe fehlgeschlagen"; imageStatus.hidden = false; });
  }

  async function loadMovie(resolve?: () => Promise<string>) {
    const id = ++loadingId;
    sourceLabel.textContent = usingOriginal ? "Originalvideo" : original ? "Projektvideo · Ersatzquelle" : "Projektvideo";
    if (signal.aborted) return;
    if (!resolve) {
      imageStatus.hidden = false;
      imageStatus.textContent = "Video nicht abspielbar";
      play.disabled = true;
      return;
    }
    imageStatus.textContent = "Video wird geladen …";
    imageStatus.hidden = false;
    play.disabled = false;
    try {
      const url = await resolve();
      if (!signal.aborted && id === loadingId) {
        movie.src = url;
        // A source the webview cannot decode may never report an error: give up after 20 s.
        setTimeout(() => {
          if (id !== loadingId || movie.readyState > 0) return;
          movie.removeAttribute("src"); movie.load();
          imageStatus.textContent = "Video nicht abspielbar";
          imageStatus.hidden = false;
          play.disabled = true;
        }, 20000);
      }
    } catch { if (id === loadingId) retrySource(); }
  }

  function retrySource() {
    const retry = usingOriginal;
    usingOriginal = false;
    void loadMovie(retry ? source?.url : undefined);
  }

  function loadSource(path?: string) {
    original = path;
    usingOriginal = !!path;
    void loadMovie(source ? () => source.url(path) : undefined);
  }
  if (source) {
    movie.addEventListener("error", retrySource, { signal });
    movie.addEventListener("loadedmetadata", () => seekTime(shown), { signal });
    movie.addEventListener("seeked", () => { imageStatus.hidden = true; sync(movie.currentTime); }, { signal });
    movie.addEventListener("click", togglePlayback, { signal });
    movie.addEventListener("play", () => {
      setBtnLabel(play, "Pause");
      if (typeof movie.requestVideoFrameCallback === "function") {
        const onFrame: VideoFrameRequestCallback = (_, meta) => {
          if (movie.paused || signal.aborted) return;
          if (!movie.seeking) sync(meta.mediaTime);
          frameCallback = movie.requestVideoFrameCallback(onFrame);
        };
        frameCallback = movie.requestVideoFrameCallback(onFrame);
        return;
      }
      const tick = () => {
        if (movie.paused || signal.aborted) return;
        if (!movie.seeking) sync(movie.currentTime);
        animation = requestAnimationFrame(tick);
      };
      tick();
    }, { signal });
    movie.addEventListener("pause", () => {
      cancelAnimationFrame(animation);
      if (frameCallback) movie.cancelVideoFrameCallback(frameCallback);
      setBtnLabel(play, "Abspielen");
      if (!movie.seeking) sync(movie.currentTime);
    }, { signal });
    loadSource(source.track.original);
  }

  function update() {
    dialog.classList.toggle("world-compare", comparing);
    routeControls.hidden = comparing;
    if (!comparing) showStage();
    dialog.classList.toggle("world-fly", free);
    moviePane.hidden = compareControls.hidden = !comparing;
    missing.hidden = true;
    const hasPath = renderer.flightPath(track, free && showPath.checked);
    layerLabel.hidden = !terrain.data.scenery || stage !== "lidar";
    layers.value = String(terrain.sceneryStage);
    streetLabel.hidden = !terrain.data.streets?.length || stage !== "lidar";
    pathLabel.hidden = !free || !hasPath;
    pathKey.hidden = pathLabel.hidden || !showPath.checked;
    renderer.lens(comparing ? track : undefined);
    if (source && track?.original !== original) loadSource(track?.original);
    if (comparing && track) {
      const aspect = track.size[0] / track.size[1];
      dialog.style.setProperty("--movie-aspect", String(aspect));
      time.min = String(track.samples[0][0]);
      time.max = String(track.samples.at(-1)![0]);
      sync(shown);
      return;
    }
    const { x, y, z } = camera.pose;
    gap.hidden = terrain.lidar(x, z) !== null;
    if (!gap.hidden) gap.textContent = terrain.ground(x, z) === null ? "Keine Geländedaten" : "Ergänztes Höhenmodell";
    scrub.hidden = free;
    readout.textContent = free ? `Freiflug · ${Math.round(y)} m Höhe` : km(camera.distance) + " / " + km(routeEnd());
    slider.value = String(camera.distance);
    slider.setAttribute("aria-valuetext", km(camera.distance));
    back.disabled = camera.distance <= 0;
    next.disabled = camera.distance >= routeEnd();
    hint.textContent = free ? "WASD bewegen · Maus ziehen zum Umsehen · E/Q steigen und sinken · Umschalt schneller"
      : "Ins Bild klicken, dann ↑/↓ oder W/S vor und zurück · Umschalt schneller";
    renderer.draw();
  }

  function seekRoute(distance: number) {
    const d = Math.max(0, Math.min(distance, routeEnd()));
    const t = hybrid && timeAtStation(hybrid.ride.track, d);
    if (hybrid && t !== undefined && d > terrain.length) {
      // The last seconds of the reconstruction extend past the saved road.
      const sample = atTime(hybrid.ride.track, t);
      if (sample?.C && sample.R) {
        const [x, y, z] = sample.C;
        const forward = sample.R[2];
        camera.distance = d;
        camera.pose = { x, y: y + 14 - hybrid.ride.track.height, z,
          yaw: Math.atan2(forward[0], -forward[2]), pitch: -.36 };
      }
    } else camera.seek(d);
    if (hybrid) {
      inRange = t !== undefined;
      if (t !== undefined) shown = t;
      else if (track) shown = timeAtStation(track, d) ?? shown;
    }
  }

  function jump(metres: number) {
    seekRoute(camera.distance + metres);
    update();
  }

  function stop() {
    keys.clear();
    cancelAnimationFrame(frame);
    frame = 0;
  }

  const held = (...codes: string[]) => Number(codes.some(c => keys.has(c)));
  function move(now: number) {
    const d = Math.min(0.1, (now - last) / 1000) * (held("ShiftLeft", "ShiftRight") ? 100 : 18);
    last = now;
    const forward = held("KeyW", "ArrowUp") - held("KeyS", "ArrowDown");
    if (free) {
      camera.fly(forward * d, (held("KeyD", "ArrowRight") - held("KeyA", "ArrowLeft")) * d, (held("KeyE") - held("KeyQ")) * d);
    } else seekRoute(camera.distance + forward * d);
    update();
    frame = requestAnimationFrame(move);
  }
  dialog.addEventListener("keydown", e => {
    if (e.key === "Escape") { e.preventDefault(); close(); return; }
    if (comparing) {
      if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) &&
          ["ArrowLeft", "ArrowRight"].includes(e.code)) {
        e.preventDefault();
        seekTime(movie.currentTime + (e.code === "ArrowLeft" ? -.25 : .25));
      }
      return;
    }
    if (e.target instanceof HTMLSelectElement || e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof HTMLInputElement && e.code.startsWith("Arrow"))) return;
    if (!["KeyW", "KeyS", "ArrowUp", "ArrowDown", "ShiftLeft", "ShiftRight"].includes(e.code)
      && !(free && ["KeyA", "KeyD", "KeyQ", "KeyE", "ArrowLeft", "ArrowRight"].includes(e.code))) return;
    if (!e.code.startsWith("Shift")) e.preventDefault();
    keys.add(e.code);
    if (!frame && !e.code.startsWith("Shift")) {
      last = performance.now() - 16;
      move(performance.now());
    }
  });
  dialog.addEventListener("keyup", e => {
    keys.delete(e.code);
    if (keys.size === held("ShiftLeft") + held("ShiftRight")) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
  });
  window.addEventListener("blur", stop, { signal });
  let px = 0, py = 0;
  surface.addEventListener("pointerdown", e => {
    if (!free) return;
    surface.setPointerCapture(e.pointerId);
    px = e.clientX; py = e.clientY;
  });
  surface.addEventListener("pointermove", e => {
    if (!free || !surface.hasPointerCapture(e.pointerId)) return;
    camera.pose.yaw += (e.clientX - px) * 0.005;
    camera.pose.pitch = Math.max(-1.5, Math.min(1.5, camera.pose.pitch - (e.clientY - py) * 0.005));
    px = e.clientX; py = e.clientY;
    renderer.draw();
  });

  async function open() {
    if (full) return;
    dialog.close();
    full = true;
    dialog.className = "world-full";
    bar.hidden = false;
    expand.hidden = true;
    dialog.append(controls);
    dialog.showModal();
    surface.focus();
    update();
    // The modal also fills the app window when system fullscreen isn't available.
    try {
      if (api.mock) await document.documentElement.requestFullscreen();
      else {
        const win = (await import("@tauri-apps/api/window")).getCurrentWindow();
        if (!await win.isFullscreen() && full) {
          nativeWindow = win;
          await win.setFullscreen(true);
        }
      }
    } catch { /* window-sized fallback */ }
  }

  function close() {
    if (!full) return;
    full = false;
    stop();
    dialog.close();
    if (nativeWindow) void nativeWindow.setFullscreen(false).catch(() => {});
    nativeWindow = undefined;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    dialog.className = "world-preview";
    bar.hidden = true;
    expand.hidden = false;
    dialog.show();
    host.append(controls);
    update();
  }
  dialog.addEventListener("close", () => { if (!dialog.open) close(); });
  dialog.addEventListener("cancel", e => { e.preventDefault(); close(); });
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement) close(); }, { signal });
  if (hybrid) seekRoute(camera.distance);
  update();
  function setTrack(next?: Comparison) {
    if (!next || next === track) return;
    track = comparison(next);
    update();
  }
  function setTerrain(next: Terrain, nextTrack?: Comparison) {
    if (nextTrack) track = comparison(nextTrack);
    terrain = next;
    streets.checked = next.showStreets;
    camera.setTerrain(next);
    // A rebuilt landscape can have another length: the slider follows it, the camera stays on the route.
    slider.max = String(routeEnd());
    if (!free && !comparing) seekRoute(camera.distance);
    renderer.setTerrain(next);
    update();
  }
  // Only the MapAnything points, or the landscape alone when `source` is undefined.
  function setPoints(source: PointSource | undefined, showTerrain = true, size?: number) {
    renderer.setPoints(source, showTerrain, size);
  }
  return { host, close, setTerrain, setTrack, setPoints, camera, pause: () => movie.pause(), isFull: () => full, dispose() {
    close();
    listeners.abort();
    delete fusion.fusion;
    delete fusion["fusion-2"];
    stream?.clear();
    cancelAnimationFrame(animation);
    if (frameCallback) movie.cancelVideoFrameCallback(frameCallback);
    if (source) { movie.pause(); movie.removeAttribute("src"); movie.load(); }
    renderer.dispose();
    host.remove();
  } };
}
