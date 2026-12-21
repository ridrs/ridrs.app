// SPDX-License-Identifier: AGPL-3.0-or-later
import { api } from "../api";
import { frameAt, type Review, type Transition, type RoadPoint } from "../continuous";
import { btn, setBtnLabel } from "../ui/components";
import { el, fmtDur } from "../util";

const metres = (m: number) => m.toLocaleString("de-DE", { maximumFractionDigits: 1 }) + " m";
const clock = (t: number) => fmtDur(Math.floor(t * 1000) / 1000) + "," + String(Math.floor(t * 1000) % 1000).padStart(3, "0");
const label = (e: Transition) => e.reason === "cut" ?
  (e.source === "manual" ? "Manueller Schnitt" : "Automatischer Schnitt") + (e.position_change ? " mit Sprung" : " am selben Ort") :
  e.reason === "stop" ? "Kamerastopp" :
  e.reason === "slow" ? "Langsamfahrt" : "Einschub";

// A north-up plot of the exported GPX and its profile. No remote tiles are needed offline.
function chart(line: RoadPoint[], profile: boolean, road: Review["playback"]) {
  const view = el("canvas", { width: 800, height: 360, role: "img", "aria-label": profile ? "Höhenprofil" : "Straßenverlauf, Norden oben" });
  const ctx = view.getContext("2d")!;
  const cos = Math.cos(line[0][2] * Math.PI / 180);
  const x = line.map(p => profile ? p[0] : p[1] * cos);
  const y = line.map(p => profile ? p[3] : p[2]);
  const min = (a: number[]) => a.reduce((l, r) => Math.min(l, r));
  const span = (a: number[]) => Math.max(1e-8, a.reduce((l, r) => Math.max(l, r))-min(a));
  const dx = span(x), dy = span(y), scale = Math.min(738/dx, 294/dy);
  const left = min(x)+dx/2, bottom = min(y)+dy/2;
  const px = x.map(n => 400+(n-left)*(profile ? 738/dx : scale));
  const py = y.map(n => 180-(n-bottom)*(profile ? 294/dy : scale));
  const base = el("canvas", { width: 800, height: 360 });
  const g = base.getContext("2d")!;
  g.lineCap = "round";
  g.lineWidth = 7;
  for (let i=1; i<line.length; i++) {
    g.strokeStyle = frameAt(road.segments, (line[i-1][0]+line[i][0])/2) == null ? "#df8120" : "#3786df";
    g.beginPath(); g.moveTo(px[i-1], py[i-1]); g.lineTo(px[i], py[i]); g.stroke();
  }
  return { view, show: (m: number) => {
    let i = line.findIndex(p => p[0] >= m);
    if (i < 0) i = line.length - 1;
    ctx.clearRect(0,0,800,360); ctx.drawImage(base,0,0);
    ctx.beginPath(); ctx.arc(px[i], py[i], 11, 0, 2*Math.PI);
    ctx.fillStyle = "#182d46"; ctx.fill(); ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 4; ctx.stroke();
  }};
}

export function roadReview(host: HTMLElement, review: Review, project: string, media: () => Promise<string>,
                           omit: (s: number, value: boolean) => void, approve: (ok: boolean) => void) {
  const { playback, events, line } = review;
  const gaps = playback.segments.filter(p => p.kind === "road");
  const missing = gaps.reduce((sum, p) => sum + p.to_m-p.from_m, 0);
  const summary = el("p", { class: "small tnum" },
    `${(playback.length_m/1000).toLocaleString("de-DE", { maximumFractionDigits: 2 })} km · ${gaps.length} ${gaps.length === 1 ? "Videolücke" : "Videolücken"} · ${metres(missing)} ohne Film`);
  const quality = el("p", { class: "small muted", hidden: !review.uncertain_samples },
    `${review.uncertain_samples} unsichere Messpunkte auf der Strecke. Die Bilder bleiben dort erhalten, sofern kein Schnitt vorliegt.`);
  const select = el("select", { "aria-label": "Übergang auswählen" });
  const points = events.length ? events : [{ reason: "all", t0: 0, t1: 0, from_m: 0, to_m: playback.length_m }];
  points.forEach((p,i) => select.append(el("option", { value: String(i) }, events.length ?
    `${clock(p.shot_s ?? p.t0)} · ${label(p)} · ${metres(p.to_m-p.from_m)}` : "Gesamte Fahrt")));
  const content = el("div", { class: "stack" });
  const checked = new Set<number>();
  const progress = el("span", { class: "small muted" });
  const update = () => {
    progress.textContent = `${checked.size} von ${points.length} geprüft`;
    approve(checked.size === points.length);
  };
  host.replaceChildren(summary, quality, el("div", { class: "row wrap" }, select, progress), content);
  let stop = () => {};
  let sequence = 0;
  let filmUrl: Promise<string> | undefined;

  function show() {
    stop();
    const token = ++sequence;
    const index = select.selectedIndex, e = points[index];
    const start = events.length ? Math.max(0, e.from_m-45) : 0;
    const end = events.length ? Math.min(playback.length_m, e.to_m+45) : playback.length_m;
    const local = line.filter(p => p[0] >= start && p[0] <= end);
    const map = chart(local, false, playback), height = chart(local, true, playback);
    const before = el("div", { class: "stack-xs" }), after = el("div", { class: "stack-xs" });
    const stills = el("div", { class: "road-pair" }, before, after);
    const tick = el("input", { type: "checkbox", disabled: true, checked: checked.has(index), onchange: () => {
      if (tick.checked) checked.add(index); else checked.delete(index);
      update();
    }});
    const detail = el("p", { class: "small tnum" }, `${metres(e.from_m)} – ${metres(e.to_m)} · ` +
      (e.reason === "cut" ? `Bildschnitt ${clock(e.shot_s!)} · Modellwechsel ${clock(e.model_s!)}` :
       e.reason === "all" ? "Durchgehende Aufnahme" : `${clock(e.t0)} – ${clock(e.t1)}`));
    const option = el("input", { type: "checkbox", checked: e.omit, onchange: () => omit(e.t0, option.checked) });
    const first = frameAt(playback.segments, start) ?? e.t0;
    const last = frameAt(playback.segments, end-.001) ?? e.t1;
    const video = el("video", { muted: true, playsInline: true, preload: "metadata", hidden: true });
    const status = el("output", { class: "small tnum" });
    const range = el("input", { type: "range", min: start, max: end, step: .01, value: start, "aria-label": "Meter in der Fahrvorschau" });
    const play = btn("Fahrt mit 20 km/h", () => toggle(false));
    const original = btn("Original abspielen", () => toggle(true));
    const player = el("div", { class: "road-player", hidden: true }, video);
    const gap = el("div", { class: "road-gap", hidden: true });
    player.append(gap);
    let handle = 0, m = start, active = false;
    function draw(at: number) {
      m = at;
      range.value = String(at);
      map.show(m); height.show(m);
      const time = frameAt(playback.segments, m);
      const section = gaps.find(p => p.from_m <= m && m < p.to_m);
      const message = section ? `Straße · Video in ${metres(section.to_m-m)}` : "Ziel";
      status.textContent = metres(m) + " · " + (time == null ? message : "Film " + clock(time));
      gap.hidden = time != null;
      gap.textContent = message;
      video.hidden = time == null;
      if (time != null && video.readyState && !video.seeking && Math.abs(time-video.currentTime) > .035)
        video.currentTime = time;
    }
    function pause() {
      active = false; cancelAnimationFrame(handle); video.pause();
      setBtnLabel(play, "Fahrt mit 20 km/h"); setBtnLabel(original, "Original abspielen");
      play.disabled = original.disabled = range.disabled = false;
    }
    stop = () => { pause(); video.removeAttribute("src"); video.load(); };
    async function toggle(source: boolean) {
      if (active) { pause(); return; }
      active = true;
      play.disabled = range.disabled = source;
      original.disabled = !source;
      setBtnLabel(source ? original : play, "Anhalten");
      const alive = () => active && token === sequence && host.isConnected && !host.closest("[hidden]");
      try {
        if (!video.src) {
          const url = await (filmUrl ??= media());
          if (!alive()) return;
          video.src = url;
          await new Promise<void>((ok, fail) => {
            video.onloadedmetadata = () => ok();
            video.onerror = () => fail(new Error("Videovorschau nicht lesbar."));
          });
        }
        if (!alive()) return;
        player.hidden = false;
        if (source) {
          video.hidden = false; gap.hidden = true; video.currentTime = first;
          await video.play();
        } else if (m >= end-.01) m = start;
        let old = performance.now();
        const step = (now: number) => {
          if (!alive()) { pause(); return; }
          if (source) {
            status.textContent = "Original · " + clock(video.currentTime);
            if (video.ended || video.currentTime >= last) { pause(); return; }
          } else {
            draw(Math.min(end, m + (now-old)/180));
            if (m >= end) { pause(); return; }
          }
          old = now;
          handle = requestAnimationFrame(step);
        };
        handle = requestAnimationFrame(step);
      } catch (error) {
        filmUrl = undefined; pause(); status.textContent = String(error);
      }
    }
    range.oninput = () => { pause(); draw(range.valueAsNumber); };
    const elevation = (m: number) => (local.find(p => p[0] >= m) ?? local.at(-1)!)[3].toFixed(1).replace(".", ",");
    content.replaceChildren(detail, stills,
      el("div", { class: "road-pair" },
        el("div", {}, el("b", { class: "small" }, "Streckenkarte · Norden oben"), map.view),
        el("div", {}, el("b", { class: "small" }, `Höhe · ${elevation(e.from_m)} → ${elevation(e.to_m)} m`), height.view)),
      el("p", { class: "small muted" }, "Blau mit Film · Orange ohne Film · © OpenStreetMap-Mitwirkende, ODbL"),
      player, range, el("div", { class: "row wrap" }, play, original, status),
      ...(e.reason === "slow" ? [el("label", { class: "check" }, option, " Hier nur Straße zeigen und die Meter behalten")] : []),
      el("label", { class: "check" }, tick, " Verlauf und Bildgrenzen geprüft"));
    draw(start);
    let loaded = 0;
    async function frame(box: HTMLElement, title: string, t: number, beforeShot = false) {
      box.textContent = title + " …";
      try {
        let f = await api.roadFrame(project, Math.max(0,t));
        // Seeking returns the next presentation timestamp. Try farther back for sparse frames.
        if (beforeShot && f.t >= e.shot_s!) f = await api.roadFrame(project, Math.max(0, e.shot_s! - .15));
        if (token !== sequence) return;
        if (e.shot_s != null && (beforeShot ? f.t >= e.shot_s : f.t < e.shot_s))
          throw new Error("Bild liegt auf der falschen Seite des Schnitts.");
        const url = URL.createObjectURL(new Blob([new Uint8Array(f.jpeg)], { type: "image/jpeg" }));
        const img = el("img", { alt: title, src: url });
        try { await img.decode(); } finally { URL.revokeObjectURL(url); }
        if (token !== sequence) return;
        box.replaceChildren(img, el("span", { class: "small tnum" }, title + " · " + clock(f.t)));
        if (++loaded === 2) tick.disabled = false;
      } catch (error) { box.textContent = String(error); }
    }
    void frame(before, "Davor", e.shot_s != null ? e.shot_s - 1/60 : events.length ? e.t0 - .1 : first, e.shot_s != null);
    void frame(after, "Danach", events.length ? e.shot_s ?? e.t1 : last - .1);
  }
  select.onchange = show;
  select.selectedIndex = Math.max(0, events.findIndex(e => e.reason === "cut"));
  show(); update();
  return () => { sequence++; stop(); host.replaceChildren(); };
}
