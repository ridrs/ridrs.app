// Höhe view (inside Ergebnis): status + KPI summary + 1-click download CTA, interactive elevation profile chart,
// then 2-column Auffällige Stellen + Kennzahlen & Verfahren, sources table, and attribution.
import { E, anythingMissing, chartSeries, cancelDownload, loadDem, loadDiag, loadElevation, missingBytes, startDownload } from "../elevation";
import { ElevationChart, GRADE_TOKENS, evidenceColours, srcColour } from "../elevationChart";
import { chartLayers, DEFAULT_LAYERS, type Layers } from "../elevationLayers";
import { GRADE_LABEL, de, maxGrade, nextConflict, conflictText, steepStretches, topDifferences, viewFor, type Stretch } from "../elevationStats";
import { HeightReview } from "./heightReview";
import { needsReview, nextOpen, reviewQueue, statusText } from "../elevationEditor";
import { mapMarks } from "../mapPanel";
import { S, bus } from "../state";
import { banner, btn, chip, disclosure, iconBtn, progressBar, setBtnLabel, toneIcon } from "../ui/components";
import { icon } from "../ui/icons";
import { el, fmtBytes, pointAt, pointAtArc } from "../util";
import { getPlayer } from "../videoPanel";
import { token } from "../app/theme";

const LAYER_KEY = "v2g.elevLayers";
let root: HTMLElement;
let statusEl: HTMLElement, kpiStrip: HTMLElement, topDlWrap: HTMLElement;
let notes: HTMLElement, srcBox: HTMLElement, chartBox: HTMLElement, legendEl: HTMLElement, figBox: HTMLElement, stretchBox: HTMLElement, attrBox: HTMLElement;
let zoomIn: HTMLButtonElement, zoomOut: HTMLButtonElement, zoomAll: HTMLButtonElement, rangeEl: HTMLElement, emptyEl: HTMLElement;
let chart: ElevationChart, slope: ElevationChart, slopeBox: HTMLElement;
let rotation: ElevationChart, rotationBox: HTMLElement, review: HTMLButtonElement, reviewNote: HTMLElement;
let editor: HeightReview;
let reviewIndex = -1;
let reviewList: HTMLSelectElement;
let details: HTMLDetailsElement, comparisons: HTMLElement;
let navigation: HTMLElement, showAll: HTMLInputElement, filterLabel: HTMLElement;
let playhead: number | null = null;
let displayed: ReturnType<typeof chartSeries> = null;
let layers: Layers = { ...DEFAULT_LAYERS, src: {} };
let topDlBar: ReturnType<typeof progressBar>, topDlText: HTMLElement, topDlProg: HTMLElement;
let dlBar: ReturnType<typeof progressBar>, dlText: HTMLElement;
let sig = "";

function loadLayers() {
  try { const t = localStorage.getItem(LAYER_KEY); if (t) { const o = JSON.parse(t); layers = { ...DEFAULT_LAYERS, ...o, src: { ...(o.src ?? {}) } }; } } catch { /* the defaults */ }
}
function saveLayers() { try { localStorage.setItem(LAYER_KEY, JSON.stringify(layers)); } catch { /* private mode */ } }

export function mountElevation(mainEl: HTMLElement) {
  loadLayers();
  root = el("div", { class: "elev-view", role: "tabpanel", "aria-labelledby": "res-tab-hoehe", hidden: true });
  statusEl = el("span", { class: "row small" });
  kpiStrip = el("div", { class: "row wrap elev-kpi-strip" });
  topDlWrap = el("div", { class: "row wrap" });

  // Compact status, KPIs & 1-click download bar at the top of the Höhe view
  topDlBar = progressBar("Höhendaten werden geladen", "thin");
  topDlText = el("span", { class: "small muted tnum", "aria-live": "polite" });
  topDlProg = el("div", { class: "stack-xs", hidden: true }, topDlBar.el, topDlText);
  const topBox = el("div", { class: "panel elev-top stack-s" },
    el("div", { class: "row wrap between" },
      el("div", { class: "row wrap" }, el("h2", { class: "elev-h2" }, "Höhe"), statusEl, kpiStrip),
      topDlWrap),
    topDlProg);

  notes = el("div", { class: "stack-s" });
  srcBox = el("section", { class: "panel stack", "aria-labelledby": "elev-src-h" });
  comparisons = el("div", { class: "elev-legend", role: "group", "aria-label": "Profilvergleich" });
  legendEl = el("div", { class: "elev-legend", role: "group", "aria-label": "Ebenen der Diagramme" });
  rangeEl = el("span", { class: "small muted tnum" });
  zoomIn = iconBtn("plus", "Hineinzoomen", () => chart.zoomBy(0.5));
  zoomOut = iconBtn("minus", "Herauszoomen", () => chart.zoomBy(2));
  zoomAll = btn("Ganze Strecke", () => chart.reset(), { size: "sm", icon: "expand" });
  const makeChart = (isSlope: boolean, pitch = false) => {
    const current: ElevationChart = new ElevationChart({
      onView: () => {
        for (const other of [chart, slope, rotation]) if (other !== current) other.followView(current.view);
        syncZoom();
      },
      onHover: (arc) => {
        for (const other of [chart, slope, rotation]) if (other !== current) other.followHover(arc);
        mapMarks.hover(arc === null || !S.result ? null : pointAtArc(S.result.points, arc));
      },
      onClick: (arc) => {
        const p = displayed;
        if (p && !reviewList.disabled && (!details.open || layers.conflict)) {
          const i = Math.round((arc-p.s0)/p.ds);
          const hit = p.sections?.find(s => i>=s.start && i<=s.end && needsReview(s));
          if (hit && editor.section?.key!==hit.key) { inspectWarning(hit.start); return; }
        }
        seekToArc(arc);
      },
    }, isSlope, pitch);
    return current;
  };
  chart = makeChart(false);
  slope = makeChart(true);
  rotation = makeChart(true, true);
  editor = new HeightReview(chart,slope,()=>{
    if (!root.hidden && !showAll.checked) {
      const first = reviewQueue(E.profile?.sections ?? [])[0];
      if (first) inspectWarning(first.start);
    }
  });
  reviewNote = el("span", { class: "small", "aria-live": "polite" });
  reviewList = el("select", { "aria-label": "Verdächtige Stelle auswählen" });
  showAll = el("input",{type:"checkbox",onchange:()=>{
    previousEvidence = undefined;
    editor.open();
    renderChart();
  }});
  filterLabel = el("label",{class:"check small"},showAll,"Alle Stellen anzeigen");
  const inspectWarning = (start: number) => {
    const d = E.diag;
    if (!d?.evidence) return;
    const flags = d.evidence.conflict;
    const section = E.profile?.sections?.find(s => s.start===start);
    reviewList.value = String(start);
    let i = start;
    // Prefer a crossing or a camera warning over the first marginal disagreement.
    for (let j = i + 1; flags[j]; j++) {
      if ((flags[j] & 7) > (flags[i] & 7)) i = j;
    }
    reviewIndex = i;
    const arc = d.s0 + d.ds * i;
    editor.open(section);
    if (!showAll.checked && section) {
      setBtnLabel(review,"Nächste unsichere Stelle");
      review.hidden = reviewList.options.length <= 2;
    }
    if (section?.alternative) editor.compareAlternative();
    const left = section ? d.s0 + section.left*d.ds - 40 : arc-100;
    const right = section ? d.s0 + section.right*d.ds + 40 : arc+100;
    chart.setView(viewFor(left,right,chart.s0,chart.s1,.15));
    seekToArc(arc);
    if (!section) chart.inspect(arc);
    reviewNote.textContent = section ? "" : "km " + de(arc / 1000, 3) + " · " + (conflictText(d.evidence.conflict[i]) || "Gespeicherte Entscheidung");
  };
  reviewList.onchange = () => { if (reviewList.value) inspectWarning(Number(reviewList.value)); };
  review = btn("Nächste Prüfstelle", () => {
    const d = E.diag;
    if (!d?.evidence) return;
    if (!showAll.checked && E.profile?.sections?.length) {
      const queue = reviewQueue(E.profile.sections);
      const next = queue[queue.findIndex(s=>s.key===editor.section?.key)+1] ?? queue[0];
      if (next) inspectWarning(next.start);
      return;
    }
    const after = reviewIndex < 0 && playhead !== null ? Math.floor((playhead - d.s0) / d.ds) : reviewIndex;
    const start = E.profile?.sections?.length ? nextOpen(E.profile.sections,after) : nextConflict(d.evidence.conflict, after);
    if (start !== null) inspectWarning(start);
  }, {size: "sm"});
  navigation = el("div", {class:"row wrap review-nav"}, reviewList, review, reviewNote);
  rotationBox = el("section", { class: "stack-s elev-slope", hidden: true },
    el("h3", {}, "Steigungsänderung im Video"),
    el("div", { class: "row wrap small" }, "Profil vor Korrektur",
      el("span", {style: "color:var(--c-src-2)"}, "Straßenbild"),
      el("span", {style: "color:var(--c-src-0)"}, "Fernbild (gestrichelt)")),
    rotation.el,
    el("p", {class:"small muted"}, "Steigung der 50 m danach abzüglich der 50 m davor in Prozentpunkten. Die Kameraneigung dient zur Kontrolle. Unsichere Messungen bleiben Lücken."));
  slopeBox = el("section", { class: "stack-s elev-slope", "aria-labelledby": "elev-slope-h" },
    el("div", { class: "row wrap between" }, el("h3", { id: "elev-slope-h" }, "Steigung in %"),
      el("span", { class: "small muted" }, "Über 50 m · positive Werte bergauf, negative bergab")),
    slope.el);
  emptyEl = el("div", { class: "elev-empty", hidden: true });
  details = disclosure("Messdaten und Vergleich",filterLabel,legendEl);
  details.ontoggle = () => {
    if (!details.open && showAll.checked) {
      showAll.checked = false;
      previousEvidence = undefined;
      renderChart();
    } else applyLayers();
  };
  chartBox = el("section", { class: "panel stack", "aria-labelledby": "elev-chart-h" },
    el("div", { class: "row wrap between" }, el("h2", { id: "elev-chart-h" }, "Höhenprofil der Strecke"),
      el("div", { class: "row" }, rangeEl, zoomOut, zoomIn, zoomAll)),
    navigation,
    comparisons,
    el("div", { class: "elev-chartwrap" }, chart.el, emptyEl), editor.el, slopeBox, details, rotationBox,
    el("div", { class: "row wrap between" },
      el("span", { class: "small muted" }, "Klick springt im Video · Mausrad zoomt · Ziehen verschiebt"),
      disclosure("Hilfe zum Diagramm",
        el("p", { class: "small muted" }, "Die Prüfliste beginnt mit der niedrigsten Konfidenz. Der Wert bewertet eine Entscheidung für den ganzen Abschnitt. Das Farbband zeigt die Messqualität an jedem Punkt. Beide Diagramme zeigen denselben Ausschnitt. Die gestrichelte Vergleichs-GPX folgt der erkannten Strecke in Fahrtrichtung. Bei mehr als 50 m Abstand oder fehlenden Höhen bleibt eine Lücke. Mausrad, Zwei-Finger-Geste oder +/− zoomen bis ca. 200 m Breite. Die Deckkraft eines Messpunkts zeigt das Gewicht der Schätzung: kräftige Punkte tragen das Profil, blasse wurden verworfen."))));
  figBox = el("section", { class: "panel stack", "aria-labelledby": "elev-fig-h" });
  stretchBox = el("section", { class: "panel stack", "aria-labelledby": "elev-str-h" });
  attrBox = el("section", { class: "panel stack-s", "aria-labelledby": "elev-attr-h" });

  // Status bar + chart first right under video+map, then conspicuous stretches + figures, then sources table!
  root.append(topBox, notes, chartBox,
    disclosure("Kennzahlen und auffällige Stellen", el("div", { class: "elev-bottom" }, stretchBox, figBox)),
    disclosure("Höhendaten und Quellen",srcBox,attrBox));
  mainEl.append(root);

  bus.on("stage", (s: string | null, sub: string | null) => {
    const on = s === "ergebnis" && sub === "hoehe";
    root.hidden = !on;
    if (on) void enter(); else { mapMarks.hover(null); mapMarks.stretch(null); }
  });
  bus.on("elevation", () => { if (!root.hidden) update(); });
  for (const event of ["result", "bbox"]) bus.on(event, () => { if (!root.hidden) update(); });
  bus.on("time", (t: number) => {
    if (root.hidden || !S.result) return;
    const p = pointAt(S.result.points, t);
    const arc = p.extrapolated ? null : p.arc_m ?? null;
    playhead = arc;
    chart.setCursor(arc); slope.setCursor(arc); rotation.setCursor(arc);
  });
  window.addEventListener("online", () => { if (!root.hidden) { void loadDem(true); update(); } });
  window.addEventListener("offline", () => { if (!root.hidden) update(); });
}

async function enter() {
  if (!S.cur || !S.result) return;
  update();
  void loadDem(navigator.onLine);
  if (E.state !== "ready" || !E.profile) await loadElevation();
  if (E.state === "ready" && E.stale) await loadElevation({ recompute: true });
  await loadDiag();
}

function seekToArc(arc: number) {
  const p = S.result && pointAtArc(S.result.points, arc);
  if (!p) return;
  if (getPlayer()) bus.emit("seek", p.t); else bus.emit("time", p.t);
  bus.emit("seeked");
}

function syncZoom() {
  zoomIn.disabled = !chart.canZoomIn(); zoomOut.disabled = !chart.canZoomOut(); zoomAll.disabled = !chart.canZoomOut();
  const { v0, v1 } = chart.view;
  rangeEl.textContent = displayed ? `km ${de(v0 / 1000, 2)} bis ${de(v1 / 1000, 2)}` : "";
}

function update() {
  if (!S.cur || !S.result) return;
  const d = E.dl;
  const s = JSON.stringify([E.state, E.stale, !!E.profile, E.profile?.z.length, E.profile?.ascent_m, !!E.diag, !!E.dem, E.dem?.missing_bytes, E.dem?.extras?.missing_blocks, d.running, d.error, d.note, d.cancelled, E.error, E.diagError, navigator.onLine]);
  const data = chartSeries();
  if (s !== sig || displayed !== data) { sig = s; displayed = data; renderAll(); }
  renderProgress();
}

function renderStatus() {
  const st = E.dl.running ? "run" : E.state === "computing" || E.state === "loading" ? "computing" : E.state === "missing" ? "missing" : E.state === "error" ? "error" : E.profile && E.stale ? "stale" : E.profile ? "current" : "computing";
  const text = { run: "Höhendaten werden geladen …", computing: "Profil wird berechnet …", missing: "Copernicus-Kacheln fehlen", error: "Profil nicht verfügbar", stale: "Profil veraltet", current: "Profil aktuell" }[st];
  statusEl.replaceChildren(chip(text, st === "current" ? "ok" : st === "run" || st === "computing" ? "accent" : st === "error" ? "bad" : "warn"));

  // Inline compact KPI chips right in the top bar
  const p = E.profile, diag = E.diag;
  kpiStrip.replaceChildren();
  if (p) {
    const maxG = diag ? diag.max_grade_pct : maxGrade(p.z, p.ds);
    kpiStrip.append(
      chip(`↑ ${de(p.ascent_m, 0)} m`, ""),
      chip(`↓ ${de(p.descent_m, 0)} m`, ""),
      chip(`${de(p.min_m, 0)}–${de(p.max_m, 0)} m`, ""),
      chip(`max. ${de(maxG, 1)} %`, ""));
  }

  // Prominent top download button whenever data is missing
  const missing = anythingMissing(), offline = !navigator.onLine, d = E.dl;
  topDlWrap.replaceChildren();
  if (missing && !d.running) {
    const size = ` (${E.dem?.exact && !(E.dem?.extras?.missing_blocks) ? "" : "ca. "}${fmtBytes(missingBytes())})`;
    topDlWrap.append(btn(`Höhendaten laden${size}`, () => void startDownload(), { kind: !offline && E.state === "missing" ? "primary" : undefined, icon: "download", disabled: offline }));
  } else if (d.running) {
    topDlWrap.append(btn("Download abbrechen", () => void cancelDownload(), { kind: "danger", size: "sm" }));
  }
}

function renderAll() {
  renderStatus();
  renderNotes();
  renderSources();
  renderChart();
  renderFigures();
  renderStretches();
  renderAttribution();
}

function renderNotes() {
  notes.replaceChildren();
  if (E.profile?.skipped) notes.append(banner("warn", E.profile.skipped+" gespeicherte Höhenentscheidungen passen nicht mehr zur Strecke oder zu den Anschlüssen und wurden ausgelassen."));
  if (E.state === "error") notes.append(banner("bad", `Das Höhenprofil konnte nicht berechnet werden: ${E.error ?? "unbekannter Fehler"}`));
  if (E.profile && E.stale && E.state === "ready") notes.append(banner("info", "Das Profil stammt von einer älteren Version oder anderen Höhendaten und wird neu berechnet."));
  if (E.profile && !E.profile.diag && !E.dl.running) notes.append(banner("info", "Zu diesem Profil gibt es noch keine Diagnosedaten (ältere Pipeline). Quellen, P13-Vergleich und Gewichte erscheinen nach der nächsten Berechnung."));
  if (E.diagError && E.profile) notes.append(banner("warn", `Diagnosedaten nicht gelesen: ${E.diagError}`));
}

interface Row { name: string; title: string; region: string; licence: string; have: number; total: number; bytes: number; exact: boolean; used: boolean; note: string }
function rows(): Row[] {
  const dem = E.dem;
  if (!dem) return [];
  const used = new Set((E.profile?.sources ?? []).map((x) => x.name));
  const out: Row[] = [];
  const miss = dem.tiles.filter((t) => t.state === "missing").length;
  out.push({ name: "copernicus", title: "Copernicus DEM GLO-30", region: "weltweit, 30 m", licence: E.profile?.sources?.find((x) => x.name === "copernicus")?.licence ?? "Copernicus-Lizenz (Nennung)", have: dem.tiles.length - miss, total: dem.tiles.length, bytes: dem.missing_bytes, exact: dem.exact, used: used.has("copernicus") || (!!E.profile && !miss), note: dem.tiles.some((t) => t.state === "sea") ? "Teile Meer: keine Kachel nötig" : "" });
  const filled = !!E.diag?.filled.some((v) => v === 1);
  for (const [name, x] of Object.entries(dem.extras?.sources ?? {})) {
    out.push({ name, title: x.title, region: x.region, licence: x.licence, have: x.blocks - x.missing, total: x.blocks, bytes: x.missing_bytes ?? 0, exact: false,
      used: used.has(name) || (x.kind === "mask" && filled), note: x.conditional ? "nur nötig, wo das Modell aufgefüllt ist" : x.status !== "verified" ? "Nutzungsbedingungen ungeprüft" : x.kind === "mask" ? "Maske der aufgefüllten Pixel" : "" });
  }
  return out;
}

function renderSources() {
  srcBox.replaceChildren(el("h3", { id: "elev-src-h" }, "Höhendaten für diese Strecke"));
  const dem = E.dem;
  if (!dem) { srcBox.append(el("p", { class: "muted small" }, "Prüfe, welche Höhendaten die Strecke braucht …")); }
  else {
    const rs = rows();
    const head = ["Quelle", "Lizenz", "Blöcke", "Download", "Im Profil"].map((h) => el("th", { scope: "col" }, h));
    const body = rs.map((r) => {
      const done = r.have >= r.total;
      return el("tr", {},
        el("th", { scope: "row" }, el("div", { class: "src-name" }, r.title), el("div", { class: "small muted" }, [r.region, r.note].filter(Boolean).join(" · "))),
        el("td", { class: "small" }, r.licence),
        el("td", { class: "tnum" }, el("span", { class: "row" }, toneIcon(done ? "ok" : "warn"), el("span", {}, `${r.have} von ${r.total}`, el("span", { class: "sr-only" }, done ? " vorhanden" : " fehlen noch")))),
        el("td", { class: "tnum small" }, done ? "–" : `${r.exact ? "" : "ca. "}${fmtBytes(r.bytes || undefined)}`),
        el("td", {}, r.used ? chip("ja", "ok") : chip(done ? "nein" : "noch nicht", "")));
    });
    srcBox.append(el("div", { class: "table-wrap" }, el("table", { class: "src-table" }, el("thead", {}, el("tr", {}, ...head)), el("tbody", {}, ...body))));
  }
  dlBar = progressBar("Höhendaten werden geladen"); dlBar.el.hidden = true;
  dlText = el("span", { class: "small muted tnum", "aria-live": "polite" });
  const d = E.dl, missing = anythingMissing(), offline = !navigator.onLine;
  const size = missing ? ` (${E.dem?.exact && !(E.dem?.extras?.missing_blocks) ? "" : "ca. "}${fmtBytes(missingBytes())})` : "";
  const go1 = btn(`Höhendaten laden${size}`, () => void startDownload(), { kind: missing && !offline ? "primary" : undefined, icon: "download", disabled: !missing || d.running || offline });
  const cancel = btn("Abbrechen", () => void cancelDownload(), { kind: "danger", size: "sm" });
  cancel.hidden = !d.running;
  srcBox.append(el("div", { class: "row wrap" }, go1, cancel, dlText), dlBar.el);
  if (d.error) srcBox.append(el("div", { class: "err small", role: "alert" }, `Fehler beim Laden: ${d.error}`));
  else if (d.cancelled) srcBox.append(el("div", { class: "small muted" }, "Abgebrochen. Das Profil wird aus den vorhandenen Daten berechnet."));
  else if (d.note) srcBox.append(el("div", { class: "small muted" }, d.note));
  if (dem && !missing) srcBox.append(el("p", { class: "small muted" }, "Alle Höhendaten für diese Strecke sind vorhanden."));
  else if (dem && offline) srcBox.append(el("p", { class: "small muted" }, "Keine Verbindung: Zum Laden fehlender Quellen wird das Netz benötigt."));
  else if (dem) srcBox.append(el("p", { class: "small muted" }, "Nach dem Laden wird das Profil automatisch neu berechnet."));
}

function renderProgress() {
  if (!dlBar) return;
  const d = E.dl;
  const active = d.running || E.state === "computing";
  dlBar.el.hidden = !active;
  topDlProg.hidden = !active;
  if (d.running) {
    const pct = d.total ? (100 * (d.index + d.bytes / d.total)) / Math.max(1, d.of) : d.of ? (100 * d.index) / d.of : null;
    const msg = !d.of && !d.bytes ? "Verbinde …" : d.extra ? `Genauere Höhendaten: ${fmtBytes(d.bytes)} (Block ${d.index} von ${d.of})` : `${fmtBytes(d.bytes)}${d.total ? ` von ${fmtBytes(d.total)}` : ""} (Kachel ${d.index + 1} von ${d.of})`;
    dlBar.set(pct); dlText.textContent = msg;
    topDlBar.set(pct); topDlText.textContent = msg;
  } else if (E.state === "computing") {
    dlBar.set(null); dlText.textContent = "Profil wird berechnet …";
    topDlBar.set(null); topDlText.textContent = "Profil wird berechnet …";
  } else {
    dlText.textContent = ""; topDlText.textContent = "";
  }
}

let previousProject = "";
let previousEvidence: import("../types").HeightEvidence | undefined;
function renderChart() {
  const p = displayed;
  emptyEl.hidden = !!p;
  chart.el.hidden = slopeBox.hidden = !p;
  if (!p) {
    emptyEl.replaceChildren(E.state === "missing" ? el("div", {}, "Für diese Strecke fehlen die Copernicus-Kacheln. Klicke oben auf „Höhendaten laden“, dann erscheint das Profil.")
      : E.state === "error" ? el("div", {}, "Das Profil ist nicht verfügbar.") : el("div", { class: "row center" }, icon("spinner", "spin"), "Profil wird berechnet …"));
  }
  if (previousProject !== E.project) {
    previousProject = E.project;
    showAll.checked = false;
    previousEvidence = undefined;
    editor.open();
  }
  chart.overlay = slope.overlay = null;
  chart.setData(p, E.diag);
  slope.setData(p, E.diag);
  const evidence = E.diag?.evidence;
  rotation.setData(evidence?.pitch ? p : null, E.diag);
  rotation.followView(chart.view);
  const sections = p?.sections ?? [];
  const queue = reviewQueue(sections);
  const filtered = sections.length>0 && !showAll.checked;
  const listed = filtered ? queue : sections;
  const available = !!p && !!evidence && !!(sections.length || evidence.conflict.some(Boolean));
  const disabled = E.state !== "ready" || E.stale || E.dl.running;
  reviewList.hidden = filtered && !listed.length;
  reviewList.disabled = showAll.disabled = disabled;
  filterLabel.hidden = !sections.length;
  review.hidden = filtered && !queue.length;
  review.disabled = disabled || (sections.length>0 && !queue.length);
  if (!available || previousEvidence !== evidence) {
    reviewIndex = -1;
    playhead = null;
    const options: HTMLOptionElement[] = [];
    if (p && sections.length) {
      const km = (i:number) => de((p.s0+p.ds*i)/1000,3);
      for (const s of listed) {
        const range = km(s.start)+(s.start===s.end?"":"–"+km(s.end));
        const label = filtered && s.decisionConfidence != null ? "Konfidenz "+s.decisionConfidence+"/100" : statusText[s.status];
        options.push(el("option",{value:String(s.start)},"km "+range+" · "+label));
      }
    } else if (evidence && p) {
      evidence.conflict.forEach((value, i, flags) => {
        if (!value || flags[i-1]) return;
        let end = i, bits = value;
        while (flags[end+1]) bits |= flags[++end];
        const km = (j: number) => de((p.s0 + p.ds*j) / 1000, 3);
        const range = km(i) + (i === end ? "" : "–" + km(end));
        const reason = bits & 4 ? "Ebene" : bits & 2 ? "Video" : bits & 1 ? "LiDAR" : "Achse";
        options.push(el("option", { value: String(i) }, "km " + range + " · " + reason) as HTMLOptionElement);
      });
    }
    const heading = filtered ? "Zu prüfen ("+queue.length+")" : "Prüfstellen ("+options.length+")";
    reviewList.replaceChildren(el("option", {value:"",disabled:true,selected:true},heading), ...options);
    reviewNote.textContent = "";
    previousEvidence = evidence;
    const keep = available ? listed.find(s=>s.key===editor.section?.key) : undefined;
    editor.open(keep);
    if (keep) {
      reviewList.value=String(keep.start);
      reviewIndex=keep.start;
      reviewNote.textContent="";
    }
  } else if (editor.section) editor.draw();
  navigation.hidden = !available || (filtered && !listed.length);
  editor.el.hidden = !editor.section;
  if (editor.section && filtered && queue.length===1) review.hidden = true;
  setBtnLabel(review, filtered ? editor.section ? "Nächste unsichere Stelle" : "Jetzt prüfen" : "Nächste Prüfstelle");
  details.hidden = !p || !E.diag;
  applyLayers();
  syncZoom();
  renderLegend();
}

function applyLayers() {
  for (const s of E.diag?.sources ?? []) layers.src[s.name] ??= true;
  const visible = chartLayers(layers, details.open && !details.hidden, !!E.profile);
  chart.setLayers(visible); slope.setLayers(visible);
  rotationBox.hidden = !displayed || !visible.pitch || !E.diag?.evidence?.pitch;
  rotation.setLayers(visible);
}

function renderLegend() {
  comparisons.replaceChildren();
  legendEl.replaceChildren();
  if (S.hint?.heights.length && !displayed?.reference) comparisons.append(el("span", { class: "small muted" }, "Keine GPX-Vergleichshöhen im Umkreis von 50 m entlang der erkannten Strecke."));
  const d = E.diag;
  const item = (key: keyof Omit<Layers, "src">, label: string, sample: HTMLElement) => {
    const c = el("input", { type: "checkbox", checked: layers[key] as boolean, onchange: () => { (layers[key] as boolean) = c.checked; saveLayers(); applyLayers(); } });
    return el("label", { class: "check small elev-lg" }, c, sample, el("span", {}, label));
  };
  const sw = (cls: string, style = "") => el("i", { class: `elev-sw ${cls}`, style });
  if (E.profile && d) legendEl.append(item("final", "Endgültiges Profil", sw("line thick")));
  if (displayed?.reference) {
    comparisons.append(E.profile ? item("reference", "Vergleichs-GPX", sw("line ref")) :
      el("span", { class: "row small" }, sw("line ref"), "Vergleichs-GPX · Berechnetes Profil noch nicht verfügbar"));
  }
  const e = d?.evidence;
  comparisons.hidden = !displayed || !(comparisons.childElementCount || e);
  if (!d) return;
  if (e) {
    const colour = (n: number) => "--c:var(--c-src-" + n + ")";
    for (const key of ["axis", "lidar", "terrain"] as const) {
      const target = key === "terrain" ? legendEl : comparisons;
      if (e[key]?.some(Number.isFinite)) target.append(item(key,
        {axis:"3D-Achse vor Korrektur", lidar:d.strategy_share.terrace ? "LiDAR-Terrasse" : "LiDAR-Ankerlinie", terrain:"Geländemodell"}[key],
        sw("line dash", "border-color:var(--c-src-" + evidenceColours[key] + ")")));
    }
    if (e.samples) legendEl.append(item("accepted", "LiDAR passend (±0,8 m)", sw("dot", colour(2))),
      item("rejected", "LiDAR verworfen", sw("dot", colour(3))));
    legendEl.append(item("conflict", "Quellenkonflikte", sw("g", colour(3))));
    comparisons.append(item("confidence", "Messqualität (gering, mittel, hoch)",
      el("span", {class:"elev-grade"}, ...[3,0,2].map(n => sw("g", colour(n))))));
    if (e.pitch) legendEl.append(item("pitch", "Videorotation", sw("line dash")));
  }
  legendEl.append(item("p13", "nur Copernicus (P13)", sw("line dash")));
  for (const s of d.sources) {
    if (s.name === "it_mase_dtm") continue;
    const c = el("input", { type: "checkbox", checked: layers.src[s.name] !== false, onchange: () => { layers.src[s.name] = c.checked; saveLayers(); applyLayers(); } });
    legendEl.append(el("label", { class: "check small elev-lg" }, c, sw("dot", `--c:${srcColour(s.colour)}`), el("span", {}, `Messpunkte ${s.title.replace(/ \(.*\)$/, "")}`)));
  }
  legendEl.append(item("tunnel", "Tunnel & Brücken", sw("band hint")), item("filled", "Copernicus aufgefüllt", sw("band warn")), item("rug", "Geländeunruhe", sw("rug")),
    item("grade", `Steigungsband (${GRADE_LABEL.map((l, i) => `${["grün", "gelb", "orange", "rot"][i]} ${l}`).join(", ")})`, el("span", { class: "elev-grade" }, ...GRADE_TOKENS.map((t) => el("i", { class: "elev-sw g", style: `--c:${token(t, "#888")}` })))));
}

function renderFigures() {
  figBox.replaceChildren(el("h3", { id: "elev-fig-h" }, "Kennzahlen & Verfahren"));
  const p = E.profile, d = E.diag;
  if (!p) { figBox.append(el("p", { class: "muted small" }, "Noch kein Profil.")); return; }
  const maxG = d ? d.max_grade_pct : maxGrade(p.z, p.ds);
  const fig = (v: string, l: string) => el("div", { class: "ride-box" }, el("div", { class: "ride-v mono tnum" }, v), el("div", { class: "ride-l" }, l));
  figBox.append(el("div", { class: "elev-figs" },
    fig(`${de(p.ascent_m, 0)} m`, "Anstieg"), fig(`${de(p.descent_m, 0)} m`, "Abstieg"), fig(`${de(p.min_m, 0)} m`, "tiefster Punkt"), fig(`${de(p.max_m, 0)} m`, "höchster Punkt"), fig(`${de(maxG, 1)} %`, "max. Steigung (50 m)")));
  if (!d) return;
  const dl = el("dl", { class: "elev-dl small" });
  const add = (k: string, v: string) => dl.append(el("dt", {}, k), el("dd", {}, v));
  const axis = d.strategy_share.axis ?? 0;
  const terrace = d.strategy_share.terrace ?? 0;
  if (terrace) add("LiDAR-Terrasse", `Höhe und Steigung auf ${de(terrace * 100, 1)} % der Strecke`);
  if (axis) {
    if (terrace) add("3D-Straßenachse", `Steigung in LiDAR-Lücken auf ${de(axis * 100, 1)} % der Strecke`);
    else add("Referenz · 3D-Straßenachse", `${de(axis * 100, 1)} % der Strecke einschließlich kurzer Interpolationen`);
  }
  if (d.strategy_share.lidar) add("LiDAR-Ankerlinie", de(d.strategy_share.lidar * 100, 1) + " % der Strecke");
  add("Verfahren", `Mehrquellenmodell überwiegt auf ${de(d.strategy_share.robust * 100, 0)} %, P13 auf ${de(d.strategy_share.p13 * 100, 0)} %`);
  const src = d.sources.map((s) => `${s.title.replace(/ \(.*\)$/, "")} ${de((d.source_share[s.name] ?? 0) * 100, 0)} %`).join(", ");
  add("Anteil der Quellen", src);
  const diff = p.ascent_m - d.ascent_p13_m;
  add("Vergleich mit P13", !axis && !terrace && !d.strategy_share.lidar && d.strategy_share.robust < 0.005 ? "gleich (keine weiteren Quellen)" : `Anstieg ${diff >= 0 ? "+" : "−"}${de(Math.abs(diff), 0)} m gegenüber P13 (${de(d.ascent_p13_m, 0)} m)`);
  figBox.append(dl);
}

function renderStretches() {
  stretchBox.replaceChildren(el("h3", { id: "elev-str-h" }, "Auffällige Stellen"));
  const p = E.profile, d = E.diag;
  if (!p) { stretchBox.append(el("p", { class: "muted small" }, "Noch kein Profil.")); return; }
  const list: Stretch[] = [...(d ? topDifferences(p.z, d.z_p13, p.ds, p.s0, 5) : []), ...steepStretches(p.z, p.ds, p.s0, 12)].sort((a, b) => a.a - b.a);
  if (!list.length) { stretchBox.append(el("p", { class: "small muted" }, d ? "Keine auffälligen Stellen (> 12 % oder deutliche Abweichung von P13)." : "Keine Stelle ist steiler als 12 %.")); return; }
  const ul = el("ul", { class: "elev-str" });
  for (const s of list) {
    const km = `km ${de(s.a / 1000, 2)}${s.b - s.a > 30 ? `–${de(s.b / 1000, 2)}` : ""}`;
    const what = s.kind === "diff" ? `weicht bis ${de(s.value, 1)} m von P13 ab` : `Steigung bis ${de(s.value, 1)} %`;
    ul.append(el("li", { class: "row wrap between" }, el("span", {}, el("b", { class: "tnum" }, km), ` · ${what}`),
      btn("Anzeigen", () => { chart.setView(viewFor(s.a, Math.max(s.b, s.a + 20), p.s0, p.s0 + (p.z.length - 1) * p.ds)); mapMarks.stretch(s.a, Math.max(s.b, s.a + 20)); chart.el.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, { size: "sm", icon: "map", title: "Im Diagramm und auf der Karte zeigen" })));
  }
  stretchBox.append(ul);
  if (!d) stretchBox.append(el("p", { class: "small muted" }, "Ohne Diagnosedaten nur die steilen Stellen."));
}

function renderAttribution() {
  attrBox.replaceChildren(el("h3", { id: "elev-attr-h" }, "Quellen und Lizenzen"));
  const p = E.profile;
  if (!p) { attrBox.append(el("p", { class: "small muted" }, "Erscheinen mit dem Profil.")); return; }
  const used = p.sources ?? [];
  attrBox.append(el("p", { class: "small" }, used.length ? `Im Profil verwendet: ${used.map((s) => `${s.title} (${s.licence})`).join("; ")}.` : p.source),
    el("p", { class: "small muted wrap-any" }, p.attribution));
}
