// SPDX-License-Identifier: AGPL-3.0-or-later
import { E, chartSeries, saveDecision } from "../elevation";
import type { ElevationChart } from "../elevationChart";
import { Draft, preview, lineText, statusText, type Decision, type Section } from "../elevationEditor";
import { de } from "../elevationStats";
import { el } from "../util";
import { btn, chip } from "../ui/components";

export class HeightReview {
  readonly el = el("section", { class:"height-review stack-s", hidden:true, "aria-label":"Konflikt lösen" });
  section?: Section;
  private choice: Decision["kind"] | "saved" = "saved";
  private draft?: Draft;
  private station = 0;
  private busy = false;
  private message = "";
  private readonly note = el("span", { class:"small", role:"status" });
  private readonly apply = btn("Übernehmen", () => void this.save(this.choice), {kind:"primary",size:"sm"});
  constructor(private chart: ElevationChart, private slope: ElevationChart) {}

  open(s?: Section) {
    this.section = s;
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

  private change(kind: typeof this.choice) {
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
    const view = patch ? preview(base,left,patch) : base;
    const steep = patch?.some((h,i) => i>0 && Math.abs(h-patch[i-1]) > .900001);
    this.apply.disabled = this.busy || !!steep || !patch || this.choice==="original";
    this.note.textContent = this.busy ? "Profil wird gespeichert …" : this.message ||
      (steep ? "Zu steil. Zwischen zwei Punkten sind höchstens 18 % erlaubt." :
       patch ? "Vorschau · Gespeichertes Profil grau gestrichelt" : "Gespeichertes Profil");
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
    this.chart.overlay = { left,right,saved:base.z,...edit };
    this.slope.overlay = { left,right,saved:base.grade };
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
    this.busy = true;
    this.render();
    this.draw();
    try {
      await saveDecision(edit);
      if (project===E.project && this.section?.key === section.key)
        this.message = kind==="reset" ? "Entscheidung zurückgesetzt" : "Im Projekt gespeichert";
    } catch (e) {
      if (project===E.project) this.message = String(e);
    } finally {
      this.busy = false;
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
    const choices = el("div",{class:"review-choices",role:"group","aria-label":"Höhenverlauf wählen"});
    const option = (kind:typeof this.choice,label:string,score?:number) => {
      const button = el("button",{type:"button",class:"review-choice","aria-pressed":String(this.choice===kind),
        onclick:()=>{this.change(kind); this.el.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({preventScroll:true});}},
        label,score==null?null:el("strong",{class:"tnum"},String(score)));
      choices.append(button);
    };
    const ranked = [...s.lines].sort((a,b)=>b.score-a.score);
    for (const c of ranked) option(c.kind,lineText[c.kind],c.score);
    if (s.right-s.left>=2) option("manual","Manuell bearbeiten");
    const counts = s.coverage;
    const total = s.right-s.left+1;
    const evidence = counts ? "LiDAR "+counts.lidar+"/"+total+" · Video "+counts.video+"/"+total+" Rasterpunkte" +
      (counts.path ? " · Verbundene Achse" : "") : "";
    const body = el("fieldset",{class:"stack-s",disabled:this.busy},
      el("div",{class:"row wrap between"},
        el("div",{class:"row wrap"},el("h3",{},"Konflikt lösen"),chip(statusText[s.status],
          ({auto:"ok",manual:"accent",open:"bad",proposed:"warn",kept:""})[s.status]),
          el("span",{class:"small"},"Aktiv · "+lineText[s.selected])),
        el("span",{class:"small muted",title:"Vergleicht Messpunkte, Video, Steigungswechsel und Anschlüsse."},"Übereinstimmung · 0 bis 100 Punkte")),
      choices,
      el("div",{class:"small muted"},evidence,
        s.status==="open" ? " · Keine eindeutige Empfehlung" :
        s.status==="proposed" ? " · Vorschlag: "+lineText[ranked[0].kind] : ""),
      this.choice==="manual" ? this.controls(s) : null,
      el("div",{class:"row wrap"}, this.apply,
        btn("Original behalten",()=>void this.save("original"),{size:"sm"}),
        btn("Vorschau schließen",()=>this.change("saved"),{size:"sm",disabled:this.choice==="saved"}),
        (s.status==="manual" || s.status==="kept") && btn("Entscheidung zurücksetzen",()=>void this.save("reset"),{size:"sm"}),
        this.note));
    this.el.replaceChildren(body);
  }
}
