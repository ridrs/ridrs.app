// SPDX-License-Identifier: AGPL-3.0-or-later
import { api } from "./api";
import { btn, segmented, setBtnLabel } from "./ui/components";
import { el } from "./util";
import { WorldCamera, Terrain } from "./world";
import { atTime, videoClock, type Comparison, type VideoSource } from "./worldComparison";
import { godotView } from "./godotView";

const km = (s: number) => (s / 1000).toFixed(2).replace(".", ",") + " km";

export function worldViewer(terrain: Terrain, onReady: () => void, onError: (reason: string) => void, source?: VideoSource) {
  const camera = new WorldCamera(terrain);
  const loading = el("div", { class: "world-empty", role: "status" }, "Godot lädt die 3D-Welt …");
  const renderer = godotView(terrain, camera, () => {
    loading.remove();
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
  const selectors = el("div", { class: "world-selectors" },
    el("div", { class: "world-choice" }, el("span", { class: "small" }, "Ansicht"), mode.el));
  const readout = el("span", { class: "world-position tnum" });
  const slider = el("input", { type: "range", min: 0, max: terrain.length, step: "any", "aria-label": "Position auf der Route",
    oninput: () => { seekRoute(slider.valueAsNumber); update(); } });
  const back = btn("−10 m", () => jump(-10), { size: "sm", title: "10 Meter zurück" });
  const next = btn("+10 m", () => jump(10), { size: "sm", title: "10 Meter vor" });
  const scrub = el("div", { class: "row world-scrub" }, back, slider, next);
  const hint = el("p", { class: "small" });
  const gap = el("span", { class: "chip warn" });
  const showPath = el("input", { type: "checkbox", checked: true, onchange: () => update() });
  const layers = el("select", { "aria-label": "Fernlandschaft", onchange: () => {
    terrain.sceneryStage = Number(layers.value);
    renderer.setTerrain(terrain);
    surface.focus();
  } }, ...["Aus", "Boden", "+ Bewuchs", "+ Gebäude", "+ Fenster"].map((name, i) => el("option", { value: String(i) }, name)));
  const layerLabel = el("label", { class: "row" }, "Fernlandschaft", layers);
  const pathLabel = el("label", { class: "row" }, showPath, "Fahrlinie aus Video");
  const pathKey = el("span", { class: "world-path-key small" },
    el("span", {}, "Aus Bildspuren"), el("span", {}, "Übergang oder Schätzung"));
  const routeControls = el("div", { class: "stack-s" }, el("div", { class: "row wrap between" }, readout, layerLabel, pathLabel, gap), pathKey, scrub, hint);
  const controls = el("div", { class: "world-controls stack-s" }, selectors, routeControls);
  const expand = btn("Vollbild", () => void open(), { icon: "expand", size: "sm" });
  expand.hidden = true;
  const bar = el("div", { class: "world-bar row between", hidden: true },
    btn("Vollbild beenden", close, { icon: "cross" }));
  let track = source?.track;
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
  let shown = track?.samples[0][0] ?? 0;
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
    dialog.classList.toggle("world-fly", free);
    moviePane.hidden = compareControls.hidden = !comparing;
    missing.hidden = true;
    const hasPath = renderer.flightPath(track, free && showPath.checked);
    layerLabel.hidden = !terrain.data.scenery;
    layers.value = String(terrain.sceneryStage);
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
    readout.textContent = free ? `Freiflug · ${Math.round(y)} m Höhe` : km(camera.distance) + " / " + km(terrain.length);
    slider.value = String(camera.distance);
    slider.setAttribute("aria-valuetext", km(camera.distance));
    back.disabled = camera.distance <= 0;
    next.disabled = camera.distance >= terrain.length;
    hint.textContent = free ? "WASD bewegen · Maus ziehen zum Umsehen · E/Q steigen und sinken · Umschalt schneller"
      : "Ins Bild klicken, dann ↑/↓ oder W/S vor und zurück · Umschalt schneller";
    renderer.draw();
  }

  function seekRoute(distance: number) {
    camera.seek(Math.max(0, Math.min(distance, terrain.length)));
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
  update();
  function setTerrain(next: Terrain, nextTrack?: Comparison) {
    if (nextTrack) track = nextTrack;
    terrain = next;
    camera.setTerrain(next);
    // A rebuilt landscape can have another length: the slider follows it, the camera stays on the route.
    slider.max = String(terrain.length);
    if (!free && !comparing) seekRoute(camera.distance);
    renderer.setTerrain(next);
    update();
  }
  return { host, close, setTerrain, camera, pause: () => movie.pause(), isFull: () => full, dispose() {
    close();
    listeners.abort();
    cancelAnimationFrame(animation);
    if (frameCallback) movie.cancelVideoFrameCallback(frameCallback);
    if (source) { movie.pause(); movie.removeAttribute("src"); movie.load(); }
    renderer.dispose();
    host.remove();
  } };
}
