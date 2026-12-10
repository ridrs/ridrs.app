// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ViewClass } from '@ridrs/road-view';

/** A frame of a video and the road view through its lens. */
export interface PairResult {
  readonly distance: number;
  readonly time: number;
  readonly frame: string;
  readonly render: string;
  /** Per view class the overlap of the frame's and the view's classes (classOverlap), 0 to 1. */
  readonly overlap: Partial<Record<ViewClass, number>>;
  /** px: the median distance of the two skylines where both are. */
  readonly skylineMedian: number;
  /** The sky's overlap above the two skylines, 0 to 1. */
  readonly skyIoU: number;
  readonly renderedSkyline: readonly number[];
  readonly filmedSkyline: readonly number[];
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * The gallery of a run (brief 21, stage 1): each frame beside the road view through the video's
 * lens, both skylines drawn over the frame, and a score of 1 to 5 for how alike they are. Served
 * by `same-view serve`, which keeps the scores in `scores.json`.
 */
export function galleryHtml(
  video: string,
  lens: { fovY: number; yaw: number; pitch: number; roll: number; height: number; side: number },
  pairs: readonly PairResult[],
  width: number,
  height: number,
): string {
  const rows = pairs
    .map(
      (p, i) => `<section class="pair" data-i="${i}">
  <h2>${p.distance.toFixed(0)} m <small>video ${p.time.toFixed(1)} s · skyline ${p.skylineMedian.toFixed(1)} px · sky overlap ${(p.skyIoU * 100).toFixed(0)} %</small></h2>
  <div class="images">
    <figure><canvas width="${width}" height="${height}" data-frame="${escapeHtml(p.frame)}"></canvas><figcaption>Video, skylines: <b class="filmed">video</b> <b class="rendered">road view</b></figcaption></figure>
    <figure><img src="${escapeHtml(p.render)}" alt="Road view at ${p.distance.toFixed(0)} m"><figcaption>Road view through the lens</figcaption></figure>
  </div>
  <fieldset><legend>How alike are they? (terrain, skyline, road; ignore what the road view does not draw yet)</legend>
    ${[1, 2, 3, 4, 5].map((s) => `<label><input type="radio" name="s${i}" value="${s}"> ${s}</label>`).join(' ')}
    <input type="text" name="n${i}" placeholder="Note" size="50">
  </fieldset>
</section>`,
    )
    .join('\n');
  const skylines = JSON.stringify(pairs.map((p) => [p.filmedSkyline, p.renderedSkyline]));
  return `<!doctype html>
<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
<html lang="en"><head><meta charset="utf-8"><title>Same view: ${escapeHtml(video)}</title>
<style>
  body { font: 14px system-ui, sans-serif; margin: 16px; background: #f4f4f2; color: #222; }
  header { position: sticky; top: 0; background: #f4f4f2; padding: 8px 0; border-bottom: 1px solid #ccc; z-index: 1; }
  .pair { margin: 24px 0; }
  .images { display: flex; gap: 8px; }
  figure { margin: 0; flex: 1; }
  canvas, img { width: 100%; height: auto; display: block; }
  h2 { font-size: 16px; margin: 0 0 6px; } small { font-weight: normal; color: #555; }
  .filmed { color: #e0b000; } .rendered { color: #e03030; }
  fieldset { border: 1px solid #ccc; margin-top: 6px; }
  button { font: inherit; padding: 6px 14px; }
</style></head>
<body>
<header>
  <strong>${escapeHtml(video)}</strong> · lens ${lens.fovY.toFixed(1)}° high, turned ${lens.yaw.toFixed(2)}°, tilted ${lens.pitch.toFixed(2)}°, rolled ${lens.roll.toFixed(2)}°, ${lens.height} m high, ${lens.side} m right
  · <span id="count"></span> <button id="save">Save scores</button> <span id="saved"></span>
</header>
${rows}
<script>
const skylines = ${skylines};
for (const canvas of document.querySelectorAll('canvas[data-frame]')) {
  const i = Number(canvas.closest('.pair').dataset.i);
  const img = new Image();
  img.onload = () => {
    const g = canvas.getContext('2d');
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    const [filmed, rendered] = skylines[i];
    for (const [line, colour] of [[filmed, '#ffcc00'], [rendered, '#ff3030']]) {
      g.strokeStyle = colour; g.lineWidth = 2; g.beginPath();
      let down = false;
      line.forEach((y, x) => { if (y < 0) { down = false; return; } if (down) g.lineTo(x + 0.5, y); else g.moveTo(x + 0.5, y); down = true; });
      g.stroke();
    }
  };
  img.src = canvas.dataset.frame;
}
const pairs = [...document.querySelectorAll('.pair')];
const count = () => { document.getElementById('count').textContent = pairs.filter((p) => p.querySelector('input[type=radio]:checked')).length + ' of ' + pairs.length + ' scored'; };
document.addEventListener('change', count);
fetch('scores.json').then((r) => (r.ok ? r.json() : null)).then((saved) => {
  for (const s of saved?.scores ?? []) {
    const p = pairs[s.i]; if (!p) continue;
    if (s.score) p.querySelector('input[value="' + s.score + '"]').checked = true;
    p.querySelector('input[type=text]').value = s.note ?? '';
  }
  count();
}).catch(count);
document.getElementById('save').onclick = async () => {
  const scores = pairs.map((p, i) => ({ i, distance: ${JSON.stringify(pairs.map((p) => p.distance))}[i], score: Number(p.querySelector('input[type=radio]:checked')?.value ?? 0) || null, note: p.querySelector('input[type=text]').value }));
  const r = await fetch('scores', { method: 'POST', body: JSON.stringify({ video: ${JSON.stringify(video)}, scores }) });
  document.getElementById('saved').textContent = r.ok ? 'saved' : 'not saved: ' + r.status;
};
</script>
</body></html>
`;
}
