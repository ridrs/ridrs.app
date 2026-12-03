// SPDX-License-Identifier: AGPL-3.0-or-later
// AI pictures in the admin's editor (ridrs_app ADR 0133, src/pictures.js): prompt, hero, check under a stand-in of the app's next
// ride box, tile cut from the hero, approval. The browser decodes and scales, the worker only passes the answer on. A draft lives
// only here until it is approved; `state` (per open video) keeps it while the editor's sections are drawn anew.
import { heroPrompt, variety } from '../lib/picture-prompt.js';

const HERO = { width: 2400, height: 1018, bytes: 700 * 1024 };
const TILE = { width: 800, height: 450, bytes: 180 * 1024 };
/** How the app crops the hero (anchored right), and the share of its width the next ride box covers. */
const VIEWS = [{ name: 'Desktop', width: 1440, height: 630, box: 0.46 }, { name: 'Schmal', width: 390, height: 420, box: 0.66 }];
const MODEL_KEY = 'scenic-admin-hero-model';
/** OpenRouter's image models without data retention (GET pictures/models), once per page; the editor's last choice stays in this browser. */
let models = null, loading = null;
const remembered = () => { try { return localStorage.getItem(MODEL_KEY); } catch { return null; } };
/** The model the hero is made with: the editor's choice when it is still offered, else the default. */
const chosen = (state) => (models?.models.some((m) => m.id === state.model) ? state.model : models?.default ?? null);
const usd = (n) => (n == null ? 'Kosten unbekannt' : `${n.toLocaleString('de-DE', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} $`);

export const newPictureState = () => ({ facts: '', scene: null, prompt: '', generated: '', draft: null, shift: 100, busy: null, model: remembered() });

export function pictureBox(state, pictures, esc) {
  if (!pictures?.configured) return `<section class="card" id="pictures"><h2>KI-Bilder</h2><p class="meta">Das Secret OPENROUTER_API_KEY ist nicht eingerichtet.</p></section>`;
  const { scene, draft, busy } = state, off = busy ? 'disabled' : '';
  return `<section class="card" id="pictures"><h2>KI-Bilder <span class="tag">heute noch ${pictures.left}</span></h2>
    <p class="meta">Der Prompt entsteht nur aus Routendaten, ohne YouTube-Thumbnail. Mit „Beide freigeben“ sind Hero und Kachel bei veröffentlichten Videos öffentlich, mit dem Hinweis „KI-generiert“: in der App (ab der Version, die den Hinweis kennt) und die Kachel auf der Website, wenn es dort kein anderes Bild gibt.</p>
    <label class="field"><span>Gesicherte Angaben (optional)</span><input type="text" id="pic-facts" maxlength="1000" value="${esc(state.facts)}" placeholder="z. B. Tunnel durch den Fels" ${off}></label>
    <p class="row"><button type="button" class="btn" id="pic-prompt" ${off}>${busy === 'prompt' ? 'Prompt wird geschrieben …' : scene ? 'Prompt neu erstellen' : 'Prompt erstellen'}</button>
      ${scene ? `<button type="button" class="btn" id="pic-vary" ${off}>Neue Variante</button>` : ''}</p>
    ${scene?.signature.length ? `<p class="meta">Wofür der Ort steht: ${esc(scene.signature.join('; '))}. Bitte prüfen, das Textmodell kann sich irren.</p>` : ''}
    ${scene?.uncertain.length ? `<p class="hint-box warn">Unsicher, nicht im Prompt: ${esc(scene.uncertain.join('; '))}</p>` : ''}
    <label class="field"><span>Prompt für den Hero (Englisch, frei bearbeitbar)</span><textarea id="pic-text" rows="10" maxlength="8000" ${off}>${esc(state.prompt)}</textarea></label>
    <label class="field"><span>Bildmodell (nur Anbieter, die keine Daten behalten)</span><select id="pic-model" ${off || (models ? '' : 'disabled')}>${models
      ? models.models.map((m) => `<option value="${esc(m.id)}" ${m.id === chosen(state) ? 'selected' : ''}>${esc(m.name)}${m.id === models.default ? ' (Standard)' : ''}</option>`).join('')
      : '<option>Modelle werden geladen …</option>'}</select></label>
    ${models?.unavailable ? '<p class="hint-box warn">Die Modellliste von OpenRouter ist nicht erreichbar: nur das Standardmodell.</p>' : ''}
    <p class="row"><button type="button" class="btn ${draft ? '' : 'btn-primary'}" id="pic-hero" ${off || (pictures.left && models ? '' : 'disabled')}>${busy === 'hero' ? 'Bild wird erzeugt, das kann über eine Minute dauern …'
      : `Hero erzeugen (${!models || chosen(state) === models.default ? 'etwa 0,06 $' : 'Kosten je nach Modell'})`}</button></p>
    ${!draft ? '' : `<div id="pic-draft">
      <p class="hint-box">Entwurf (${esc(draft.model)}, ${usd(draft.cost)}): Er liegt nur in diesem Fenster und ist beim Schließen oder Wechseln der Seite weg. Auf Ortstreue und Schriftzüge prüfen.${draft.odd ? ' <b>Das Bild ist nicht 21:9 und wurde beschnitten.</b>' : ''}</p>
      ${VIEWS.map((v, i) => `<figure class="pic"><canvas data-view="${i}" width="${v.width}" height="${v.height}" role="img" aria-label="Hero, ${v.name}, mit Next-Ride-Box"></canvas><figcaption class="meta">${v.name}, mit nachgestellter Next-Ride-Box</figcaption></figure>`).join('')}
      <figure class="pic"><canvas id="pic-tile" width="${TILE.width}" height="${TILE.height}" role="img" aria-label="Kachel"></canvas><figcaption class="meta">Kachel, Ausschnitt aus dem Hero</figcaption></figure>
      <label class="field"><span>Ausschnitt der Kachel (ganz rechts = Standard)</span><input type="range" id="pic-shift" min="0" max="100" value="${state.shift}" ${off}></label>
      <p class="row"><button type="button" class="btn btn-primary" id="pic-save" ${off}>${busy === 'save' ? 'Wird gespeichert …' : 'Beide freigeben'}</button>
        <button type="button" class="btn danger" id="pic-drop" ${off}>Entwurf verwerfen</button></p></div>`}
  </section>`;
}

/** Draws `bitmap` over the whole canvas, cropped; `x` and `y` (0 to 1) say which part stays. */
function cover(canvas, bitmap, x, y = 0.5) {
  const { width: w, height: h } = canvas, scale = Math.max(w / bitmap.width, h / bitmap.height), sw = w / scale, sh = h / scale;
  const c = canvas.getContext('2d');
  c.imageSmoothingQuality = 'high';
  c.drawImage(bitmap, (bitmap.width - sw) * x, (bitmap.height - sh) * y, sw, sh, 0, 0, w, h);
  return c;
}
function canvasOf({ width, height }, bitmap, x) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  cover(canvas, bitmap, x);
  return canvas;
}
/** A JPEG of at most `bytes` where the quality allows it (the server has the hard limit). */
async function jpeg(canvas, bytes) {
  let blob = null;
  for (const quality of [0.88, 0.8, 0.72, 0.64]) {
    blob = await new Promise((done) => { canvas.toBlob(done, 'image/jpeg', quality); });
    if (!blob) throw new Error('Das Bild lässt sich nicht als JPG speichern');
    if (blob.size <= bytes) break;
  }
  return blob;
}

function drawDraft(box, state) {
  const { hero } = state.draft;
  box.querySelectorAll('[data-view]').forEach((canvas) => {
    const { width: w, height: h, box: share } = VIEWS[+canvas.dataset.view], c = cover(canvas, hero, 1);
    c.fillStyle = 'rgba(8, 12, 20, .6)'; c.strokeStyle = 'rgba(255, 255, 255, .35)';
    c.fillRect(0, 0, w * share, h);
    c.beginPath(); c.roundRect(w * 0.03, h * 0.3, w * (share - 0.03), h * 0.55, 14); c.fill(); c.stroke();
  });
  cover(box.querySelector('#pic-tile'), hero, state.shift / 100);
}

/**
 * Wires the section. `render()` draws this section anew, `saved()` reloads the whole editor, `left(n)` takes today's remaining count,
 * `open()` says whether this video is still the open one: an answer that comes later is dropped.
 */
export function bindPictures(box, { id, state, api, toast, guard, render, saved, left, open }) {
  if (!box?.querySelector('#pic-text')) return;
  const on = (sel, fn) => { const el = box.querySelector(sel); if (el) el.onclick = guard(fn); };
  box.querySelector('#pic-facts').oninput = (e) => { state.facts = e.target.value; };
  box.querySelector('#pic-text').oninput = (e) => { state.prompt = e.target.value; };
  box.querySelector('#pic-model').onchange = (e) => {
    state.model = e.target.value;
    try { localStorage.setItem(MODEL_KEY, state.model); } catch { /* storage blocked */ }
    render();
  };
  if (!models) {
    // Drawn anew only when the list came: after a failure the section waits for the next editor, which asks again.
    loading ??= api('GET', 'pictures/models').then((m) => { models = m; }, (e) => { toast(`Bildmodelle: ${e.message}`, true); })
      .finally(() => { loading = null; });
    loading.then(() => { if (models && open()) render(); });
  }
  const work = async (kind, fn) => {
    if (state.busy) return;
    state.busy = kind; render();
    try { await fn(); } finally {
      state.busy = null;
      const me = await api('GET', 'me').catch(() => null);
      if (me) left(me.pictures.left);
      if (open()) render();
    }
  };
  const keepEdits = () => state.prompt === state.generated || confirm('Deine Änderungen am Prompt gehen dabei verloren. Weiter?');
  const write = () => { state.generated = heroPrompt(state.scene, variety()); state.prompt = state.generated; };

  on('#pic-prompt', async () => {
    if (!keepEdits()) return;
    await work('prompt', async () => {
      const r = await api('POST', `videos/${id}/pictures/prompt`, { facts: state.facts });
      state.scene = r.scene; write();
      if (open()) toast(`Prompt erstellt (${usd(r.cost)}): bitte prüfen`);
    });
  });
  on('#pic-vary', async () => { if (keepEdits()) { write(); render(); } });
  on('#pic-hero', async () => {
    if (!state.prompt.trim()) throw new Error('Zuerst einen Prompt erstellen oder schreiben');
    if (state.draft && !confirm('Der jetzige Entwurf geht dabei verloren. Neues Bild erzeugen?')) return;
    const model = chosen(state);
    await work('hero', async () => {
      const res = await fetch(`../api/admin/videos/${id}/pictures/hero`, { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ prompt: state.prompt, model }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `${res.status}`);
      const picture = data.data?.[0];
      if (!picture?.b64_json) throw new Error('Die Antwort enthält kein Bild. Der Aufruf kann trotzdem Geld gekostet haben');
      const type = /^image\/(png|jpeg|webp)$/.test(picture.media_type ?? '') ? picture.media_type : 'image/png';
      const bitmap = await createImageBitmap(await (await fetch(`data:${type};base64,${picture.b64_json}`)).blob());
      if (!open()) return bitmap.close();
      state.draft?.hero.close();
      state.shift = 100;
      state.draft = { hero: bitmap, model, call: res.headers.get('x-picture-call'), cost: data.usage?.cost ?? null,
        odd: Math.abs(bitmap.width / bitmap.height / (21 / 9) - 1) > 0.03 };
      toast('Hero erzeugt: bitte prüfen');
    });
  });
  on('#pic-drop', async () => {
    if (!confirm('Entwurf verwerfen? Er lässt sich nicht wiederherstellen.')) return;
    state.draft.hero.close(); state.draft = null; render();
  });
  on('#pic-save', async () => work('save', async () => {
    const { hero, call } = state.draft, form = new FormData();
    form.set('call', call);
    form.set('hero', await jpeg(canvasOf(HERO, hero, 1), HERO.bytes), 'hero.jpg');
    form.set('tile', await jpeg(canvasOf(TILE, hero, state.shift / 100), TILE.bytes), 'tile.jpg');
    await api('POST', `videos/${id}/pictures`, form);
    hero.close(); state.draft = null;
    if (open()) { toast('Hero und Kachel freigegeben'); await saved(); }
  }));
  if (state.draft) {
    drawDraft(box, state);
    box.querySelector('#pic-shift').oninput = (e) => { state.shift = +e.target.value; cover(box.querySelector('#pic-tile'), state.draft.hero, state.shift / 100); };
  }
}
