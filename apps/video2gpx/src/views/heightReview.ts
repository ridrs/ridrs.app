// SPDX-License-Identifier: AGPL-3.0-or-later
import { E, chartSeries, saveDecision } from "../elevation";
import type { ElevationChart } from "../elevationChart";
import { Draft, automaticPreview, type Line, preview, lineText, statusText, type Decision, needsReview, type Section } from "../elevationEditor";
import { de } from "../elevationStats";
import { el } from "../util";
import { btn } from "../ui/components";

export class HeightReview {
  readonly el = el("section", { class:"height-review stack-s", hidden:true, "aria-label":"Konflikt lösen" });
  section?: Section;
  private advanced = false;
  private automatic: ReturnType<typeof automaticPreview> = null;
  private choice: Decision["kind"] | "saved" = "saved";
  private draft?: Draft;
  private station = 0;
  private busy = false;
  private message = "";
  private readonly note = el("span", { class:"small", role:"status" });
  private readonly apply = btn("Übernehmen", () => void this.save(this.choice), {kind:"primary",size:"sm"});
  constructor(private chart: ElevationChart, private slope: ElevationChart, private advance: () => void) {}

  open(s?: Section) {
    this.section = s;
    this.advanced = false;
    this.automatic = null;
    this.choice = "saved";
    this.message = "";
    this.draft = undefined;
    this.el.hidden = !s;
    this.chart.overlay = this.slope.overlay = null;
    if (s) {
      this.station = Math.floor((s.left+s.right)/2);
      this.render();
    }
    this.draw();
  }

  private select(i: number) {
    const s = this.section!;
    if (i <= s.left || i >= s.right) return;
    this.station = i;
    this.message = "";
    this.render();
    this.draw();
  }

  private point(z: number, kind: "anchor" | "trusted" | "excluded" | "remove", source?:string) {
    if (!Number.isFinite(z) || this.busy) return;
    this.draft!.point(this.station-this.section!.left,z,kind,source);
    this.select(this.station);
  }

  compareAlternative() {
    const s = this.section;
    if (s && needsReview(s) && s.alternative && !this.busy)
      this.change(s.alternative);
  }

  solve() {
    const base=chartSeries();
    if (!base || !this.section || this.busy) return;
    const proposal=automaticPreview(base,this.section);
    if (!proposal) return;
    this.advanced=false;
    this.change(proposal.kind,proposal);
  }

  private change(kind: typeof this.choice, proposal: ReturnType<typeof automaticPreview> = null) {
    this.automatic = proposal;
    this.choice = kind;
    this.message = "";
    if (kind === "manual" && !this.draft) {
      const s = this.section!;
      this.draft = new Draft(s.lines[0].z, s.draft);
    }
    this.render();
    this.draw();
  }

  draw(temporary?: Draft) {
    const base = chartSeries(), s = this.section;
    if (!base || !s || !base.sections?.includes(s)) {
      this.chart.setData(base,E.diag);
      this.slope.setData(base,E.diag);
      return;
    }
    const {left,right} = s;
    const manual = this.choice==="manual";
    const draft = temporary ?? this.draft;
    const patch = manual ? draft!.values() : s.lines.find(c => c.kind===this.choice)?.z;
    const view = this.automatic?.view ?? (patch ? preview(base,left,patch) : base);
    const steep = patch?.some((h,i) => i>0 && Math.abs(h-patch[i-1]) > .900001);
    this.apply.disabled = this.busy || !!steep || !patch || this.choice==="original";
    this.note.textContent = this.busy ? "Profil wird gespeichert …" : this.message ||
      (steep ? "Zu steil. Zwischen zwei Punkten sind höchstens 18 % erlaubt." :
       "");
    this.note.hidden = !this.note.textContent;
    const edit = manual && !this.busy ? {
      marks: draft!.state.points.map(p => ({...p, i:p.i+left})),
      select: (i: number) => this.select(i),
      move: (i: number,z: number,commit: boolean) => {
        if (i<=left || i>=right) return;
        if (commit) { this.station=i; this.point(z,"anchor"); }
        else {
          const temp = new Draft(s.lines[0].z,this.draft!.state);
          temp.point(i-left,z,"anchor");
          this.draw(temp);
        }
      },
    } : {};
    const comparing = !!patch && !(this.automatic && this.choice==="original");
    const context = {left,right,savedZ:base.z,savedGrade:base.grade};
    this.chart.overlay = comparing ? { ...context,saved:base.z,...edit } : null;
    this.slope.overlay = comparing ? { ...context,saved:base.grade } : null;
    this.chart.setData(view,E.diag);
    this.slope.setData(view,E.diag);
  }

  private async save(kind: typeof this.choice) {
    const section = this.section, revision = E.profile?.revision, project = E.project;
    if (!section || !revision || kind==="saved" || this.busy || !E.profile?.sections?.includes(section)) return;
    const edit: Decision = { key:section.key,revision,kind };
    if (kind==="manual") {
      edit.z = this.draft!.values();
      edit.draft = this.draft!.state;
    }
    let advance = false;
    this.busy = true;
    this.render();
    this.draw();
    try {
      await saveDecision(edit);
      advance = project===E.project && needsReview(section) && !this.section &&
        !!E.profile?.sections?.some(s=>s.key===section.key && (s.status==="manual" || s.status==="kept"));
      if (project===E.project && this.section?.key === section.key)
        this.message = kind==="reset" ? "Entscheidung zurückgesetzt" : "Im Projekt gespeichert";
    } catch (e) {
      if (project===E.project) this.message = String(e);
    } finally {
      this.busy = false;
      if (advance) this.advance();
      if (this.section) { this.render(); this.draw(); }
    }
  }

  private controls(s: Section) {
    const draft = this.draft!, i = this.station, local = i-s.left;
    const marks = draft.state.points.filter(p=>p.i===local);
    const mark = marks.find(p=>p.kind!=="excluded") ?? marks[0];
    const station = el("input",{type:"number",min:s.left+1,max:s.right-1,value:i,"aria-label":"Rasterpunkt",
      onchange:() => { if (Number.isInteger(station.valueAsNumber)) this.select(station.valueAsNumber); }});
    const height = el("input",{type:"number",step:.1,value:mark?.z ?? draft.values()[local],"aria-label":"Ankerhöhe in Metern"});
    const mode = el("select",{"aria-label":"Interpolation"},
      el("option",{value:"linear"},"Linear"),el("option",{value:"smooth"},"Stetige Steigung"));
    mode.value=draft.state.mode;
    mode.onchange=() => { draft.mode(mode.value==="linear"?"linear":"smooth"); this.select(i); };
    const stationRow = el("div",{class:"row wrap small"},
      el("label",{}, "Rasterpunkt ",station), el("span",{class:"tnum"},"km "+de((E.profile!.s0+i*E.profile!.ds)/1000,3)),
      el("label",{},"Höhe (m) ",height),
      btn("Anker setzen",()=>this.point(height.valueAsNumber,"anchor"),{size:"sm"}),
      btn("Entfernen",()=>this.point(0,"remove"),{size:"sm",disabled:!mark}), mode,
      btn("Rückgängig",()=>{ draft.undo(); this.select(i); },{size:"sm",disabled:!draft.canUndo}));
    const d = E.diag;
    const samples = el("select",{"aria-label":"Messpunkt auswählen"});
    function add(label:string,z:number|null|undefined) {
      if (z==null || !Number.isFinite(z)) return;
      const use = marks.find(m=>m.source===label)?.kind;
      const tag = use==="trusted" ? " · verlässlich" : use==="excluded" ? " · ausgeschlossen" : "";
      const option = el("option",{value:String(z),selected:mark?.source===label},label+" · "+de(z,1)+" m"+tag);
      option.dataset.source = label;
      samples.append(option);
    }
    d?.evidence?.samples?.[i].forEach((z,k)=>add("LiDAR "+(k+1),z));
    for (const src of d?.sources ?? []) add(src.title,src.z[i]);
    return el("div",{class:"stack-s"},
      el("p",{class:"small muted"},"Doppelklick setzt einen Anker, Ziehen ändert die Höhe. Einfacher Klick wählt einen Rasterpunkt. Die beiden Enden bleiben fest."),
      stationRow,
      el("div",{class:"row wrap small"}, samples.options.length>0 ? samples : "Kein Messpunkt an dieser Stelle",
        btn("Verlässlich",()=>this.point(Number(samples.value),"trusted",samples.selectedOptions[0].dataset.source),{size:"sm",disabled:!samples.options.length}),
        btn("Ausschließen",()=>this.point(Number(samples.value),"excluded",samples.selectedOptions[0].dataset.source),{size:"sm",disabled:!samples.options.length}),
        mark && el("strong",{},({trusted:"Verlässlich",excluded:"Ausgeschlossen",anchor:"Anker"})[mark.kind]+" · "+de(mark.z,1)+" m")));
  }

  private render() {
    const s = this.section!;
    const pending = needsReview(s);
    const auto = this.automatic;
    const active = this.choice!=="saved";
    const keep = this.choice==="original";
    const reason = {
      cross: "LiDAR-Querprofile bestätigen die korrigierte Steigung zwischen den beiden Anschlüssen.",
      stable: "Die Steigung passt bereits. Ein Höhenversatz allein ist kein Grund für eine Änderung.",
      coverage: "Es fehlen verlässliche Messpunkte für einen durchgehenden Verlauf.",
      structure: "Hier können sich Straßen auf verschiedenen Ebenen kreuzen.",
      mismatch: "Die Höhenunterschiede passen nicht zu den Anschlüssen.",
      uncertain: "Keine andere Linie passt deutlich besser zu den Messungen.",
      pitch: "Die Videoneigung widerspricht der vorgeschlagenen Änderung.",
      relative: "Die Steigung folgt den LiDAR-Messungen. Beide Anschlusshöhen bleiben fest.",
    };
    const comparing = pending && !!s.alternative && this.choice===s.alternative;
    const action = s.status==="proposed" ? "für die Korrektur" : "für das bisherige Profil";
    const title = comparing ? lineText[s.alternative!]+" prüfen · Konfidenz "+s.decisionConfidence+"/100 "+action
      : auto ? keep ? "Empfehlung · Profil beibehalten" : "Vorschau · Korrigiertes Profil"
      : active ? keep ? "Vorschau · Original" : "Vorschau · "+lineText[this.choice as Line["kind"]]
      : pending ? "Konflikt lösen" : statusText[s.status];
    const hint = comparing ? (s.reason==="relative" ? "Die LiDAR-Korrektur ist nicht ausreichend abgesichert." : reason[s.reason ?? "uncertain"])+" Unterschied bis "+
      de(s.heightDelta!,1)+" m und "+de(s.gradeDelta!,1)+" Prozentpunkte."
      : auto || (s.status==="unchanged" && !active) ? reason[s.reason ?? "uncertain"]
      : active ? "Die Vorschau ändert den Export erst nach dem Speichern."
      : pending && s.alternative ? "Vergleiche die Alternative oder behalte den bisherigen Verlauf."
      : pending ? "Die automatische Lösung zeigt zuerst eine Vorschau." : "Aktiv · "+lineText[s.selected];
    const summary = el("div",{class:"stack-xs"},
      el("h3",{},title), el("span",{class:"small muted"},hint));
    const actions = el("div",{class:"row wrap"});
    if (!active && pending) actions.append(s.alternative
      ? btn("Alternative vergleichen",()=>this.compareAlternative(),{kind:"primary",size:"sm"})
      : btn("Automatisch lösen",()=>this.solve(),{kind:"primary",size:"sm"}));
    if (comparing) {
      actions.append(btn("Original behalten",()=>void this.save("original"),{size:"sm"}),
        btn("Alternative übernehmen",()=>void this.save(this.choice),{size:"sm",disabled:this.busy}),
        btn("Vorschau schließen",()=>{ this.advanced=false; this.change("saved"); },{size:"sm",kind:"ghost"}));
    } else if (active) {
      actions.append(keep ? btn("Original behalten",()=>void this.save("original"),{kind:"primary",size:"sm"}) : this.apply,
        btn("Vorschau schließen",()=>{ this.advanced=false; this.change("saved"); },{size:"sm"}));
    }
    if (!active && (s.status==="manual" || s.status==="kept"))
      actions.append(btn("Entscheidung zurücksetzen",()=>void this.save("reset"),{size:"sm"}));
    actions.append(btn(this.advanced ? "Optionen schließen" : "Weitere Optionen",()=>{
      this.advanced=!this.advanced;
      if (!this.advanced && this.choice==="manual") this.change("saved");
      else { this.render(); this.draw(); }
    },{size:"sm",kind:"ghost",attrs:{"aria-expanded":String(this.advanced)}}));
    const body = el("fieldset",{class:"stack-s",disabled:this.busy},
      el("div",{class:"row wrap between"},summary,actions));
    if (active && !(keep && auto)) {
      const row = el("div",{class:"row wrap small review-key"},
        el("span",{class:"row"},el("i",{class:"elev-sw line dash"}),"Bisher"),
        el("span",{class:"row"},el("i",{class:"elev-sw line thick",style:"border-color:var(--c-accent)"}),"Vorschau"));
      const base = chartSeries();
      if (auto && base) {
        const {peak:i,view} = auto;
        row.append(el("span",{class:"tnum"},"Größte Höhenänderung bei km "+de((base.s0+base.ds*i)/1000,3)+
          " · "+de(base.z[i],1)+" → "+de(view.z[i],1)+" m"));
      }
      body.append(row);
    }
    if (this.advanced) {
      const choices = el("div",{class:"review-choices",role:"group","aria-label":"Höhenverlauf wählen"});
      const option = (kind:Line["kind"],score?:number) => {
        choices.append(el("button",{type:"button",class:"review-choice","aria-pressed":String(this.choice===kind),
          onclick:()=>{this.change(kind); this.el.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({preventScroll:true});}},
          kind==="manual"?"Manuell bearbeiten":lineText[kind],score==null?null:el("strong",{class:"tnum"},String(score))));
      };
      for (const c of [...s.lines].sort((a,b)=>b.score-a.score)) option(c.kind,c.score);
      if (s.right-s.left>=2) option("manual");
      const counts=s.coverage,total=s.right-s.left+1;
      body.append(el("div",{class:"small muted"},"Übereinstimmung in Punkten von 100"+
        (counts ? " · LiDAR "+counts.lidar+"/"+total+" · Video "+counts.video+"/"+total+" Rasterpunkte" : "")),choices);
      if (this.choice==="manual") body.append(this.controls(s));
    }
    body.append(this.note);
    this.el.replaceChildren(body);
  }
}
