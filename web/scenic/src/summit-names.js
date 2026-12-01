// SPDX-License-Identifier: AGPL-3.0-or-later
// Names for the summits of climbs (ridrs_app ADR 0133) from OpenStreetMap (ODbL, credited on the licence page), asked through
// Overpass only when the editor presses „Namen vorschlagen“ (src/admin.js). Every name is public only once the editor approved it.
// A road's high point is mostly a pass, not a peak: the nearest peak would often be a mountain beside the road.
import { kmAlong } from '../site/lib/route-sync.js';

export const OVERPASS = 'https://overpass-api.de/api/interpreter';

/**
 * What can name a summit, the best first, and m within which it does. Calibrated on the named climbs of Van Gestel (2026-12-01):
 * right passes lie up to 173 m away, the first wrong one 388 m. A `hint` is offered but never proposed: too often it is wrong.
 */
const KINDS = [
  { kind: 'pass', radius: 300, filter: '[mountain_pass=yes]', is: (t) => t.mountain_pass === 'yes' },
  { kind: 'saddle', radius: 300, filter: '[natural=saddle]', is: (t) => t.natural === 'saddle' },
  { kind: 'peak', radius: 150, filter: '[natural=peak]', is: (t) => t.natural === 'peak' },
  { kind: 'viewpoint', radius: 500, filter: '[tourism=viewpoint]', is: (t) => t.tourism === 'viewpoint', hint: true },
  { kind: 'place', radius: 500, filter: '[place~"^(town|village|hamlet|isolated_dwelling|locality)$"]',
    is: (t) => /^(town|village|hamlet|isolated_dwelling|locality)$/.test(t.place ?? ''), hint: true },
];
/** m of height within which the road reaches a peak; m beyond which a suggestion's height is marked (ours can be wrong too). */
const PEAK_ELE_M = 30;
const ELE_OFF_M = 40;

/** The Overpass query for everything that can name one of the summits ({lat, lon}); null when none has a position. */
export function overpassQuery(climbs) {
  const parts = climbs.filter((c) => c.lat != null).flatMap((c) => KINDS
    .map((k) => `node(around:${k.radius},${c.lat.toFixed(5)},${c.lon.toFixed(5)})${k.filter}[name];`));
  return parts.length ? `[out:json][timeout:25];(${parts.join('')});out body;` : null;
}

/** The names OpenStreetMap `elements` give a climb's summit ({lat, lon, summit}), the best first; each name once. */
export function candidates(climb, elements) {
  if (climb.lat == null) return [];
  const found = [];
  for (const { type, id, lat, lon, tags = {} } of elements) {
    const rank = KINDS.findIndex((k) => k.is(tags));
    if (rank < 0 || !tags.name) continue;
    const { kind, radius, hint = false } = KINDS[rank];
    const distance = Math.round(kmAlong([[climb.lon, climb.lat], [lon, lat]])[1] * 1000);
    const height = Number.parseFloat(tags.ele), ele = Number.isFinite(height) ? Math.round(height) : null;
    if (distance > radius || (kind === 'peak' && (ele == null || Math.abs(ele - climb.summit) > PEAK_ELE_M))) continue;
    found.push({ rank, kind, hint, name: tags.name, osm_ref: `${type}/${id}`, distance, ele, ele_off: ele != null && Math.abs(ele - climb.summit) > ELE_OFF_M });
  }
  found.sort((a, b) => a.rank - b.rank || a.distance - b.distance);
  return found.filter((c, i) => found.findIndex((x) => x.name === c.name) === i).map(({ rank, ...c }) => c);
}

/**
 * The elements Overpass finds around the summits, in one request that is never repeated by itself. `fail(status, message)` throws.
 * Overpass reports a timeout as a `remark` beside the part it found: that is no answer.
 */
export async function askOverpass(climbs, fail) {
  const query = overpassQuery(climbs);
  if (!query) return [];
  const byHand = 'Später noch einmal versuchen oder die Namen von Hand eintragen.';
  const res = await fetch(OVERPASS, { method: 'POST', body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(30_000),
    headers: { 'user-agent': 'scenic-admin/1 (summit names)' } }).catch(() => null);
  // The public server answers 429 to too many requests and 502 to 504 when all its workers are busy.
  if (!res || [429, 502, 503, 504].includes(res.status)) fail(503, `OpenStreetMap (Overpass) ist gerade ausgelastet oder nicht erreichbar. ${byHand}`);
  const data = res.ok ? await res.json().catch(() => null) : null;
  if (!Array.isArray(data?.elements) || data.remark) fail(502, `OpenStreetMap (Overpass) hat nicht vollständig geantwortet. ${byHand}`);
  return data.elements;
}
