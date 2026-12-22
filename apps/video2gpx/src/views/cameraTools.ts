// SPDX-License-Identifier: AGPL-3.0-or-later
import { routePath } from "../app/router";
import type { DemFile, EnvCheck, ProjectApp } from "../types";
import { codeWell, disclosure, statusRow } from "../ui/components";
import { el } from "../util";

export function cameraTools(e: EnvCheck, files: DemFile[] | null | undefined, project?: ProjectApp, running = false) {
  const external = e.pipeline ? e.pipeline.mode === "python" : e.dev_mode;
  // The current CLI imports cv2, numpy and scipy before dispatching "version".
  // A package import alone (rsm.ok) doesn't exercise those imports.
  const started = e.python.ok && e.rsm.ok && e.pipeline?.version;
  const tiles = files?.filter(f => !f.source && !f.sea && f.bytes > 0).length;
  const paths: HTMLElement[] = [];
  const path = (label: string, value?: string | null) => {
    if (value) paths.push(el("div", { class: "stack-xs" },
      el("b", { class: "small" }, label), codeWell(value, { label }).el));
  };
  const python = e.python.version ? `Python-Interpreter · ${e.python.version}` : "Python-Interpreter";
  path(external ? python : "Eingebaute Berechnung", e.python.path);
  if (external && e.rsm.dir) {
    path("Pipeline-Ordner", e.rsm.dir);
    path("Vorgesehene Python-Pakete und Versionen", e.rsm.dir.replace(/\/$/, "") + "/requirements-pipeline.txt");
  }
  path("Höhendaten", e.data_dir + "/dem");
  path("Projekte und Zwischenergebnisse", e.data_dir + "/projects");
  path("Gemeinsamer Cache", e.cache_dir);
  if (project) {
    path((running ? "Laufendes Projekt · " : "Zuletzt geöffnet · ") + project.name, e.data_dir + "/projects/" + project.id);
    path("Originalvideo", project.video || project.last_run?.video);
    path(project.last_run && !running ? "Straßenkarte der letzten Berechnung" : "Straßenkarte", project.last_run?.pbf ?? project.pbf);
  }
  return el("section", { class: "panel stack" },
    el("div", { class: "stack-xs" },
      el("h2", {}, "Genaue Kamerabahn ", el("span", { class: "small muted" }, "optional")),
      el("p", {}, "OpenCV verfolgt Bildpunkte im Originalvideo. NumPy und SciPy berechnen daraus die Kamerabewegung. Dafür braucht es kein KI-Modell und keinen zusätzlichen Download.")),
    el("div", { class: "tool-rows" },
      statusRow(started ? "ok" : "warn", "OpenCV, NumPy, SciPy", started
        ? "Beim Start der Pipeline geladen" : "Laden der Bibliotheken nicht bestätigt. Bitte die Berechnung oben prüfen."),
      statusRow(files === undefined ? "run" : files === null ? "warn" : tiles ? "ok" : "off", "Höhendaten",
        files === undefined ? "werden geprüft …" : files === null ? "Bestand nicht geprüft" :
          tiles ? `${tiles} Höhenkachel${tiles === 1 ? "" : "n"} lokal · Streckenabdeckung offen` : "Keine Höhenkacheln gespeichert")),
    el("p", { class: "help" }, "Ohne vollständiges Höhenprofil verwendet die Berechnung relative Höhen. ",
      el("a", { href: routePath.maps }, "Kartendaten öffnen")),
    disclosure("Speicherorte anzeigen",
      el("p", { class: "help" }, "Lange Videos können mehrere GB freien Platz im Projektordner benötigen. Während der Berechnung liegen die Bildspuren in ",
        el("code", {}, "out/camera.pending"), ". Bitte diesen Ordner bis zum Abschluss unverändert lassen."),
      el("p", { class: "help" }, "Für Karten und Koordinaten nutzt die Pipeline außerdem osmium, Shapely und pyproj. Diese Pakete werden hier nicht einzeln geprüft."),
      ...paths));
}
