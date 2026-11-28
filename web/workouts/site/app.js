// SPDX-License-Identifier: AGPL-3.0-or-later
// ridrs Workouts: the workout overview and workout pages (generator.js), the Tabata video list and
// the video page (player, recipe picker, timeline, overlay).
// URLs: `./` or `#f=<focus>` (overview), `#w=<workout>&d=<seconds>` (workout), `#format` (template format), `#tabata` (video list),
// `#v=<youtubeId>&r=<recipe>` (video); FTP in localStorage.
import { DEFAULT_FTP, fittingRecipes, recipeById, resolveWorkout, stepIndexAt, roundCount, overlayEvents, eventAt } from './lib/recipes.js';
import { ytPlayer } from './yt.js';
import { initI18n, mountLangMenu, t, translateDom } from './i18n.js';
import { mountGenerator } from './generator.js';
import { mountFormatPage } from './format-page.js';

await initI18n();
translateDom();
mountLangMenu(document.getElementById('lang'));

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const LABEL = new Proxy({}, { get: (_, k) => t(`phase.${String(k)}`) });
const recipeName = (r) => t(`recipe.${r.id}.name`);
const recipeNote = (r) => t(`recipe.${r.id}.note`);

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

let ftp = Number(store.get('workouts.ftp')) || DEFAULT_FTP;
let catalog = null;
let view = null; // the open video page: { destroy, refresh }
let gen = null; // the generator of the home page
let formatPage = null; // the format page

// The FTP fields (workout page, video page) share one value.
const ftpInputs = [...document.querySelectorAll('.ftp-input')];
for (const input of ftpInputs) {
  input.value = ftp;
  input.addEventListener('change', () => {
    const v = Math.round(Number(input.value));
    if (v >= 80 && v <= 600) { ftp = v; store.set('workouts.ftp', String(v)); view?.refresh(); gen?.refresh(); formatPage?.refresh(); }
    for (const other of ftpInputs) other.value = ftp;
  });
}

const hashParams = () => new URLSearchParams(location.hash.slice(1));

// ---- List ----
function renderList() {
  const q = $('q').value.trim().toLowerCase();
  const sort = $('sort').value;
  let rows = catalog.videos.filter((v) => !q || v.song.toLowerCase().includes(q));
  if (sort === 'bpm') rows = [...rows].sort((a, b) => (a.bpm ?? 0) - (b.bpm ?? 0));
  if (sort === '-bpm') rows = [...rows].sort((a, b) => (b.bpm ?? 0) - (a.bpm ?? 0));
  $('count').textContent = t('list.count', { n: rows.length, total: catalog.videos.length });
  $('cards').innerHTML = rows.map(card).join('');
}
const card = (v) => `<li><a class="card" href="#v=${v.id}">
    <span class="spark" aria-hidden="true">${'<i></i><s></s>'.repeat(v.rounds - 1)}<i></i></span>
    <b>${esc(v.song)}</b>
    <span class="chips"><span>${v.rounds} × ${v.workSec}/${v.restSec}</span>${v.bpm ? `<span>${esc(t('video.bpm', { n: v.bpm }))}</span>` : ''}<span>${fmt(v.durationSec)}</span></span>
  </a></li>`;
$('q').addEventListener('input', renderList);
$('sort').addEventListener('change', renderList);

// ---- Video page ----
async function openVideo(id, recipeId) {
  const res = await fetch(`v/${encodeURIComponent(id)}.json`);
  if (!res.ok) { location.hash = ''; return; }
  const v = await res.json();
  const fits = fittingRecipes(v.pattern);
  let recipe = fits.find((r) => r.id === recipeId) ?? fits[0] ?? recipeById(recipeId);
  const events = overlayEvents(v.countdowns, { intervals: v.intervals, textEvents: v.textEvents });
  const end = v.durationSec;
  let steps = [], yt = null, raf = 0, startAt = 0, alive = true;

  $('v-title').textContent = v.song;
  $('v-meta').textContent = t('video.meta', { rounds: v.rounds, work: Math.round(v.pattern.workSec), rest: Math.round(v.pattern.restSec) })
    + (v.bpm ? ` · ${t('video.bpm', { n: v.bpm })}` : '') + ` · ${fmt(end)}`;
  $('v-note').textContent = v.confidence < 0.9
    ? t('video.note_low', { n: Math.round(v.confidence * 100) })
    : t('video.note_ok');
  document.title = `${v.song} – ridrs Workouts`;

  // Player: two-click consent, as on Scenic.
  const slot = $('slot');
  slot.innerHTML = `<div class="consent">
    <p>${esc(t('video.consent'))} (<a href="/scenic/datenschutz.html" target="_blank">${esc(t('video.privacy'))}</a>)</p>
    <button type="button" class="btn">${esc(t('video.load'))}</button>
    <a href="https://www.youtube.com/watch?v=${esc(v.id)}" target="_blank" rel="noopener">${esc(t('video.watch'))}</a></div>`;
  slot.querySelector('button').addEventListener('click', () => {
    const host = document.createElement('div');
    slot.replaceChildren(host);
    yt = ytPlayer(host, { videoId: v.id, start: startAt });
    yt.ready.catch(() => { slot.innerHTML = `<div class="consent"><p>${esc(t('video.failed'))}</p></div>`; });
  });
  const time = () => (yt ? yt.time() : startAt);

  // Recipes
  const renderRecipes = () => {
    $('recipes').innerHTML = fits.map((r) => {
      const w = resolveWorkout([{ type: 'work' }, { type: 'recovery' }], r, ftp);
      return `<button type="button" role="radio" aria-checked="${r.id === recipe.id}" data-id="${r.id}" title="${esc(recipeNote(r))}">
        <b>${esc(recipeName(r))}</b><span>${Math.round(r.work * 100)} % / ${Math.round(r.recovery * 100)} %</span><span class="w">${w[0].watts} W / ${w[1].watts} W</span><small>${esc(recipeNote(r))}</small></button>`;
    }).join('');
  };
  $('recipes').onclick = (e) => {
    const b = e.target.closest('button[data-id]');
    if (!b) return;
    recipe = recipeById(b.dataset.id);
    history.replaceState(null, '', `#v=${v.id}&r=${recipe.id}`);
    refresh();
  };

  // Timeline: one bar per interval, height = % FTP, a playhead; click or arrow keys seek.
  const tl = $('timeline');
  const renderTimeline = () => {
    const max = Math.max(...steps.map((s) => s.pct), 1);
    tl.innerHTML = steps.map((s, i) => `<div class="bar t-${s.type}" data-i="${i}"
        style="left:${(s.startSec / end) * 100}%;width:${((s.endSec - s.startSec) / end) * 100}%;height:${(s.pct / max) * 100}%"
        title="${LABEL[s.type]}${s.round ? ` ${s.round}` : ''} · ${fmt(s.startSec)}–${fmt(s.endSec)} · ${Math.round(s.pct * 100)} % · ${s.watts} W"></div>`).join('')
      + events.filter((e) => e.kind !== 'count').map((e) => `<i class="tick" style="left:${(e.startSec / end) * 100}%"></i>`).join('')
      + '<div class="playhead" id="playhead"></div>';
  };
  const seek = (s) => { s = Math.min(Math.max(0, s), end); startAt = s; yt?.seek(s); };
  tl.onclick = (e) => { const r = tl.getBoundingClientRect(); seek(((e.clientX - r.left) / r.width) * end); };
  tl.onkeydown = (e) => {
    const i = stepIndexAt(steps, time());
    if (e.key === 'ArrowRight') { seek(steps[Math.min(i + 1, steps.length - 1)]?.startSec ?? 0); e.preventDefault(); }
    if (e.key === 'ArrowLeft') { seek(steps[Math.max(i - 1, 0)]?.startSec ?? 0); e.preventDefault(); }
  };

  // Overlay and playhead, every frame.
  const rounds = () => roundCount(steps);
  let lastKey = '';
  const frame = () => {
    if (!alive) return;
    const s = time();
    $('playhead').style.left = `${(Math.min(s, end) / end) * 100}%`;
    const i = stepIndexAt(steps, s);
    const st = steps[i];
    const ev = eventAt(events, s);
    const inside = st && s < st.endSec;
    const key = `${i}|${ev?.text ?? ''}|${Math.ceil(inside ? st.endSec - s : 0)}|${ftp}|${recipe.id}`;
    if (key !== lastKey) {
      lastKey = key;
      const ov = $('overlay');
      ov.className = `overlay ${inside ? `o-${st.type}` : ''}`;
      $('ov-phase').textContent = inside ? LABEL[st.type] : t(i < 0 ? 'ov.ready' : 'ov.done');
      $('ov-round').textContent = inside && st.round ? t('ov.round', { n: st.round, total: rounds() }) : '';
      $('ov-watts').innerHTML = inside ? `<b>${st.watts} W</b> ${Math.round(st.pct * 100)} %` : '';
      $('ov-left').textContent = inside ? fmt(st.endSec - s) : '';
      const cue = $('ov-cue');
      cue.textContent = ev?.text ?? '';
      cue.className = `ov-cue ${ev ? `c-${ev.kind}` : ''}`;
      tl.setAttribute('aria-valuetext', `${fmt(s)} ${inside ? LABEL[st.type] : ''}`);
      tl.querySelectorAll('.bar.now').forEach((b) => b.classList.remove('now'));
      tl.querySelector(`.bar[data-i="${i}"]`)?.classList.add('now');
    }
    raf = requestAnimationFrame(frame);
  };

  function refresh() {
    steps = resolveWorkout(v.intervals, recipe, ftp);
    renderRecipes();
    renderTimeline();
    lastKey = '';
  }
  refresh();
  raf = requestAnimationFrame(frame);
  return { id: v.id, refresh, destroy() { alive = false; cancelAnimationFrame(raf); yt?.destroy(); $('slot').innerHTML = ''; } };
}

// ---- Overview and workout page (the Tabata list and video pages are not linked for now) ----
async function openHome(params) {
  gen ??= await mountGenerator({ getFtp: () => ftp });
  gen.renderOverview(params.get('f') ?? '');
}
async function openWorkout(params) {
  gen ??= await mountGenerator({ getFtp: () => ftp });
  gen.select(params.get('w'), Number(params.get('d')) || undefined);
}

// ---- Router ----
const pageOf = (p) => (p.get('v') ? 'video' : location.hash === '#tabata' ? 'list' : location.hash.startsWith('#format') ? 'format' : p.get('w') ? 'workout' : 'home');
async function route() {
  view?.destroy(); view = null;
  const p = hashParams();
  const page = pageOf(p);
  for (const m of ['home', 'workout', 'format', 'list', 'video']) $(m).hidden = m !== page;
  window.scrollTo(0, 0);
  if (page === 'video') { view = await openVideo(p.get('v'), p.get('r')); return; }
  document.title = t('meta.title');
  if (page === 'list') { catalog ??= await fetch('catalog.json').then((r) => r.json()); renderList(); return; }
  if (page === 'workout') { await openWorkout(p); return; }
  if (page === 'format') { formatPage ??= mountFormatPage({ getFtp: () => ftp }); document.title = `${t('fmt.title')} – ${t('meta.title')}`; return; }
  await openHome(p);
}
let shown = '';
addEventListener('hashchange', () => {
  const p = hashParams();
  const page = pageOf(p);
  const key = page === 'workout' ? `w=${p.get('w')}` : page === 'video' ? `v=${p.get('v')}` : page === 'home' ? `f=${p.get('f') ?? ''}` : page;
  // The workout page rewrites its own hash (duration); only a new workout or page renders again.
  if (key === shown) return;
  shown = key;
  route();
});
{
  const p = hashParams();
  const page = pageOf(p);
  shown = page === 'workout' ? `w=${p.get('w')}` : page === 'video' ? `v=${p.get('v')}` : page === 'home' ? `f=${p.get('f') ?? ''}` : page;
}
route();
