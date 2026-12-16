// SPDX-License-Identifier: AGPL-3.0-or-later
import { gradeSeries } from "./elevationStats";
import type { ElevationSeries } from "./elevationComparison";

export const statusText = {
  unchanged: "Unverändert",
  open: "Unsicher", proposed: "Lösung vorgeschlagen", auto: "Automatisch korrigiert",
  manual: "Manuell korrigiert", kept: "Original beibehalten",
};
export const lineText = {
  relative: "LiDAR-Steigungsverlauf", original: "Original", path: "Verbundene 3D-Straßenachse", lidar: "LiDAR-Ankerlinie",
  curve: "Verbindungskurve", video: "Videoneigung", blend: "Kombination", underpass: "Unterführung",
  cross: "LiDAR-Querprofile", manual: "Eigene Ankerpunkte",
};
type Mode = "linear" | "smooth";
type Mark = { i: number; z: number; source?: string; kind: "anchor" | "trusted" | "excluded" };
type State = { mode: Mode; points: Mark[] };
export type Line = { kind: keyof typeof lineText; z: number[]; score: number };
export interface Section {
  start: number; end: number; left: number; right: number; key: string; status: keyof typeof statusText;
  coverage: { video: number; lidar: number; path: boolean };
  recommendation?: Line["kind"];
  alternative?: Line["kind"];
  decisionConfidence?: number;
  heightDelta?: number;
  gradeDelta?: number;
  reason?: "cross" | "relative" | "stable" | "coverage" | "structure" | "mismatch" | "uncertain" | "pitch";
  selected: Line["kind"]; lines: Line[]; draft?: State;
}
export interface Decision {
  key: string; revision: string; kind: Line["kind"] | "reset"; z?: number[]; draft?: State;
}

export function needsReview(s: Section) {
  return s.status === "open" || s.status === "proposed";
}

/** The pipeline decides eligibility. Never impose a route length or a queue quota here. */
export function reviewQueue(sections: Section[]) {
  return sections.filter(needsReview)
    .sort((a,b) => (a.decisionConfidence ?? 0) - (b.decisionConfidence ?? 0) || a.start - b.start);
}

export function nextOpen(sections: Section[], after: number) {
  const todo = sections.filter(needsReview);
  return (todo.find(s => s.start > after) ?? todo[0])?.start ?? null;
}

export function preview(base: ElevationSeries, left: number, patch: number[]): ElevationSeries {
  const z = base.z.slice();
  for (let j = 0; j < patch.length; j++) z[left + j] = patch[j];
  return { ...base, z, grade: gradeSeries(z, base.ds) };
}

/** A preview is never a decision. A missing candidate cannot silently select the next line. */
export function automaticPreview(base: ElevationSeries, section: Section) {
  if (section.status === "manual" || section.status === "kept" || section.status === "auto" || section.status === "unchanged") return null;
  const {left, right, recommendation} = section;
  const line = section.lines.find(c => c.kind === recommendation);
  if (!line || line.kind === "original" || line.z.length !== right-left+1)
    return {kind:"original" as const, view:base, peak:left};
  const view = preview(base,left,line.z);
  const change = (i: number) => Math.abs(view.z[i]-base.z[i]);
  let peak = left;
  for (let i=left+1; i<=right; i++) if (change(i)>change(peak)) peak=i;
  return {kind:line.kind, view, peak};
}

// Endpoints stay fixed. Interior Hermite tangents use the harmonic mean of
// adjacent gradients, with a horizontal tangent at every local extremum.
export class Draft {
  readonly base: number[];
  state: State;
  private history: State[] = [];
  constructor(base: number[], state?: State) {
    this.base = base;
    this.state = state ?? { points: [], mode: "linear" };
  }
  get canUndo() { return this.history.length > 0; }
  undo() { this.state = this.history.pop() ?? this.state; }
  mode(mode: Mode) { this.history.push(this.state); this.state = { ...this.state, mode }; }
  point(i: number, z: number, kind: Mark["kind"] | "remove", source?: string) {
    if (!Number.isInteger(i) || i <= 0 || i >= this.base.length - 1 || !Number.isFinite(z)) return;
    this.history.push(this.state);
    const points = this.state.points.filter(p => {
      if (p.i !== i) return true;
      if (kind === "remove") return false;
      // Rejecting a different observation must not erase a trusted height at this station.
      if (kind === "excluded") return p.source !== source;
      return p.kind === "excluded" && p.source !== source;
    });
    if (kind !== "remove") points.push({ i, z: Math.round(z * 10) / 10, kind, source });
    this.state = { ...this.state, points: points.sort((a,b) => a.i - b.i) };
  }
  values() {
    const n = this.base.length - 1;
    const marks = [{i: 0, z: this.base[0]}, ...this.state.points.filter(p => p.kind !== "excluded"), {i: n, z: this.base[n]}];
    const g = marks.slice(1).map((b,j) => (b.z - marks[j].z) / (b.i - marks[j].i));
    const tangent = (j: number) => {
      const a = g[j-1] ?? g[0], b = g[j] ?? g[g.length-1];
      return a*b <= 0 ? 0 : 2*a*b/(a+b);
    };
    const z = this.base.slice();
    for (let j = 0; j < g.length; j++) {
      const a = marks[j], b = marks[j+1], h = b.i - a.i;
      for (let i = a.i + 1; i <= b.i; i++) {
        const t = (i - a.i)/h;
        const v = this.state.mode === "linear" ? a.z + t*(b.z-a.z)
          : a.z + t*t*(3-2*t)*(b.z-a.z) + h*t*(1-t)*((1-t)*tangent(j) - t*tangent(j+1));
        z[i] = Math.round(v*10)/10;
      }
    }
    return z;
  }
}
