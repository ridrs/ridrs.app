// The profile chart of the Höhe stage (canvas, own code, no chart library): the final profile and its comparison with P13, the raw samples per
// source with the estimator's weight as opacity, background bands, ruggedness and grade strips. Zoom (wheel, pinch, buttons, keys), pan (drag),
// hover (tooltip, position on the map), click (video seeks), a playback cursor.
import { statusText } from "./elevationEditor";
import { token } from "./app/theme";
import { MIN_SPAN_M, clampView, de, gradeClass, conflictText, sourceGrade, niceTicks, shareText, strategyText, zoomAround, type View } from "./elevationStats";
import type { ElevationSeries } from "./elevationComparison";
import type { DiagSource, ElevationDiag } from "./types";
import { el } from "./util";

type EvidenceLayer = "axis" | "lidar" | "terrain";
export const evidenceColours = { axis: 2, lidar: 0, terrain: 5 };
export interface Layers extends Record<EvidenceLayer, boolean> {
  compact?: boolean; conflict: boolean; confidence: boolean; accepted: boolean; rejected: boolean; pitch: boolean; final: boolean; reference: boolean; p13: boolean; tunnel: boolean; filled: boolean; rug: boolean; grade: boolean; src: Record<string, boolean> }
export const DEFAULT_LAYERS: Layers = { conflict: true, confidence: true, accepted: false, rejected: false, pitch: false, axis: false, lidar: false, terrain: false, final: true, reference: true, p13: true, tunnel: true, filled: true, rug: true, grade: true, src: {} };
export interface Hooks { onHover(arc: number | null): void; onClick(arc: number): void; onView(): void }

const LEFT = 50, RIGHT = 12, TOP = 10, AXIS_H = 20, STRIP_H = 8, STRIP_GAP = 4;
export const SRC_COLOURS = 6;
export const srcColour = (colour: number) => token(`--c-src-${colour % SRC_COLOURS}`, "#888");
export const GRADE_TOKENS = ["--c-grade-1", "--c-grade-2", "--c-grade-3", "--c-grade-4"] as const;
const rgba = (hex: string, a: number) => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

export interface CorrectionOverlay {
  left: number; right: number; saved: number[]; savedZ: number[]; savedGrade: number[];
  marks?: { i: number; z: number; kind: string }[];
  move?: (i: number, z: number, commit: boolean) => void;
  select?: (i: number) => void;
}

export class ElevationChart {
  overlay: CorrectionOverlay | null = null;
  private heightAt = (_y: number) => 0;
  private dragPoint: {id: number; i: number; from: number; z: number; scale: number} | null = null;
  readonly el: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  private tip: HTMLElement;
  private live: HTMLElement;
  private profile: ElevationSeries | null = null;
  private diag: ElevationDiag | null = null;
  view: View = { v0: 0, v1: 1 };
  layers: Layers = { ...DEFAULT_LAYERS, src: {} };
  private cursor: number | null = null;
  private hover: number | null = null;
  private raf = 0;
  private pointers = new Map<number, { x: number; y: number }>();
  private dragFrom: { x: number; v: View } | null = null;
  private moved = 0;
  private pinch: { d: number; v: View; at: number } | null = null;
  private plot = { x: LEFT, y: TOP, w: 100, h: 100 };

  private extra: { key: EvidenceLayer; values: (number | null)[] }[] = [];
  constructor(private hooks: Hooks, private slope = false, private pitch = false) {
    this.canvas = el("canvas", { class: "ec-canvas", "aria-hidden": "true" });
    this.tip = el("div", { class: "ec-tip", hidden: true, "aria-hidden": "true" });
    this.live = el("div", { class: "sr-only", "aria-live": "polite" });
    this.el = el("div", { class: "ec", tabIndex: 0, role: "group", "aria-label": (pitch ? "Steigungsänderung in Prozentpunkten." : slope ? "Steigung in Prozent." : "Höhenprofil der ganzen Strecke.") + " Pfeil links und rechts: Position wählen, Umschalt mit Pfeil: verschieben, Plus und Minus: zoomen, Eingabe: Video dorthin springen, Null: ganze Strecke." }, this.canvas, this.tip, this.live);
    const c = this.canvas;
    c.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
    c.addEventListener("pointerdown", (e) => this.onDown(e));
    c.addEventListener("pointermove", (e) => this.onMove(e));
    c.addEventListener("pointerup", (e) => this.onUp(e));
    c.addEventListener("pointercancel", (e) => this.onUp(e, true));
    c.addEventListener("pointerleave", (e) => { if (!this.pointers.size && e.pointerType !== "touch") this.setHover(null); });
    c.addEventListener("dblclick", (e) => {
      const a = this.arcAt(e.clientX);
      if (this.overlay?.move) {
        this.overlay.move(this.index(a), this.heightAt(e.clientY), true);
      } else this.setView(zoomAround(this.view, 0.4, a, this.s0, this.s1));
    });
    this.el.addEventListener("keydown", (e) => this.onKey(e));
    this.el.addEventListener("blur", () => { if (!this.pointers.size) this.setHover(null); });
    new ResizeObserver(() => this.draw()).observe(this.el);
    window.addEventListener("themechange", () => this.draw());
  }

  // ---- data
  get s0() { return this.profile?.s0 ?? 0; }
  get s1() { return this.profile ? this.profile.s0 + (this.profile.z.length - 1) * this.profile.ds : 1; }
  setData(profile: ElevationSeries | null, diag: ElevationDiag | null) {
    const first = !this.profile || !profile || this.profile.z.length !== profile.z.length || this.profile.s0 !== profile.s0 || this.profile.ds !== profile.ds;
    if (profile !== this.profile) { this.hover = null; this.tip.hidden = true; }
    if (this.diag !== diag) {
      this.extra = [];
      for (const key of Object.keys(evidenceColours) as EvidenceLayer[]) {
        const series = diag?.evidence?.[key];
        if (series && diag && !this.pitch) this.extra.push({ key, values: this.slope ? sourceGrade(series, diag.ds) : series });
      }
    }
    this.profile = profile; this.diag = diag;
    for (const s of diag?.sources ?? []) if (!this.layers.compact && !(s.name in this.layers.src)) this.layers.src[s.name] = true;
    if (first) { this.view = { v0: this.s0, v1: this.s1 }; this.cursor = null; }
    this.view = clampView(this.view, this.s0, this.s1);
    this.draw();
  }
  setLayers(l: Layers) { this.layers = l; this.draw(); }
  inspect(arc: number) { this.setHover(arc); this.announce(arc); }
  followView(view: View) { this.view = view; this.drawSoon(); }
  followHover(arc: number | null) { this.hover = arc; this.drawSoon(); }
  setCursor(arc: number | null) { if (arc !== this.cursor) { this.cursor = arc; this.drawSoon(); } }
  setView(v: View) { this.view = clampView(v, this.s0, this.s1); this.hooks.onView(); this.draw(); }
  zoomBy(factor: number) { this.setView(zoomAround(this.view, factor, this.cursor !== null && this.cursor >= this.view.v0 && this.cursor <= this.view.v1 ? this.cursor : (this.view.v0 + this.view.v1) / 2, this.s0, this.s1)); }
  reset() { this.setView({ v0: this.s0, v1: this.s1 }); }
  canZoomIn() { return this.view.v1 - this.view.v0 > MIN_SPAN_M + 1; }
  canZoomOut() { return this.view.v1 - this.view.v0 < this.s1 - this.s0 - 1; }

  // ---- geometry
  private arcAt(clientX: number) {
    const r = this.canvas.getBoundingClientRect(), p = this.plot;
    const f = Math.max(0, Math.min(1, (clientX - r.left - p.x) / p.w));
    return this.view.v0 + f * (this.view.v1 - this.view.v0);
  }
  private X(s: number) { return this.plot.x + ((s - this.view.v0) / (this.view.v1 - this.view.v0)) * this.plot.w; }
  private index(s: number) { return Math.max(0, Math.min((this.profile?.z.length ?? 1) - 1, Math.round((s - this.s0) / (this.profile?.ds ?? 5)))); }

  // ---- events
  private onWheel(e: WheelEvent) {
    if (!this.profile) return;
    e.preventDefault();
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && !e.ctrlKey) {
      const span = this.view.v1 - this.view.v0;
      this.setView({ v0: this.view.v0 + (e.deltaX / this.plot.w) * span, v1: this.view.v1 + (e.deltaX / this.plot.w) * span });
      return;
    }
    const k = e.ctrlKey ? 0.012 : e.deltaMode === 1 ? 0.05 : 0.0016;   // a trackpad pinch arrives as a wheel with ctrl and small deltas
    this.setView(zoomAround(this.view, Math.exp(e.deltaY * k), this.arcAt(e.clientX), this.s0, this.s1));
  }
  private onDown(e: PointerEvent) {
    if (!this.profile) return;
    this.canvas.setPointerCapture(e.pointerId);
    const edit = this.overlay;
    if (edit?.move && !this.pointers.size) {
      const x = e.clientX - this.canvas.getBoundingClientRect().left;
      const scale = this.heightAt(e.clientY) - this.heightAt(e.clientY + 1);
      const mark = edit.marks?.find(m => m.kind !== "excluded" &&
        Math.hypot(x - this.X(this.s0 + m.i*this.profile!.ds), (this.heightAt(e.clientY)-m.z)/scale) <= 10);
      if (mark) {
        this.dragPoint = { id:e.pointerId, i:mark.i, from:e.clientY, z:mark.z, scale };
        this.tip.hidden = true;
        return;
      }
    }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.moved = 0;
    if (this.pointers.size === 1) this.dragFrom = { x: e.clientX, v: { ...this.view } };
    else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, v: { ...this.view }, at: this.arcAt((a.x + b.x) / 2) };
      this.dragFrom = null; this.moved = 99;
    }
    this.el.classList.add("grabbing");
  }
  private onMove(e: PointerEvent) {
    if (!this.profile) return;
    const drag = this.dragPoint;
    if (drag?.id === e.pointerId) {
      this.overlay?.move?.(drag.i, drag.z + (drag.from-e.clientY)*drag.scale, false);
      return;
    }
    if (this.pointers.has(e.pointerId)) {
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pinch && this.pointers.size >= 2) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        this.view = zoomAround(this.pinch.v, this.pinch.d / d, this.pinch.at, this.s0, this.s1);
        this.hooks.onView(); this.draw();
      } else if (this.dragFrom) {
        const dx = e.clientX - this.dragFrom.x;
        this.moved = Math.max(this.moved, Math.abs(dx));
        if (this.moved > 4) {
          const span = this.dragFrom.v.v1 - this.dragFrom.v.v0, d = -(dx / this.plot.w) * span;
          this.view = clampView({ v0: this.dragFrom.v.v0 + d, v1: this.dragFrom.v.v1 + d }, this.s0, this.s1);
          this.hooks.onView(); this.draw();
        }
      }
    }
    this.setHover(this.arcAt(e.clientX), e.clientX, e.clientY);
  }
  private onUp(e: PointerEvent, cancel = false) {
    const drag = this.dragPoint;
    if (drag?.id === e.pointerId) {
      this.dragPoint = null;
      if (cancel || Math.abs(drag.from-e.clientY) < 1) this.overlay?.select?.(drag.i);
      else this.overlay?.move?.(drag.i, drag.z + (drag.from-e.clientY)*drag.scale, true);
      return;
    }
    const had = this.pointers.has(e.pointerId);
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    if (!this.pointers.size) {
      this.el.classList.remove("grabbing");
      if (had && !cancel && this.moved <= 4 && this.dragFrom) {
        const arc = this.arcAt(e.clientX);
        if (this.overlay?.select) this.overlay.select(this.index(arc));
        else this.hooks.onClick(arc);
      }
      this.dragFrom = null;
      if (e.pointerType === "touch") this.setHover(null);
    }
  }
  private onKey(e: KeyboardEvent) {
    if (!this.profile || e.metaKey || e.ctrlKey || e.altKey) return;
    const span = this.view.v1 - this.view.v0;
    const at = this.hover ?? (this.view.v0 + this.view.v1) / 2;
    const move = (d: number) => { const a = Math.max(this.view.v0, Math.min(this.view.v1, at + d)); this.setHover(a); this.announce(a); };
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const d = (e.key === "ArrowRight" ? 1 : -1) * span / (e.shiftKey ? 4 : 60);
      if (e.shiftKey) this.setView({ v0: this.view.v0 + d, v1: this.view.v1 + d }); else move(d);
    } else if (e.key === "+" || e.key === "=") { e.preventDefault(); this.setView(zoomAround(this.view, 0.6, at, this.s0, this.s1)); }
    else if (e.key === "-" || e.key === "_") { e.preventDefault(); this.setView(zoomAround(this.view, 1 / 0.6, at, this.s0, this.s1)); }
    else if (e.key === "0") { e.preventDefault(); this.reset(); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this.hooks.onClick(at); }
    else if (e.key === "Escape") this.setHover(null);
  }
  private announce(arc: number) { this.live.textContent = this.describe(arc).join(". "); }

  // ---- hover
  private setHover(arc: number | null, cx?: number, cy?: number) {
    this.hover = arc;
    this.hooks.onHover(arc);
    if (arc === null || !this.profile) { this.tip.hidden = true; this.drawSoon(); return; }
    const lines = this.describe(arc);
    this.tip.hidden = false;
    this.tip.replaceChildren(el("b", {}, lines[0]), ...lines.slice(1).map((l) => el("div", {}, l)));
    const r = this.el.getBoundingClientRect(), tw = this.tip.offsetWidth, th = this.tip.offsetHeight;
    let x = (cx !== undefined ? cx - r.left : this.X(arc)) + 14;
    if (x + tw > r.width - 4) x -= tw + 28;
    const y = Math.max(4, Math.min(r.height - th - AXIS_H - 4, (cy !== undefined ? cy - r.top : this.plot.y + 20) - th / 2));
    this.tip.style.left = `${Math.max(4, x)}px`; this.tip.style.top = `${y}px`;
    this.drawSoon();
  }
  /** the lines of the tooltip: km and height, grade, source share, ruggedness and strategy */
  describe(arc: number): string[] {
    const p = this.profile!, i = this.index(arc), d = this.diag;
    const out = [`km ${de(arc / 1000, 3)}`];
    const e = d?.evidence;
    const review = p.sections?.find(s => i >= s.left && i <= s.right);
    if (review && !this.overlay) out.push(statusText[review.status]);
    if (!this.layers.compact && review && this.overlay && !this.slope) out.push("Anschlüsse · "+de((p.s0+review.left*p.ds)/1000,3)+"–"+de((p.s0+review.right*p.ds)/1000,3)+" km");
    if (this.pitch && e?.pitch) {
      const t = e.pitch;
      const val = (v: number | null) => v == null ? "–" : de(v, 1) + " Pp.";
      return [...out, "Profil vor Korrektur " + val(t.expected[i]), "Straßenbild " + val(t.road[i]),
        "Fernbild " + val(t.far[i]), t.sign[i] ? "Gemeinsame Richtung" : "Keine sichere Richtung"];
    }
    const value = (z: number, grade: number) => `${de(z, 1)} m · ${grade >= 0.05 ? "+" : ""}${de(grade, 1)} %`;
    if ((this.overlay || this.layers.final) && Number.isFinite(p.z[i])) out.push(`${this.overlay ? "Vorschau" : "Berechnet"}: ${value(p.z[i], p.grade[i])}`);
    if (this.overlay && i>=this.overlay.left && i<=this.overlay.right)
      out.push("Bisher: "+value(this.overlay.savedZ[i],this.overlay.savedGrade[i]));
    if (this.layers.compact) {
      if (!Number.isFinite(p.z[i]) && p.reference) out.push("Vergleichs-GPX: "+value(p.reference.z[i],p.reference.grade[i]));
      return out;
    }
    const ref = p.reference;
    if (this.layers.reference && ref) out.push(`Vergleichs-GPX: ${Number.isFinite(ref.z[i]) ? value(ref.z[i], ref.grade[i]) : "–"}`);
    if (d) {
      const parts = d.sources.map((s) => ({ title: s.title, sh: s.sh[i] ?? 0 }));
      out.push(`${review && (this.overlay || review.status === "manual") ? "Basisquellen" : "Quellen"}: ${shareText(parts)}`);
      const rug = d.rug[i];
      out.push(`Geländeunruhe ${rug === null ? "–" : de(rug, 2)}`);
      const w = d.w_dtm[i] ?? 0;
      const axis = d.sources.find((s) => s.name === "it_campania_dbgt");
      const used = axis?.sh[i] ?? 0;
      out.push(`${review && (this.overlay || review.status === "manual") ? "Basisverfahren" : "Verfahren"}: ${strategyText(w, used, e?.method[i])}${used && e?.method[i] !== "path" && axis?.z[i] == null ? " (interpoliert)" : ""}`);
      if (e) {
        out.push("Vertrauen " + ["gering", "mittel", "hoch"][e.confidence[i]]);
        if (e.conflict[i]) out.push(conflictText(e.conflict[i]));
        if (e.lidar?.[i] != null && e.support && (this.layers.lidar || this.layers.accepted || this.layers.rejected))
          out.push(e.method[i] === "underpass" ? "LiDAR-Verlauf zwischen den Zufahrten"
            : "Lokale LiDAR-Unterstützung " + de(e.support[i] * 100) + " %");
        for (const {key, values} of this.extra) {
          const v = values[i];
          if (this.layers[key] && v != null && Number.isFinite(v)) out.push(
            ({axis:"3D-Achse", lidar:"LiDAR", terrain:"Gelände"})[key] + " " + de(v, 1) + (this.slope ? " %" : " m"));
        }
      }
      const p13 = d.z_p13[i];
      if (p13 !== null && Math.abs(p13 - p.z[i]) >= 0.5) out.push(`P13: ${de(p13, 0)} m (${p.z[i] - p13 >= 0 ? "+" : ""}${de(p.z[i] - p13, 1)} m)`);
      if (!used && e?.method[i] !== "underpass" && d.gap[i]) out.push("Tunnel oder Brücke (interpoliert)");
      if (!used && d.filled[i]) out.push("Copernicus-Modell hier aufgefüllt");
    }
    return out;
  }

  // ---- drawing
  private drawSoon() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw(); }); }

  draw() {
    const cv = this.canvas, r = this.el.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    const W = Math.max(60, Math.round(r.width)), H = Math.max(60, Math.round(r.height));
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const c = cv.getContext("2d")!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    const p = this.profile;
    if (!p || p.z.length < 2) return;
    const L = this.layers, d = this.diag, ds = p.ds;
    const text = token("--c-text", "#111"), muted = token("--c-text-2", "#666"), grid = token("--c-border", "#ddd"), surface2 = token("--c-surface-2", "#eee");
    // layout: plot, then the strips, then the axis
    const showGradeStrip = L.grade && !this.slope && Number.isFinite(p.z[0]);
    const e = d?.evidence, height = !this.slope && !this.pitch;
    const showConfidence = height && L.confidence && e;
    const showRug = height && L.rug && d;
    const strips = (showConfidence ? 1 : 0) + (showRug ? 1 : 0) + (showGradeStrip ? 1 : 0);
    const stripsH = strips * (STRIP_H + STRIP_GAP);
    const pl = { x: LEFT, y: TOP, w: Math.max(40, W - LEFT - RIGHT), h: Math.max(40, H - TOP - AXIS_H - stripsH - 4) };
    this.plot = pl;
    const { v0, v1 } = this.view, span = v1 - v0;
    const i0 = Math.max(0, Math.floor((v0 - this.s0) / ds) - 1), i1 = Math.min(p.z.length - 1, Math.ceil((v1 - this.s0) / ds) + 1);
    const step = Math.max(1, Math.floor((i1 - i0) / (pl.w * 2)));
    // y range: the final profile and the comparison in view
    const rotation = this.pitch ? e?.pitch : undefined;
    const values = this.slope ? p.grade : p.z;
    const extra = this.extra.filter(({key}) => L[key]);
    const ref = !this.pitch && L.reference && p.reference ? (this.slope ? p.reference.grade : p.reference.z) : null;
    let lo = this.slope ? 0 : Infinity, hi = this.slope ? 0 : -Infinity;
    const include = (v: number | null | undefined) => {
      if (v != null && Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    };
    for (let i = i0; i <= i1; i++) {
      if (rotation) {
        include(rotation.expected[i]); include(rotation.road[i]); include(rotation.far[i]);
        continue;
      }
      for (const line of extra) include(line.values[i]);
      if (height && e?.samples && (L.accepted || L.rejected)) {
        const center = e.lidar?.[i];
        for (const v of e.samples[i]) if (v != null && (center != null && Math.abs(center - v) <= .8 ? L.accepted : L.rejected)) include(v);
      }
      if (this.overlay) include(this.overlay.saved[i]);
      if (L.final || this.overlay) include(values[i]);
      include(ref?.[i]);
      if (height && L.p13 && d) include(d.z_p13[i]);
    }
    if (!Number.isFinite(lo)) {
      for (let i = i0; i <= i1; i++) include(values[i]);
      if (!Number.isFinite(lo)) {
        c.fillStyle = muted; c.textAlign = "center"; c.font = "13px system-ui";
        c.fillText("Keine GPX-Vergleichshöhen in diesem Abschnitt", W / 2, H / 2);
        return;
      }
    }
    const minRange = this.slope ? 4 : 12;
    if (hi - lo < minRange) { const m = (hi + lo) / 2; lo = m - minRange / 2; hi = m + minRange / 2; }
    const padY = (hi - lo) * 0.08; lo -= padY; hi += padY;
    const Y = (z: number) => pl.y + pl.h - ((z - lo) / (hi - lo)) * pl.h;
    this.heightAt = y => hi - ((y-this.canvas.getBoundingClientRect().top-pl.y)/pl.h)*(hi-lo);
    const X = (s: number) => pl.x + ((s - v0) / span) * pl.w;

    // bands: tunnels / bridges and void-filled Copernicus pixels
    c.save(); c.beginPath(); c.rect(pl.x, pl.y, pl.w, pl.h); c.clip();
    const band = (arr: number[], col: string, a: number) => {
      c.fillStyle = rgba(col, a);
      let start = -1;
      for (let i = i0; i <= i1 + 1; i++) {
        const on = i <= i1 && !!arr[i];
        if (on && start < 0) start = i;
        if (!on && start >= 0) { const xa = X(this.s0 + (start - 0.5) * ds), xb = X(this.s0 + (i - 0.5) * ds); c.fillRect(xa, pl.y, Math.max(1.5, xb - xa), pl.h); start = -1; }
      }
    };
    if (e && L.conflict && !(this.overlay && L.compact)) {
      const unresolved = e.conflict.slice();
      for (const section of p.sections ?? []) {
        if (["auto","manual","kept"].includes(section.status)) unresolved.fill(0, section.start, section.end+1);
      }
      band(unresolved, srcColour(3), 0.16);
    }
    if (this.overlay) {
      const {left,right} = this.overlay;
      const a = X(this.s0+left*ds), b = X(this.s0+right*ds);
      c.fillStyle = rgba(token("--c-accent","#1d5fd6"), .07);
      c.fillRect(a,pl.y,b-a,pl.h);
    }
    if (d && L.filled && height) band(d.filled, token("--c-warn", "#a60"), 0.2);
    if (d && L.tunnel && height) band(d.gap, token("--c-hint", "#63d"), 0.2);
    c.restore();

    // grid and axes
    c.font = "11px " + token("--font", "system-ui, sans-serif"); c.textBaseline = "middle";
    c.lineWidth = 1; c.strokeStyle = grid; c.fillStyle = muted; c.textAlign = "right";
    for (const t of niceTicks(lo + padY, hi - padY, Math.max(3, Math.round(pl.h / 45)))) {
      const y = Math.round(Y(t)) + 0.5;
      c.strokeStyle = this.slope && t === 0 ? muted : grid;
      c.beginPath(); c.moveTo(pl.x, y); c.lineTo(pl.x + pl.w, y); c.stroke();
      c.fillText(`${de(t, t % 1 ? 1 : 0)} ${this.pitch ? "Pp." : this.slope ? "%" : "m"}`, pl.x - 6, y);
    }
    const km = span >= 6000;
    c.textAlign = "center"; c.textBaseline = "top";
    const axisY = pl.y + pl.h + stripsH + 4;
    for (const t of niceTicks(v0 / 1000, v1 / 1000, Math.max(3, Math.round(pl.w / 90)))) {
      const x = Math.round(X(t * 1000)) + 0.5;
      c.strokeStyle = grid; c.beginPath(); c.moveTo(x, pl.y); c.lineTo(x, pl.y + pl.h); c.stroke();
      c.fillText(span < 2500 ? `${de(t, 2)} km` : km ? `${de(t, t % 1 ? 1 : 0)} km` : `${de(t, 1)} km`, x, axisY + 2);
    }
    c.strokeStyle = muted; c.strokeRect(pl.x + 0.5, pl.y + 0.5, pl.w - 1, pl.h - 1);

    c.save(); c.beginPath(); c.rect(pl.x, pl.y, pl.w, pl.h); c.clip();
    const curve = (series: (number | null)[], colour: string, width: number, dash: number[]) => {
      c.beginPath();
      let pen = false;
      for (let i = i0; i <= i1; i++) {
        const v = series[i];
        if (v === null || !Number.isFinite(v)) { pen = false; continue; }
        if (pen && (i - i0) % step && i !== i1 && Number.isFinite(series[i + 1])) continue;
        const x = X(this.s0 + i * ds), y = Y(v);
        if (pen) c.lineTo(x, y); else c.moveTo(x, y);
        pen = true;
      }
      c.lineJoin = "round"; c.lineWidth = width; c.strokeStyle = colour; c.setLineDash(dash); c.stroke(); c.setLineDash([]);
    };
    if (rotation) {
      curve(rotation.expected, text, 2, []);
      curve(rotation.road, srcColour(2), 1.5, []);
      curve(rotation.far, srcColour(0), 1.5, [5, 3]);
    }
    if (height && d && L.p13) curve(d.z_p13, muted, 1.4, [6, 4]);
    if (this.overlay) curve(this.overlay.saved, muted, 2, [6,4]);
    if ((L.final || this.overlay) && !this.pitch) curve(values, this.overlay ? token("--c-accent","#1d5fd6") : text, this.overlay ? 2.8 : 2.2, []);
    for (const {key, values: series} of extra) curve(series, srcColour(evidenceColours[key]), 1.9, [5, 3]);
    if (height && e?.samples && (L.accepted || L.rejected)) {
      const hit = srcColour(2), miss = srcColour(3);
      for (let i = i0; i <= i1; i += step) {
        const center = e.lidar?.[i];
        for (const v of e.samples[i]) {
          if (v == null) continue;
          const accepted = center != null && Math.abs(center - v) <= .8;
          if (!(accepted ? L.accepted : L.rejected)) continue;
          c.fillStyle = accepted ? hit : miss;
          c.fillRect(X(this.s0 + i * ds) - 1.5, Y(v) - 1.5, 3, 3);
        }
      }
    }
    // raw samples per source: the opacity is the weight the estimator gave the sample
    if (height && d) {
      for (const s of d.sources) {
        if (s.name === "it_mase_dtm" || !L.src[s.name]) continue;
        c.fillStyle = srcColour(s.colour);
        const pxPer = (pl.w * ds) / span, dot = pxPer < 1.5 ? 2 : pxPer < 5 ? 3 : 4, dstep = Math.max(1, Math.floor((i1 - i0) / (pl.w * 3)));
        for (let i = i0; i <= i1; i += dstep) {
          const z = s.z[i];
          if (z === null || z < lo - 5 || z > hi + 5) continue;
          const w = s.w ? s.w[i] ?? 0 : 0.7;
          c.globalAlpha = 0.1 + 0.9 * w;
          c.fillRect(X(this.s0 + i * ds) - dot / 2, Y(z) - dot / 2, dot, dot);
        }
        c.globalAlpha = 1;
      }
    }
    const hint = token("--c-hint", "#6638cc");
    if (ref) curve(ref, hint, 2.2, [8, 4]);
    if (this.overlay?.marks && height) {
      const {left,right,marks} = this.overlay;
      for (const mark of [{i:left,z:p.z[left],kind:"edge"},{i:right,z:p.z[right],kind:"edge"},...marks ?? []]) {
        const x = X(this.s0+mark.i*ds), y = Y(mark.z);
        c.beginPath(); c.arc(x,y,mark.kind==="edge"?4:6,0,Math.PI*2);
        c.fillStyle = mark.kind==="excluded"?srcColour(3):mark.kind==="trusted"?srcColour(2):srcColour(0);
        c.fill(); c.strokeStyle = surface2; c.lineWidth=1.5; c.stroke();
        if (mark.kind==="excluded") {
          c.beginPath(); c.moveTo(x-3,y); c.lineTo(x+3,y); c.stroke();
        }
      }
    }
    c.restore();

    // strips: ruggedness (grey scale) and grade (four classes)
    let sy = pl.y + pl.h + STRIP_GAP;
    const label = (t: string, y: number) => { c.font = "10px " + token("--font", "system-ui, sans-serif"); c.fillStyle = muted; c.textAlign = "right"; c.textBaseline = "middle"; c.fillText(t, pl.x - 5, y + STRIP_H / 2); };
    const group = Math.max(1, Math.floor((i1 - i0) / pl.w));          // samples per pixel column when zoomed out: the steepest / roughest one counts
    const cell = (i: number) => { const xa = Math.max(pl.x, X(this.s0 + (i - 0.5) * ds)), xb = Math.min(pl.x + pl.w, X(this.s0 + (i - 0.5 + group) * ds)); return xb > xa ? [xa, xb - xa + 0.5] : null; };
    if (showConfidence) {
      const colours = [srcColour(3), srcColour(0), srcColour(2)];
      for (let i = i0; i <= i1; i += group) {
        const cl = cell(i); if (!cl) continue;
        let level = 2;
        for (let j = i; j < Math.min(i + group, p.z.length); j++) level = Math.min(level, showConfidence.confidence[j]);
        c.fillStyle = colours[level]; c.fillRect(cl[0], sy, cl[1], STRIP_H);
      }
      label("Vertr.", sy); sy += STRIP_H + STRIP_GAP;
    }
    if (showRug) {
      c.fillStyle = surface2; c.fillRect(pl.x, sy, pl.w, STRIP_H);
      const base = token("--c-text", "#111");
      for (let i = i0; i <= i1; i += group) {
        let v = -1; for (let j = i; j < Math.min(i + group, p.z.length); j++) v = Math.max(v, d.rug[j] ?? -1);
        const cl = cell(i); if (v < 0 || !cl) continue;
        c.fillStyle = rgba(base, 0.08 + 0.72 * v); c.fillRect(cl[0], sy, cl[1], STRIP_H);
      }
      label("Unruhe", sy); sy += STRIP_H + STRIP_GAP;
    }
    if (showGradeStrip) {
      const cols = GRADE_TOKENS.map((t) => token(t, "#888"));
      for (let i = i0; i <= i1; i += group) {
        let g = 0; for (let j = i; j < Math.min(i + group, p.z.length); j++) g = Math.max(g, Math.abs(p.grade[j]));
        const cl = cell(i); if (!cl) continue;
        c.fillStyle = cols[gradeClass(g)]; c.fillRect(cl[0], sy, cl[1], STRIP_H);
      }
      label("Steigung", sy); sy += STRIP_H + STRIP_GAP;
    }

    // playback cursor and hover
    const line = (s: number, col: string, w: number, dash: number[]) => {
      const x = Math.round(X(s)) + 0.5;
      if (x < pl.x || x > pl.x + pl.w) return;
      c.beginPath(); c.setLineDash(dash); c.lineWidth = w; c.strokeStyle = col; c.moveTo(x, pl.y); c.lineTo(x, pl.y + pl.h + stripsH); c.stroke(); c.setLineDash([]);
    };
    if (this.cursor !== null) {
      line(this.cursor, token("--c-accent", "#2563eb"), 2, []);
      if (this.cursor >= v0 && this.cursor <= v1) { c.fillStyle = token("--c-accent", "#2563eb"); const x = X(this.cursor); c.beginPath(); c.moveTo(x - 5, pl.y); c.lineTo(x + 5, pl.y); c.lineTo(x, pl.y + 7); c.closePath(); c.fill(); }
    }
    if (this.hover !== null) {
      line(this.hover, text, 1, [3, 3]);
      const i = this.index(this.hover), x = X(this.s0 + i * ds);
      const mark = (v: number, colour: string) => {
        if (x < pl.x || x > pl.x + pl.w || !Number.isFinite(v)) return;
        c.beginPath(); c.arc(x, Y(v), 4, 0, Math.PI * 2);
        c.fillStyle = token("--c-surface", "#fff"); c.fill(); c.lineWidth = 2; c.strokeStyle = colour; c.stroke();
      };
      if (L.final && !this.pitch) mark(values[i], text);
      if (ref) mark(ref[i], hint);
    }
  }
}

/** the legend entries of the sources (colour dot, name) */
export function sourceLegend(s: DiagSource): { colour: string; title: string } { return { colour: srcColour(s.colour), title: s.title }; }
