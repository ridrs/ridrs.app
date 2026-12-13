// SPDX-License-Identifier: AGPL-3.0-or-later
// The documentation page of the ridrs workout template format (#format): reference, examples that run (edit the JSON,
// the chart follows) and an editor with downloads. Every player compiles its text with the app's template format
// (@ridrs/workout, ADR 0174) and resolves it with the same resolver as the workout pages and the app.
import { nominalDuration, resolve, runVariant, simulateResolved } from './lib/dynamic/engine.js';
import { TEMPLATE_FILES, TEMPLATES } from './lib/dynamic/templates.js';
import { compileTemplate, formatTime, strategyToFile, templateWorkout, TEMPLATE_VERSION, workoutOf } from './lib/template.js';
import { fmtMinutes, rich } from './lib/dynamic/format.js';
import { PowerChart, zoneLegend } from './chart.js';
import { getLang, num, t } from './i18n.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const head = { format: 'ridrs-workout-template', version: TEMPLATE_VERSION };
const show = (o) => JSON.stringify({ ...head, ...o }, null, 2);

/** The examples of the page, from the smallest template to optional parts. */
export const EXAMPLES = [
  { key: 'example1', file: { name: 'Easy hour', blocks: [
    { type: 'warmup', time: '10m', power: '45%..65%', range: '5m..15m' },
    { type: 'endurance', time: '40m', power: '68%', range: '20m..90m' },
    { type: 'cooldown', time: '10m', power: '60%..40%', range: '5m..15m' },
  ] } },
  { key: 'example2', file: { name: 'VO2max 4×4', recovery: 3, blocks: [
    { type: 'warmup', time: '12m', power: '45%..70%', range: '8m..15m' },
    { type: 'intervals', repeat: 4, repeatRange: '3..6', steps: [{ time: '4m', power: '115%' }], rest: { time: '4m', power: '50%' } },
    { type: 'cooldown', time: '8m', power: '50%..35%', range: '5m..15m' },
  ] } },
  { key: 'example3', file: { name: 'Threshold 3×15', blocks: [
    { type: 'warmup', time: '15m', power: '50%..75%', range: '8m..20m' },
    { type: 'intervals', repeat: 3, repeatRange: '2..4', steps: [{ time: '15m', power: '98%', cadence: '85..95' }],
      rest: { time: '5m', power: '50%' }, restRange: '3m..6m', stretch: '8m..20m', adjust: { up: '5%', max: '105%' } },
    { type: 'cooldown', time: '10m', power: '50%..35%', range: '3m..15m' },
  ] } },
  { key: 'example4', file: { name: '40/20 in three sets', recovery: 3, blocks: [
    { type: 'warmup', time: '12m', power: '45%..65%', range: '8m..15m' },
    { type: 'intervals', sets: 3, setsRange: '2..4', repeat: 10, repeatRange: '8..14', steps: [{ time: '40s', power: '115%' }],
      rest: { time: '20s', power: '50%' }, setRest: { time: '5m', power: '50%' }, progression: { per: 'set', power: ['115%', '118%', '120%'] } },
    { type: 'cooldown', time: '8m', power: '50%..35%', range: '5m..15m' },
  ] } },
  { key: 'example5', file: { name: 'Sweet spot with extras', blocks: [
    { type: 'warmup', time: '10m', power: '50%..70%', range: '7m..15m' },
    { type: 'fixed', optional: true, repeat: 3, steps: [{ time: '30s', power: '110%', cadence: '105' }, { time: '1m', power: '50%' }] },
    { type: 'intervals', repeat: 3, repeatRange: '2..4', steps: [{ time: '12m', power: '90%' }], rest: { time: '4m', power: '55%' },
      stretch: '8m..15m', adjust: { up: '3%', max: '94%' } },
    { type: 'endurance', time: '20m', power: '68%', range: '10m..40m', optional: true },
    { type: 'cooldown', time: '5m', power: '55%..40%', range: '3m..10m' },
  ] } },
  { key: 'example6', file: { name: 'Sweet spot, your way', strategy: { core: 0.5, intensity: 1, prefer: 'balanced', rests: 'scaled', optional: 'normal' }, blocks: [
    { type: 'warmup', time: '10m', power: '50%..75%', range: '7m..15m' },
    { type: 'intervals', repeat: 3, repeatRange: '2..5', steps: [{ time: '12m', power: '90%' }], rest: { time: '4m', power: '55%' },
      restRange: '3m..5m', stretch: '8m..20m', adjust: { up: '4%', max: '94%' } },
    { type: 'endurance', time: '15m', power: '68%', range: '5m..30m', optional: true },
    { type: 'cooldown', time: '5m', power: '55%..40%', range: '3m..10m' },
  ] } },
];

/** One player: a JSON text area and, beside it, the length, the chart, what it trains and the problems. */
class Player {
  constructor(root, text, { getFtp, big = false }) {
    this.getFtp = getFtp;
    root.innerHTML = `<div class="player${big ? ' big' : ''}">
      <textarea class="code" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="${esc(t('fmt.code_aria'))}"></textarea>
      <div class="pview">
        <div class="pctl"><output class="plen"></output><input type="range" aria-label="${esc(t('gen.duration_aria'))}"></div>
        <p class="psum muted small"></p>
        <div class="chartrow"><svg class="chart" viewBox="0 0 1000 260" role="img" aria-label="${esc(t('gen.chart_aria'))}"></svg><div class="steptip" role="status" hidden></div></div>
        <ul class="problems"></ul>
      </div></div>`;
    this.el = (sel) => root.querySelector(sel);
    this.code = this.el('.code');
    this.slider = this.el('input[type=range]');
    this.chart = new PowerChart(this.el('svg'), this.el('.steptip'), { t, watts: (p) => Math.round(((p / 100) * this.getFtp()) / 5) * 5 });
    this.code.value = text;
    let timer = 0;
    this.code.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => this.compile(), 250); });
    this.slider.addEventListener('input', () => this.draw(+this.slider.value));
    this.compile();
  }

  set(text) { this.code.value = text; this.compile(); }

  compile() {
    const { template, errors, warnings } = compileTemplate(this.code.value);
    this.template = template;
    this.el('.problems').innerHTML = [...errors.map((p) => ['bad', p]), ...warnings.map((p) => ['note', p])]
      .map(([k, p]) => `<li class="${k}"><code>${esc(p.path || '–')}</code> ${esc(p.message)}</li>`).join('');
    this.el('.pview').classList.toggle('broken', !template);
    if (!template) { this.el('.psum').textContent = ''; return; }
    const D0 = nominalDuration(template);
    // Every 5 minutes from 5 to 6 hours: the lengths the template can be built for.
    const grid = [...new Set([D0, ...Array.from({ length: 72 }, (_, i) => (i + 1) * 300)])].sort((a, b) => a - b).filter((D) => resolve(template, D, template.strategy));
    this.D0 = D0;
    this.nom = simulateResolved(resolve(template, D0, template.strategy));
    this.range = grid.length > 1 ? runVariant(template, template.strategy, this.nom, grid).range : [D0, D0];
    this.T = grid[grid.length - 1];
    Object.assign(this.slider, { min: grid[0], max: this.T, step: 60 });
    const D = this.D >= grid[0] && this.D <= this.T ? this.D : D0;
    this.slider.value = D;
    this.draw(D);
  }

  draw(D) {
    if (!this.template) return;
    this.D = D;
    const lang = getLang();
    this.el('.plen').textContent = t('common.min', { n: fmtMinutes(D, lang) });
    const res = resolve(this.template, D, this.template.strategy);
    const [a, b] = this.range;
    const same = a < b ? t('fmt.range', { a: fmtMinutes(a, lang), b: fmtMinutes(b, lang) }) : t('fmt.norange');
    if (!res) { this.el('.psum').textContent = `${t('fmt.cannot', { n: fmtMinutes(D, lang) })} ${same}`; this.el('svg').innerHTML = ''; return; }
    this.res = res;
    const sim = simulateResolved(res);
    this.el('.psum').textContent = `${t('fmt.summary', { cls: t(`class.${sim.primary}`), if: num(sim.IF, { minimumFractionDigits: 2, maximumFractionDigits: 2 }), tss: num(Math.round(sim.tss)) })} · ${t('fmt.nominal', { n: fmtMinutes(this.D0, lang) })} · ${same}`;
    this.chart.draw(res.steps, this.T);
  }
}

export function mountFormatPage({ getFtp }) {
  const $ = (id) => document.getElementById(id);
  const ex = EXAMPLES.map((e) => ({ ...e, text: show(e.file) }));
  const fields = (rows) => `<div class="scroll"><table class="table ftable"><tbody>${rows.map(([k, d]) => `<tr><td><code>${esc(k)}</code></td><td>${rich(t(d))}</td></tr>`).join('')}</tbody></table></div>`;
  const exampleHtml = (e, i) => `<section class="fsec"><h3>${esc(t(`fmt.${e.key}.title`))}</h3><p class="prose">${rich(t(`fmt.${e.key}.text`))}</p><div id="fx${i}"></div>
    <button type="button" class="btn" data-open="${i}">${esc(t('fmt.open'))}</button></section>`;
  $('format-body').innerHTML = `
    <p class="lead">${esc(t('fmt.lead'))}</p>
    <ul class="zstack zinline">${zoneLegend(t)}</ul>
    ${ex.map(exampleHtml).join('')}
    <section class="fsec" id="format-ref"><h2>${esc(t('fmt.ref.title'))}</h2>
      <h3>${esc(t('fmt.units.title'))}</h3>
      ${fields([['"45s" "12m" "1h30m"', 'fmt.units.time'], ['"90%" "50%..75%"', 'fmt.units.power'], ['"90" "85..95"', 'fmt.units.cadence'], ['"8m..20m" "2..5"', 'fmt.units.range']])}
      <h3>${esc(t('fmt.file.title'))}</h3>
      ${fields([['format', 'fmt.f.format'], ['version', 'fmt.f.version'], ['name', 'fmt.f.name'], ['id', 'fmt.f.id'], ['description · author · license · category', 'fmt.f.meta'], ['recovery', 'fmt.f.recovery'], ['strategy', 'fmt.f.strategy'], ['blocks', 'fmt.f.blocks']])}
      <h3>warmup · cooldown · easy · endurance · finish</h3><p class="prose">${rich(t('fmt.b.flex'))}</p>
      ${fields([['time', 'fmt.b.time'], ['power', 'fmt.b.power'], ['cadence', 'fmt.b.cadence'], ['range', 'fmt.b.range'], ['optional', 'fmt.b.optional']])}
      <h3>fixed</h3><p class="prose">${rich(t('fmt.b.fixed'))}</p>
      ${fields([['steps', 'fmt.b.steps'], ['repeat', 'fmt.b.repeat'], ['optional', 'fmt.b.optional']])}
      <h3>intervals</h3><p class="prose">${rich(t('fmt.b.intervals'))}</p>
      ${fields([['steps', 'fmt.i.steps'], ['repeat · repeatRange', 'fmt.i.repeat'], ['rest · restRange · restAfterLast', 'fmt.i.rest'], ['sets · setsRange · setRest', 'fmt.i.sets'], ['stretch · stretchStep · stretchSteps', 'fmt.i.stretch'], ['progression', 'fmt.i.progression'], ['adjust', 'fmt.i.adjust']])}
      <h3 id="format-strategy">${esc(t('fmt.strategy.title'))}</h3><p class="prose">${rich(t('fmt.strategy.text'))}</p>
      ${fields([['core', 'fmt.s.core'], ['intensity', 'fmt.s.intensity'], ['prefer', 'fmt.s.prefer'], ['rests', 'fmt.s.rests'], ['optional', 'fmt.s.optional']])}
      <p class="prose">${rich(t('fmt.strategy.builtin'))}</p>
      <div class="scroll"><table class="ftable stable"><thead><tr><th>${esc(t('fmt.col.workout'))}</th>${['core', 'intensity', 'prefer', 'rests', 'optional'].map((k) => `<th><code>${k}</code></th>`).join('')}<th></th></tr></thead><tbody>
        ${TEMPLATES.map((tp, i) => { const s = strategyToFile(tp.strategy); return `<tr><td>${esc(templateWorkout(tp).name)}</td>${['core', 'intensity', 'prefer', 'rests', 'optional'].map((k) => `<td><code>${esc(s[k])}</code></td>`).join('')}<td><button type="button" class="link" data-builtin="${i}">${esc(t('fmt.open'))}</button></td></tr>`; }).join('')}
      </tbody></table></div>
      <h3>${esc(t('fmt.resolve.title'))}</h3><p class="prose">${rich(t('fmt.resolve.text'))}</p>
      <h3>${esc(t('fmt.ext.title'))}</h3><p class="prose">${rich(t('fmt.ext.text'))}</p>
    </section>
    <section class="fsec" id="format-editor"><h2>${esc(t('fmt.play.title'))}</h2>
      <div class="actions"><label class="muted small">${esc(t('fmt.play.start'))}
        <select id="fx-start">${ex.map((e, i) => `<option value="e${i}">${esc(t(`fmt.${e.key}.title`))}</option>`).join('')}
          <optgroup label="${esc(t('fmt.play.builtin'))}">${TEMPLATES.map((tp, i) => `<option value="b${i}">${esc(templateWorkout(tp).name)}</option>`).join('')}</optgroup></select></label>
        <span class="muted small">${esc(t('gen.download'))}</span>
        <button type="button" class="btn" data-dl="json">.json</button><button type="button" class="btn btn-primary" data-dl="zwo">.zwo</button><button type="button" class="btn btn-primary" data-dl="fit">.fit</button>
      </div>
      <div id="fx-editor"></div>
    </section>`;
  ex.forEach((e, i) => { ex[i].player = new Player($(`fx${i}`), e.text, { getFtp }); });
  const editor = new Player($('fx-editor'), ex[0].text, { getFtp, big: true });
  const textOf = (v) => (v[0] === 'e' ? ex[+v.slice(1)].player.code.value : `${JSON.stringify(TEMPLATE_FILES[+v.slice(1)], null, 2)}\n`);
  $('fx-start').addEventListener('change', (e) => editor.set(textOf(e.target.value)));
  $('format-body').addEventListener('click', (e) => {
    const bi = e.target.closest('button[data-builtin]');
    if (bi) {
      $('fx-start').value = `b${bi.dataset.builtin}`;
      editor.set(textOf($('fx-start').value));
      $('format-editor').scrollIntoView({ behavior: 'smooth' });
      return;
    }
    const b = e.target.closest('button[data-open]');
    if (!b) return;
    $('fx-start').value = `e${b.dataset.open}`;
    editor.set(ex[+b.dataset.open].player.code.value);
    $('format-editor').scrollIntoView({ behavior: 'smooth' });
  });
  $('format-body').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-dl]');
    if (!b) return;
    const name = editor.template?.id ?? 'workout';
    let data = editor.code.value;
    let type = 'application/json';
    if (b.dataset.dl !== 'json') {
      if (!editor.res) return;
      const E = await import('./lib/exporters.js');
      // The app's workout at this length (ADR 0174), with its cues, named for the file.
      const workout = workoutOf(editor.template, editor.res, { source: { kind: 'user' } });
      const out = (b.dataset.dl === 'zwo' ? E.exportZwo : E.exportFit)({ ...workout, id: name, name: `${workout.name} (${formatTime(editor.D)})` });
      if (!out.ok) return;
      data = out.data;
      type = b.dataset.dl === 'fit' ? 'application/vnd.ant.fit' : 'application/xml';
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type }));
    a.download = `${name}.${b.dataset.dl === 'json' ? 'workout.json' : b.dataset.dl}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  return { refresh() { for (const p of [...ex.map((e) => e.player), editor]) p.draw(p.D); } };
}
