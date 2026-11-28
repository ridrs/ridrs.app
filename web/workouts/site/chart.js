// SPDX-License-Identifier: AGPL-3.0-or-later
// The power chart of a resolved workout and its step details (hover, keyboard focus, click), the zone legend and the
// small profile of the overview cards. Shared by the workout page (generator.js) and the format page (format-page.js).

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Coggan power zones with sweet spot split out: key, lower and upper bound in % FTP, label. */
export const ZONES = [
  ['z1', 0, 55.5, '≤55'], ['z2', 55.5, 75.5, '56–75'], ['tempo', 75.5, 87.5, '76–87'], ['ss', 87.5, 94.5, '88–94'],
  ['thr', 94.5, 105.5, '95–105'], ['z5', 105.5, 120.5, '106–120'], ['z6', 120.5, 150.5, '121–150'], ['z7', 150.5, 1e9, '>150'],
];
export const zoneOf = (p) => ZONES.find(([, lo, hi]) => p >= lo && p < hi)[0];

/** The zone legend, all zones stacked like the power axis (highest on top). */
export const zoneLegend = (t) =>
  [...ZONES].reverse().map(([k, , , r]) => `<li><i style="background:var(--z-${k})"></i><span>${esc(t(`zone.${k}`))}<small>${r} %</small></span></li>`).join('');

/** A small profile of a workout (overview cards). */
export function sparkSvg(steps) {
  const T = steps.reduce((a, s) => a + s.d, 0);
  let x = 0;
  return `<svg class="pk-spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">${steps.map((s) => {
    const p = (s.p0 + (s.p1 ?? s.p0)) / 2;
    const h = (Math.min(p, 160) / 160) * 30;
    const out = `<rect x="${x.toFixed(2)}" y="${(30 - h).toFixed(2)}" width="${((s.d / T) * 100).toFixed(2)}" height="${h.toFixed(2)}" fill="var(--z-${zoneOf(p)})"/>`;
    x += (s.d / T) * 100;
    return out;
  }).join('')}</svg>`;
}

/** What a step is, for its details: warm-up, cool-down, recovery, interval or easy. */
function stepKind(s) {
  if (s.role === 'warmup' || s.role === 'cooldown' || s.role === 'rest') return s.role;
  return s.work || s.p0 >= 95 ? 'work' : 'easy';
}

/**
 * A power chart in `svg` with a details box `tip` (an element positioned in the svg's parent). `watts(p)` gives the
 * watts of a power in % FTP. draw() takes the steps and the length of the time axis in seconds.
 */
export class PowerChart {
  constructor(svg, tip, { t, watts }) {
    Object.assign(this, { svg, tip, t, watts, steps: [] });
    const seg = (e) => e.target.closest('.seg');
    svg.addEventListener('click', (e) => { const p = seg(e); if (p) { e.stopPropagation(); this.show(p); } });
    svg.addEventListener('keydown', (e) => {
      const p = seg(e);
      if (p && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); this.show(p); }
      if (e.key === 'Escape') this.hide();
    });
    svg.addEventListener('focusin', (e) => { const p = seg(e); if (p) this.show(p); });
    svg.addEventListener('focusout', () => this.hide());
    svg.addEventListener('mouseover', (e) => { const p = seg(e); if (p) this.show(p); });
    svg.addEventListener('mouseleave', () => this.hide());
    document.addEventListener('click', (e) => { if (!tip.hidden && !tip.contains(e.target)) this.hide(); });
  }

  draw(steps, T) {
    this.hide();
    this.steps = steps;
    const { t, watts } = this;
    const W = 1000, H = 260, top = 10, bottom = 22, left = 70;
    const x = (s) => left + (s / T) * (W - left - 24);
    const y = (p) => top + (1 - Math.min(p, 160) / 160) * (H - top - bottom);
    let out = '';
    for (const p of [55, 75, 90, 105, 120, 150]) out += `<line x1="${left}" x2="${W}" y1="${y(p)}" y2="${y(p)}" class="grid"/><text x="0" y="${y(p) + 4}">${p} % · ${watts(p)} W</text>`;
    let s0 = 0;
    steps.forEach((s, i) => {
      const p1 = s.p1 ?? s.p0;
      out += `<polygon points="${x(s0)},${y(0)} ${x(s0)},${y(s.p0)} ${x(s0 + s.d)},${y(p1)} ${x(s0 + s.d)},${y(0)}" fill="var(--z-${zoneOf((s.p0 + p1) / 2)})" class="seg" data-i="${i}" tabindex="0" role="button" aria-label="${esc(t('step.aria', { n: i + 1, m: steps.length }))}"></polygon>`;
      s0 += s.d;
    });
    const tick = T > 7200 ? 1800 : T > 3600 ? 900 : 600;
    for (let s = 0; s <= T; s += tick) out += `<text x="${x(s) - 8}" y="${H - 5}">${s / 60}′</text>`;
    this.svg.innerHTML = out;
  }

  show(poly) {
    const s = this.steps[+poly.dataset.i];
    if (!s) return;
    const { t, watts, tip } = this;
    const p1 = s.p1 ?? s.p0;
    const pw = `${s.p0}${p1 !== s.p0 ? `→${p1}` : ''} % · ${watts(s.p0)}${p1 !== s.p0 ? `→${watts(p1)}` : ''} W`;
    const lo = s.cadLo ?? s.cad;
    const hi = s.cadHi ?? s.cad;
    const cad = lo === undefined ? t('step.free') : t('step.cadence', { c: lo === hi ? lo : `${lo}–${hi}` });
    tip.innerHTML = `<b>${esc(t(`step.${stepKind(s)}`))}</b><span>${esc(pw)}</span><span>${esc(cad)}</span>`;
    this.svg.querySelectorAll('.seg.sel').forEach((p) => p.classList.remove('sel'));
    poly.classList.add('sel');
    const box = poly.getBoundingClientRect();
    const host = tip.parentElement.getBoundingClientRect();
    tip.hidden = false;
    const left = Math.min(Math.max(0, box.left - host.left + box.width / 2 - tip.offsetWidth / 2), host.width - tip.offsetWidth);
    tip.style.left = `${left}px`;
    tip.style.top = `${Math.max(0, box.top - host.top - tip.offsetHeight - 6)}px`;
  }

  hide() {
    this.tip.hidden = true;
    this.svg.querySelectorAll('.seg.sel').forEach((p) => p.classList.remove('sel'));
  }
}
