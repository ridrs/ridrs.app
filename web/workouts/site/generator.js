// SPDX-License-Identifier: AGPL-3.0-or-later
// The dynamic workouts: the overview (cards, filter by focus) and the workout page (choose a duration, get the
// resolved workout with its chart and numbers, and read what it trains, when and how often, and its recovery).
// Engine, templates and precomputed ranges live in lib/dynamic/ (study: docs/ideas/dynamic-workouts/).
import { MIN_SCORE, evaluate, resolve, simulateResolved, workoutKind } from './lib/dynamic/engine.js';
import { TEMPLATES } from './lib/dynamic/templates.js';
import { SOURCES, citedIn } from './lib/dynamic/sources.js';
import { failText, fmtMinutes, rich } from './lib/dynamic/format.js';
import { workoutOf } from './lib/template.js';
import { PowerChart, sparkSvg, zoneLegend } from './chart.js';
import { getLang, num, t } from './i18n.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export async function mountGenerator({ getFtp }) {
  const data = await fetch('lib/dynamic/results.json').then((r) => r.json());
  const R = Object.fromEntries(data.results.map((r) => [r.id, r]));
  const byId = Object.fromEntries(TEMPLATES.map((x) => [x.id, x]));
  const lang = getLang();
  const min = (s) => fmtMinutes(s, lang);
  const n1 = (x, d = 1) => num(x, { minimumFractionDigits: d, maximumFractionDigits: d });
  const watts = (p) => Math.round((p / 100) * getFtp() / 5) * 5;
  const st = { id: null, D: 0, nomRes: null, nomSim: null, res: null };
  const variant = () => byId[st.id].strategy; // the strategy of the template file

  // ── Overview: cards of all workouts, filterable by focus (the primary class) ──
  const FOCI = [...new Set(data.results.map((r) => r.nominal.primary))];
  let filter = '';
  function renderOverview(f = '') {
    filter = FOCI.includes(f) ? f : '';
    const n = (c) => data.results.filter((r) => !c || r.nominal.primary === c).length;
    $('filter').innerHTML = ['', ...FOCI].map((c) => `<button type="button" class="pill" data-f="${c}" aria-pressed="${c === filter}">${esc(c ? t(`class.${c}`) : t('overview.all'))} <small>${num(n(c))}</small></button>`).join('');
    const rows = data.results.filter((r) => !filter || r.nominal.primary === filter);
    $('overview-count').textContent = t('overview.count', { n: rows.length });
    $('wcards').innerHTML = rows.map((r) => `<li><a class="wcard" href="#w=${r.id}">
        <span class="pk-class">${esc(t(`class.${r.nominal.primary}`))}</span>
        <b>${esc(r.name)}</b>
        ${spark(byId[r.id], r.D0)}
        <span class="pk-range">${esc(t('common.range', { a: min(r.range[0]), b: min(r.range[1]) }))} · ${esc(t('overview.optimal', { o: min(r.optimal.D) }))}</span>
        <span class="pk-rec">${esc(t(`rec.${byId[r.id].recovery}`))}</span>
      </a></li>`).join('');
  }
  $('filter').onclick = (e) => {
    const b = e.target.closest('button[data-f]');
    if (!b) return;
    renderOverview(b.dataset.f);
    history.replaceState(null, '', filter ? `#f=${filter}` : location.pathname + location.search);
  };

  $('zone-legend').innerHTML = zoneLegend(t);
  const chart = new PowerChart($('chart'), $('steptip'), { t, watts });
  $('model').innerHTML = [1, 2, 3].map((i) => `<li>${rich(t(`model.p${i}`))}</li>`).join('');
  $('sources').innerHTML = Object.entries(SOURCES).map(([n, s]) => source(n, s, 'src')).join('');
  function source(n, s, prefix) {
    return `<li id="${prefix}${n}" value="${n}">${esc(s.t)}${s.u ? ` <a href="${esc(s.u)}" target="_blank" rel="noopener">↗</a>` : ''}</li>`;
  }

  /** A small profile of the original workout for the overview cards. */
  const spark = (tpl, D0) => sparkSvg(resolve(tpl, D0, {}).steps);

  // ── Selection and duration ──
  function select(id, D) {
    const r = R[id];
    if (!r) return;
    const tpl = byId[id];
    st.id = id;
    st.nomRes = resolve(tpl, r.D0, {});
    st.nomSim = simulateResolved(st.nomRes);
    st.D = Number.isFinite(D) ? clampD(D) : r.optimal.D;
    $('w-back').href = filter ? `#f=${filter}` : '#';
    document.title = `${r.name} – ${t('meta.title')}`;
    $('w-class').textContent = t(`class.${r.nominal.primary}`);
    $('w-rec').textContent = t(`rec.${tpl.recovery}`);
    $('w-name').textContent = r.name;
    const about = ['trains', 'use', 'recovery'].map((k) => [k, t(`w.${id}.${k}`)]);
    $('about').innerHTML = about.map(([k, v]) => `<h3>${esc(t(`about.${k}`))}</h3><p>${rich(v)}</p>`).join('');
    const why = t(`opt.${r.optimal.basis}`);
    $('w-sources').innerHTML = citedIn(`${why} ${about.map(([, v]) => v).join(' ')}`).map((n) => source(n, SOURCES[n], 'wsrc')).join('');
    const s = $('d-slider');
    s.min = r.grid[0]; s.max = r.grid[r.grid.length - 1]; s.step = 60;
    s.value = st.D;
    update();
  }
  const clampD = (D) => { const g = R[st.id].grid; return Math.min(g[g.length - 1], Math.max(g[0], Math.round(D))); };
  const setD = (D) => { st.D = clampD(D); $('d-slider').value = st.D; update(); };

  $('d-slider').addEventListener('input', (e) => setD(+e.target.value));
  $('d-minus').addEventListener('click', () => setD(Math.ceil(st.D / 300) * 300 - 300));
  $('d-plus').addEventListener('click', () => setD(Math.floor(st.D / 300) * 300 + 300));
  $('d-opt').addEventListener('click', () => setD(R[st.id].optimal.D));
  for (const b of document.querySelectorAll('button[data-format]')) b.addEventListener('click', () => download(b.dataset.format));

  // ── The current duration ──
  function update() {
    const r = R[st.id];
    const tpl = byId[st.id];
    const D = st.D;
    history.replaceState(null, '', `#w=${st.id}&d=${D}`);
    $('d-label').textContent = t('common.min', { n: min(D) });
    // The sources behind the optimal length, if there are any, right after it.
    const refs = citedIn(t(`opt.${r.optimal.basis}`)).map((n) => `<a class="ref" href="#src${n}">[${n}]</a>`).join('');
    $('d-range').innerHTML = esc(t('gen.range_info', { a: min(r.range[0]), b: min(r.range[1]), o: min(r.optimal.D) })) + refs;
    const res = resolve(tpl, D, variant());
    st.res = res;
    const status = (cls, text) => { $('status').hidden = !text; $('status').className = `status ${cls}`; $('status').textContent = text ?? ''; };
    if (!res) {
      status('bad', t('gen.status.none', { n: min(D) }));
      for (const id of ['chart', 'kpis']) $(id).innerHTML = '';
      return;
    }
    const sim = simulateResolved(res);
    const ev = evaluate(sim, st.nomSim, D, r.D0, workoutKind(st.nomSim.primary));
    if (ev.valid && ev.score >= MIN_SCORE) status('ok', null);
    else status('bad', ev.valid ? t('gen.status.weak') : t('gen.status.invalid', { why: ev.fails.map((f) => failText(f, t)).join('; ') }));

    chart.draw(res.steps, r.grid[r.grid.length - 1]); // the time axis of the longest selectable length
    renderKpis(sim);
  }

  function renderKpis(sim) {
    const ns = st.nomSim;
    const ftp = getFtp();
    const kp = (label, a, _b, f) => `<div class="kpi"><span>${esc(label)}</span><b>${f(a)}</b></div>`;
    const kj = (s) => (s.kj / 250) * ftp;
    const mins = (x) => t('common.min', { n: num(Math.round(x)) });
    $('kpis').innerHTML = [
      kp(t('kpi.if'), sim.IF, ns.IF, (x) => n1(x, 2)),
      kp(t('kpi.tss'), Math.round(sim.tss), Math.round(ns.tss), (x) => num(x)),
      kp(t('kpi.np'), watts(sim.np), watts(ns.np), (x) => `${num(x)} W`),
      kp(t('kpi.kj'), Math.round(kj(sim) / 10) * 10, Math.round(kj(ns) / 10) * 10, (x) => `${num(x)} kJ`),
      kp(t('kpi.key'), Math.round(sim.keyWork / 60), Math.round(ns.keyWork / 60), mins),
      // An estimate, shown only for sessions that get near VO2max at all, in whole minutes.
      ...(ns.tVo2 >= 120 ? [kp(t('kpi.vo2'), Math.round(sim.tVo2 / 60), Math.round(ns.tVo2 / 60), (x) => `≈ ${mins(x)}`)] : []),
    ].join('');
  }

  /** The workout at this duration as a file, written by the exporters of @ridrs/workout (ADR 0119). */
  async function download(format) {
    if (!st.res) return;
    const r = R[st.id];
    const E = await import('./lib/exporters.js');
    // The app's workout at this length (ADR 0174), with its cues, named for the file.
    const workout = {
      ...workoutOf(byId[st.id], st.res),
      id: `${st.id}-${Math.round(st.D / 60)}min`,
      name: `${r.name} (${min(st.D)} min)`,
      description: `${t(`w.${st.id}.trains`).replace(/\s*\[\d+\]/g, '')} ${t('gen.file_desc', { n: min(st.D) })}`,
    };
    const out = { zwo: E.exportZwo, fit: E.exportFit }[format](workout);
    if (!out.ok) return;
    const type = format === 'fit' ? 'application/vnd.ant.fit' : 'application/xml';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([out.data], { type }));
    a.download = `${workout.id}.${format}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return {
    select,
    renderOverview,
    /** FTP changed: watts in the chart and the numbers. */
    refresh() { if (st.id) update(); },
    get id() { return st.id; },
  };
}
