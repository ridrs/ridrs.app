// "ridrs Scenic": the card of the Export stage for a project made from a ridrs Scenic job (docs/FEATURE_atlas.md). The checklist of
// src/atlas.ts (every blocking item green or overridden with a note), then "Für ridrs Scenic speichern …" writes <id>.scenic.json, which the
// atlas admin uploads ("video2gpx-Ergebnis hochladen"). The state of the list is kept in app.json (atlas.qc).
import { api } from "../api";
import { revealLabel } from "../app/platform";
import { routePath } from "../app/router";
import { buildPayload, freshQc, jumpCuts, payloadName, qcChecks, qcFor, qcReady, parseJob, jobPlan, type AtlasCheckId, type AtlasQcState, type QcItem } from "../atlas";
import { checkJob, reviewKey, type RoadRequest } from "../continuous";
import { roadReview } from "./roadReview";
import { E, elevationBusy, loadElevation, profileCurrent } from "../elevation";
import { zAt } from "../ridePanel";
import { S, bus, saveCur, toast } from "../state";
import { banner, btn, copyBtn, field, toneIcon } from "../ui/components";
import { debounce, el } from "../util";

const fmt = (s: number | null) => { if (s == null) return ""; const m = Math.floor(s / 60), x = Math.round(s % 60); return `${m}:${String(x).padStart(2, "0")}`; };
/** "m:ss", "h:mm:ss" or seconds */
const parseT = (v: string): number | null => { const p = v.trim().replace(",", ".").split(":").map(Number); if (!v.trim() || p.some((x) => !Number.isFinite(x))) return null; return p.reduce((a, x) => a * 60 + x, 0); };

export function atlasCard(): { el: HTMLElement; build(): void } {
  const root = el("section", { class: "panel stack card", "aria-labelledby": "atlas-h", hidden: true });
  let list: HTMLUListElement, jumpHint: HTMLElement, saveBtn: HTMLButtonElement, res: HTMLElement, t0In: HTMLInputElement, t1In: HTMLInputElement, note: HTMLTextAreaElement;
  const persist = debounce(() => void saveCur({}), 400);
  const review = el("div", { class: "road-review stack" });
  const feedback = el("p", { class: "small", "aria-live": "polite" });
  const prepare = btn("Straße und Film prüfen", () => void preview());
  const pack = btn("Fahrpaket speichern …", () => void write(true), { disabled: true });
  let slow: number[] = [], generation = 0, key = "", approved = "";
  let dispose = () => {};
  function invalidate() {
    generation++;
    dispose(); dispose = () => {};
    key = approved = "";
    pack.disabled = true;
    prepare.disabled = false;
    feedback.textContent = "";
  }
  function request(): RoadRequest {
    const app = S.cur!.app, r = S.result!;
    const st = state() ?? freshQc(r.points, r.intro_end);
    if (st.t_start == null || st.t_end == null || st.t_start >= st.t_end || !app.probe?.duration)
      throw new Error("Zuschnitt und Videolänge prüfen.");
    return { video_id: app.atlas?.video_id ?? "localReview", result: r.sig, start: st.t_start,
      end: st.t_end, duration: app.probe.duration, slow };
  }
  function currentKey() {
    try { return profileCurrent() ? reviewKey(request(), E.profile!.revision ?? "") : ""; }
    catch { return ""; }
  }
  async function attach() {
    const cur = S.cur, r = S.result;
    if (!cur?.app.video || !r) return;
    try {
      const path = await api.pickJob();
      if (!path) return;
      const job = parseJob(await api.atlasJobRead(path));
      checkJob(job, cur.app.video, cur.app.probe?.duration ?? 0, r.points, cur.app.incyclist?.source_url);
      if (!await api.confirm(`Scenic-Auftrag „${job.title ?? job.video_id}“ (${job.video_id}) zuordnen? Die bestehende Berechnung bleibt erhalten. Bitte dieselbe ungekürzte Videofassung bestätigen.`)) return;
      if (cur !== S.cur || r !== S.result) return;
      const atlas = jobPlan(job).atlas;
      await api.projectSave(cur.app.id, { ...cur.app, atlas });
      if (cur !== S.cur) return;
      cur.app.atlas = atlas;
      build();
    } catch (error) { toast(String(error), "error"); }
  }
  async function preview() {
    invalidate();
    const app = S.cur!.app, token = generation;
    prepare.disabled = true;
    feedback.textContent = "Straße und Bildgrenzen werden berechnet …";
    try {
      await ensureProfile();
      if (token !== generation) return;
      if (!profileCurrent() || elevationBusy()) throw new Error("Bitte zuerst unter Höhe das aktuelle Profil berechnen.");
      const q = request(), before = currentKey();
      const result = await api.reviewRoad(app.id, q);
      if (token !== generation) return;
      if (currentKey() !== before) throw new Error("Zuschnitt oder Profil geändert. Bitte erneut prüfen.");
      key = before;
      feedback.textContent = "";
      dispose = roadReview(review, result, app.id,
        async () => api.mediaUrl(await api.videoPlayback(app.id, app.video!, app.probe?.codec ?? "")),
        (s, omit) => {
          slow = omit ? [...slow, s] : slow.filter(x => x !== s);
          void preview();
        },
        ok => { approved = ok ? result.revision : ""; render(); });
    } catch (error) {
      if (token === generation) feedback.textContent = String(error);
    } finally { if (token === generation) prepare.disabled = false; }
  }

  const state = (): AtlasQcState | null => {
    const a = S.cur?.app.atlas, r = S.result;
    if (!a || !r) return null;
    const qc = qcFor(a.qc, r.sig, r.points, r.intro_end);
    if (qc !== a.qc) { a.qc = qc; persist(); }
    return qc;
  };
  const items = (): QcItem[] => {
    const r = S.result!, st = state()!, a = S.cur!.app.atlas!;
    return qcChecks({ verdict: r.verdict, points: r.points, gpxPoints: r.gpxPoints, standstills: r.standstills, cutTimes: r.cut_times, hintLines: S.hint?.lines ?? null, hasRoute: !!a.job.route_gpx, state: st,
      elevation: eleState() });
  };
  /** the profile for `e`, in the terms of the checklist */
  const eleState = (): { state: "current" | "stale" | "missing" | "busy"; source: string | null } =>
    ({ state: profileCurrent() ? "current" : elevationBusy() || E.state === "loading" ? "busy" : E.stale ? "stale" : "missing", source: E.profile?.source ?? null });
  /** read the profile, or compute it (again) when it is missing or stale and the sources are there, as the Höhe stage does on entry */
  let ensured = "";
  async function ensureProfile() {
    const id = S.cur?.app.id, sig = S.result?.sig ?? "";
    if (!id || ensured === `${id}:${sig}` || profileCurrent() || elevationBusy()) return;
    ensured = `${id}:${sig}`;
    if (E.state !== "ready" || !E.profile) await loadElevation();
    if (E.state === "ready" && E.stale) await loadElevation({ recompute: true });
  }

  function row(it: QcItem, st: AtlasQcState): HTMLElement {
    const tone = it.ok ? "ok" : it.overridden ? "warn" : it.blocking ? "bad" : "warn";
    const body: (Node | string | null)[] = [el("div", { class: "row wrap" }, toneIcon(tone), el("b", {}, it.label), el("span", { class: "small muted" }, it.detail))];
    if (it.id === "cuts") {
      const pieces = (it.value as { times: number[] }).times;
      if (pieces.length) {
        const edges = [st.t_start!, ...pieces, st.t_end!];
        body.push(el("div", { class: "stack-s" }, ...edges.slice(1).map((b, i) => {
          const a = edges[i];
          const cb = el("input", { type: "checkbox", checked: st.cuts_checked.includes(a), onchange: () => {
            st.cuts_checked = cb.checked ? [...new Set([...st.cuts_checked, a])] : st.cuts_checked.filter((x) => x !== a); persist(); render(); } });
          return el("label", { class: "check small" }, cb, ` Stück ${fmt(a)}–${fmt(b)} in der Analyse geprüft`);
        }), el("a", { class: "small", href: routePath.project(S.cur!.app.id, "ergebnis", "analyse") }, "Zur Analyse")));
      }
    }
    if (it.id === "viewed") {
      const tick = (k: "start" | "turn" | "end", label: string) => {
        const cb = el("input", { type: "checkbox", checked: st.viewed[k], onchange: () => { st.viewed[k] = cb.checked; persist(); render(); } });
        return el("label", { class: "check small" }, cb, ` ${label}`);
      };
      body.push(el("div", { class: "row wrap" }, tick("start", "Anfang"), tick("turn", "eine Kehre oder Kreuzung"), tick("end", "Ende"),
        el("a", { class: "small", href: routePath.project(S.cur!.app.id, "ergebnis") }, "Zum Ergebnis")));
    }
    if (it.id === "elevation" && !it.ok)
      body.push(el("a", { class: "small", href: routePath.project(S.cur!.app.id, "ergebnis", "hoehe") }, "Zur Höhe"));
    if (it.overridable && !it.ok) {
      const inp = el("input", { type: "text", value: st.overrides[it.id as AtlasCheckId] ?? "", placeholder: "Trotzdem senden, weil …", "aria-label": `${it.label}: Begründung zum Übergehen`,
        oninput: () => { st.overrides[it.id] = inp.value; persist(); renderSoon(); } });
      body.push(el("div", { class: "row wrap small" }, el("span", { class: "muted" }, "Übergehen mit Notiz:"), inp));
    }
    return el("li", { class: `check-item ${it.ok || it.overridden ? "ok" : "open"}`, "data-check": it.id }, el("div", { class: "stack-s grow" }, ...body));
  }

  function render() {
    if (key && key !== currentKey()) { invalidate(); slow = []; }
    const st = state();
    if (!st || !list) return;
    const its = items();
    // keep the focus on a text field while the list is rebuilt
    const f = document.activeElement as HTMLInputElement | null, fid = f && list.contains(f) ? f.closest("li")?.getAttribute("data-check") : null, pos = f?.selectionStart ?? null;
    list.replaceChildren(...its.map((it) => row(it, st)));
    if (fid) { const n = list.querySelector<HTMLInputElement>(`li[data-check="${fid}"] input[type=text]`); if (n) { n.focus(); if (pos != null) n.setSelectionRange(pos, pos); } }
    renderJumps(st);
    const ready = qcReady(its);
    saveBtn.disabled = !ready;
    pack.disabled = !ready || !approved || elevationBusy();
    pack.title = !approved ? "Straße und alle Übergänge prüfen" : !ready ? "Scenic-Prüfliste abschließen" : "";
    saveBtn.title = ready ? "" : "Erst alle Punkte grün oder mit Notiz übergehen";
  }
  const renderSoon = debounce(render, 250);

  /** the hint of jumpCuts: steps too fast for a drive where no cut was detected go into the file as cuts; the user checks them in the video */
  function renderJumps(st: AtlasQcState) {
    const r = S.result!, t0 = st.t_start, t1 = st.t_end;
    const jumps = t0 != null && t1 != null && t0 < t1 ? jumpCuts(r.gpxPoints ?? r.points, r.cut_times, t0, t1, r.gpxPoints ? 7 : 6) : [];
    jumpHint.hidden = !jumps.length;
    if (!jumps.length) { jumpHint.replaceChildren(); return; }
    const one = jumps.length === 1;
    const at = jumps.map((j) => `${fmt(j.from)} (${j.m} m in ${Math.round((j.to - j.from) * 10) / 10} s, ${Math.round((j.m / (j.to - j.from)) * 3.6)} km/h)`).join(", ");
    jumpHint.replaceChildren(banner("warn",
      el("p", {}, el("b", {}, one ? "Sprung ohne erkannten Schnitt" : `${jumps.length} Sprünge ohne erkannten Schnitt`), ` bei ${at}. `,
        `video2gpx trägt ${one ? "dort einen Schnitt" : "dort jeweils einen Schnitt"} ein, damit ridrs Scenic die Datei annimmt. Im Video prüfen, ob dort wirklich geschnitten ist; sonst stimmt die Position an ${one ? "dieser Stelle" : "diesen Stellen"} nicht.`),
      el("a", { class: "small", href: routePath.project(S.cur!.app.id, "ergebnis", "analyse") }, "Zur Analyse")));
  }

  async function write(continuous = false) {
    const cur = S.cur, r = S.result, st = state();
    if (!cur?.app.atlas || !r || !st) return;
    const job = cur.app.atlas.job, its = items();
    try {
      const pj = r.project ?? {}, token = generation, version = await api.appVersion().catch(() => "unbekannt");
      if (token !== generation || cur !== S.cur) return;
      const payload = buildPayload({ job, verdict: r.verdict, verdict_basis: r.verdict_basis, points: r.points, gpxPoints: r.gpxPoints, standstills: r.standstills, cutTimes: r.cut_times,
        pipeline_hash: String(pj.pipeline_hash ?? pj.code_hash ?? ""), vehicle: String(pj.effective?.vehicle ?? cur.app.vehicle ?? "auto"),
        offset_m: typeof pj.effective?.offset_m === "number" ? pj.effective.offset_m : null, app_version: version,
        state: st, items: its, eleAt: profileCurrent() && E.profile ? (s: number) => zAt(E.profile!, s) : null });
      if (continuous) {
        const dest = await api.pickRoad(job.video_id + ".scenic.zip");
        if (!dest || cur !== S.cur || token !== generation) return;
        if (!approved || currentKey() !== key || !qcReady(items())) throw new Error("Fahrt erneut prüfen.");
        const w = await api.saveRoad(cur.app.id, { ...request(), payload, approved }, dest);
        if (cur === S.cur) res.replaceChildren(el("p", { class: "ok-text" }, "Fahrpaket gespeichert · " + w.path),
          btn(revealLabel, () => void api.reveal(w.path), { size: "sm" }));
        return;
      }
      const dest = await api.pickSaveAtlas(payloadName(job));
      if (!dest) return;
      const w = await api.atlasResultWrite(dest, JSON.stringify(payload));
      cur.app.atlas.written = { path: w.path, at: Date.now() };
      await saveCur({});
      const admin = `${job.atlas.base}/admin/#v=${job.video_id}`;
      res.replaceChildren(el("div", { class: "ok-text" }, `Gespeichert: ${w.path} (${Math.round(w.bytes / 1024)} kB, ${payload.t.length} Punkte${payload.e ? ", mit Höhen" : ""}).`), " ",
        btn(revealLabel, () => void api.reveal(w.path), { size: "sm" }),
        el("p", { class: "help" }, "Im Admin von ridrs Scenic das Video öffnen und die Datei mit „video2gpx-Ergebnis hochladen“ hochladen: ", el("span", { class: "mono wrap-any" }, admin), " ", copyBtn(() => admin, "Adresse kopieren")));
    } catch (e) { toast(e instanceof Error ? e.message : String(e), "error"); }
  }

  function build() {
    invalidate(); slow = [];
    const a = S.cur?.app.atlas, r = S.result;
    root.hidden = !r;
    if (!r) { root.replaceChildren(); return; }
    const road = el("div", { class: "stack" }, el("h3", {}, "Durchgehende Videofahrt"),
      el("p", { class: "small muted" }, "Die Straße bleibt an Schnitten erhalten. Prüfe jeden Übergang vor dem Speichern."),
      el("div", { class: "row wrap" }, prepare, a ? pack : btn("Scenic-Auftrag zuordnen …", () => void attach())),
      feedback, review);
    if (!a) {
      root.replaceChildren(el("h2", { id: "atlas-h" }, "ridrs Scenic"), road);
      return;
    }
    const st = state()!;
    const job = a.job;
    t0In = el("input", { type: "text", class: "narrow", value: fmt(st.t_start), "aria-label": "Erste Fahrsekunde", onchange: () => { st.t_start = parseT(t0In.value); persist(); render(); } });
    t1In = el("input", { type: "text", class: "narrow", value: fmt(st.t_end), "aria-label": "Letzte Fahrsekunde", onchange: () => { st.t_end = parseT(t1In.value); persist(); render(); } });
    const reset = btn("Aus dem Ergebnis", () => { const d = freshQc(r.points, r.intro_end); st.t_start = d.t_start; st.t_end = d.t_end; t0In.value = fmt(st.t_start); t1In.value = fmt(st.t_end); persist(); render(); }, { size: "sm" });
    note = el("textarea", { rows: 2, "aria-label": "Notiz für ridrs Scenic", oninput: () => { st.note = note.value; persist(); } });
    note.value = st.note;
    list = el("ul", { class: "checks", "aria-label": "Prüfliste für ridrs Scenic" });
    jumpHint = el("div", { "aria-live": "polite", hidden: true });
    saveBtn = btn("Für ridrs Scenic speichern …", () => void write(), { kind: "primary", icon: "download" });
    res = el("div", { class: "small", "aria-live": "polite" });
    root.replaceChildren(el("h2", { id: "atlas-h" }, "ridrs Scenic"),
      el("p", { class: "small muted" }, `Für ${job.title ?? job.video_id} (${job.video_id}) in ridrs Scenic mit ${r.gpxHz ?? 1} Hz.${(r.gpxHz ?? 1) < 10 ? " Für 10 Hz ab der Verfeinerung neu berechnen." : ""} Jeder Punkt muss grün sein oder mit einer Notiz übergangen werden; die Übereinstimmung mit der Scenic-Route ist nur ein Hinweis.`),
      ...(job.route_gpx ? [] : [banner("info", "ridrs Scenic hat für dieses Video keine Route: die Linie von video2gpx kann dort die erste werden.")]),
      el("div", { class: "row wrap end-align" }, field("Erste Fahrsekunde", t0In).el, field("Letzte Fahrsekunde", t1In).el, reset),
      jumpHint, list, field("Notiz für ridrs Scenic (optional)", note).el,
      el("div", { class: "row wrap" }, saveBtn), road, res);
    render();
    void ensureProfile();
  }
  bus.on("elevation", () => { if (!root.hidden) renderSoon(); });
  bus.on("stage", s => { if (s !== "export") invalidate(); });

  return { el: root, build };
}
