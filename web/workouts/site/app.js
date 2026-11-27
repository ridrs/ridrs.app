// SPDX-License-Identifier: AGPL-3.0-or-later
// ridrs Workouts: list of workout videos and the video page (player, recipe picker, timeline, overlay).
// URL: `#v=<youtubeId>&r=<recipe>`; FTP in localStorage (per viewer).
import { DEFAULT_FTP, fittingRecipes, recipeById, resolveWorkout, stepIndexAt, roundCount, overlayEvents, eventAt } from './lib/recipes.js';
import { ytPlayer } from './yt.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const LABEL = { warmup: 'Warm-up', work: 'Work', recovery: 'Recovery', cooldown: 'Cool-down' };

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

let ftp = Number(store.get('workouts.ftp')) || DEFAULT_FTP;
let catalog = null;
let view = null; // the open video page: { destroy, refresh }

$('ftp').value = ftp;
$('ftp').addEventListener('change', () => {
  const v = Math.round(Number($('ftp').value));
  if (v >= 80 && v <= 600) { ftp = v; store.set('workouts.ftp', String(v)); view?.refresh(); }
  else $('ftp').value = ftp;
});

const hashParams = () => new URLSearchParams(location.hash.slice(1));

// ---- List ----
function renderList() {
  const q = $('q').value.trim().toLowerCase();
  const sort = $('sort').value;
  let rows = catalog.videos.filter((v) => !q || v.song.toLowerCase().includes(q));
  if (sort === 'bpm') rows = [...rows].sort((a, b) => (a.bpm ?? 0) - (b.bpm ?? 0));
  if (sort === '-bpm') rows = [...rows].sort((a, b) => (b.bpm ?? 0) - (a.bpm ?? 0));
  $('count').textContent = `${rows.length} of ${catalog.videos.length} videos · all fit Classic and Norwegian Tabata`;
  $('cards').innerHTML = rows.map((v) => `<li><a class="card" href="#v=${v.id}">
    <span class="spark" aria-hidden="true">${'<i></i><s></s>'.repeat(v.rounds - 1)}<i></i></span>
    <b>${esc(v.song)}</b>
    <span class="chips"><span>${v.rounds} × ${v.workSec}/${v.restSec}</span>${v.bpm ? `<span>${v.bpm} BPM</span>` : ''}<span>${fmt(v.durationSec)}</span></span>
  </a></li>`).join('');
}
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
  $('v-meta').textContent = `${v.rounds} rounds × ${Math.round(v.pattern.workSec)} s work / ${Math.round(v.pattern.restSec)} s rest`
    + (v.bpm ? ` · ${v.bpm} BPM` : '') + ` · ${fmt(end)}`;
  $('v-note').textContent = v.confidence < 0.9
    ? `Interval detection confidence ${Math.round(v.confidence * 100)} %: the cues may be a little off.`
    : 'Intervals and countdowns were measured from the video’s own audio.';
  document.title = `${v.song} – ridrs Workouts`;

  // Player: two-click consent, as on Scenic.
  const slot = $('slot');
  slot.innerHTML = `<div class="consent">
    <p>Playing loads the YouTube player from youtube-nocookie.com; Google then receives data such as your IP address (<a href="/scenic/datenschutz.html" target="_blank">privacy</a>).</p>
    <button type="button" class="btn">Load video</button>
    <a href="https://www.youtube.com/watch?v=${esc(v.id)}" target="_blank" rel="noopener">or watch on YouTube</a></div>`;
  slot.querySelector('button').addEventListener('click', () => {
    const host = document.createElement('div');
    slot.replaceChildren(host);
    yt = ytPlayer(host, { videoId: v.id, start: startAt });
    yt.ready.catch(() => { slot.innerHTML = `<div class="consent"><p>The YouTube player could not be loaded.</p></div>`; });
  });
  const time = () => (yt ? yt.time() : startAt);

  // Recipes
  const renderRecipes = () => {
    $('recipes').innerHTML = fits.map((r) => {
      const w = resolveWorkout([{ type: 'work' }, { type: 'recovery' }], r, ftp);
      return `<button type="button" role="radio" aria-checked="${r.id === recipe.id}" data-id="${r.id}" title="${esc(r.note ?? '')}">
        <b>${esc(r.name)}</b><span>${Math.round(r.work * 100)} % / ${Math.round(r.recovery * 100)} %</span><span class="w">${w[0].watts} W / ${w[1].watts} W</span>${r.note ? `<small>${esc(r.note)}</small>` : ''}</button>`;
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
      $('ov-phase').textContent = inside ? LABEL[st.type] : (i < 0 ? 'Get ready' : 'Done');
      $('ov-round').textContent = inside && st.round ? `Round ${st.round} / ${rounds()}` : '';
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

// ---- Router ----
async function route() {
  view?.destroy(); view = null;
  const id = hashParams().get('v');
  $('list').hidden = !!id;
  $('video').hidden = !id;
  if (id) { view = await openVideo(id, hashParams().get('r')); window.scrollTo(0, 0); }
  else { document.title = 'ridrs Workouts'; catalog ??= await fetch('catalog.json').then((r) => r.json()); renderList(); }
}
addEventListener('hashchange', () => { if (hashParams().get('v') !== view?.id) route(); });
route();
