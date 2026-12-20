// SPDX-License-Identifier: AGPL-3.0-or-later
// One realm per world. Disposing the frame also discards its engine and WASM heap.
const host = window.frameElement?.videoWorld;
if (host) {
  window.videoWorld = host;
  const fail = reason => host.fail(String(reason));
  window.addEventListener("error", event => fail(event.message));
  window.addEventListener("unhandledrejection", event => fail(event.reason));
  const canvas = document.querySelector("canvas");
  canvas.addEventListener("webglcontextlost", () => fail("Die Grafikverbindung wurde unterbrochen."));
  if (typeof Engine === "undefined") {
    fail("Die lokale Godot-Laufzeit fehlt. Bitte die App neu bauen oder aktualisieren.");
  } else {
    start();
  }

  function start() {
    const engine = new Engine({
      canvas, executable: "runtime/world", persistentPaths: [], focusCanvas: false,
      onPrintError: text => {
        console.error(text);
        if (/^(SCRIPT ERROR|SHADER ERROR|ERROR):/.test(text)) fail(text);
      },
      onExit: () => fail("Godot wurde beendet."),
    });
    window.addEventListener("pagehide", () => engine.requestQuit(), { once: true });
    engine.startGame({ args: ["--audio-driver", "Dummy"] }).catch(fail);
  }
}
