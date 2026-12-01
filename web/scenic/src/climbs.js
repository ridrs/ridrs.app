// SPDX-License-Identifier: AGPL-3.0-or-later
// Climbs of the YouTube routes (ridrs_app ADR 0133, migrations/0012_climbs.sql). Only the admin's button computes them
// (src/admin.js computeClimbs) and only the editor's approval makes them public; the ride catalog and /api/videos/<id> just read
// them. Heights that changed since make them outdated: they are no longer public, and nothing recomputes them by itself.
// The formula is the app's own (ADR 0070); wrangler bundles the TypeScript, node strips its types in the tests.
import { categoriseClimbs } from '../../../packages/ride/src/climbs.ts';
import { kmAlong, pointAt } from '../site/lib/route-sync.js';

/** m between two heights the climbs are computed from; m within which a summit is still the same one. */
const SPACING = 100;
const SAME_SUMMIT_M = 300;

/**
 * Heights along a profile [[km, ele], …], evenly spaced by about {@link SPACING} m from its start to its very end (a full last
 * step: the formula takes every step as equally long), to 0.1 m as in the catalog tool: whole metres would distort the gradients.
 */
export function profile100(profile) {
  const end = profile.at(-1)[0], steps = Math.max(1, Math.round((end * 1000) / SPACING));
  let i = 0;
  const elevations = Array.from({ length: steps + 1 }, (_, k) => {
    const km = (end * k) / steps;
    while (i < profile.length - 2 && profile[i + 1][0] < km) i += 1;
    const [a, b] = [profile[i], profile[i + 1]];
    const share = b[0] > a[0] ? Math.min(1, Math.max(0, (km - a[0]) / (b[0] - a[0]))) : 0;
    return Math.round((a[1] + (b[1] - a[1]) * share) * 10) / 10;
  });
  return { spacing: (end * 1000) / steps, elevations };
}

/**
 * The categorised climbs of a video's heights (`el`: elevationOf in src/elevation.js), with the summit's position on `line`
 * [[lon, lat], …], the line the heights run along (null: no position). The line may measure a little differently: it is scaled.
 */
export function climbsOf(el, line) {
  if (!el || !(el.profile.at(-1)[0] > 0)) return [];
  const km = el.profile.at(-1)[0], cum = line?.length > 1 ? kmAlong(line) : null;
  return categoriseClimbs(profile100(el.profile)).map((c) => {
    const [lon, lat] = cum ? pointAt(line, cum, (c.end / 1000 / km) * cum.at(-1)) : [null, null];
    const deg = (x) => (x == null ? null : Math.round(x * 1e6) / 1e6);
    return { ...c, start: Math.round(c.start), end: Math.round(c.end), lat: deg(lat), lon: deg(lon) };
  });
}

/** Which heights `el` are: the synced track by its hash, the route by its profile and length, whatever import wrote them. */
export async function climbSource(el, { sync, route }) {
  if (el.from === 'track') return `track:${sync.hash}`;
  const profile = typeof route.profile === 'string' ? route.profile : JSON.stringify(route.profile);
  const sha = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${route.distance_km}|${profile}`));
  return `route:${[...new Uint8Array(sha)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * New climbs with the approved names of the old ones: each takes that of the nearest old summit within {@link SAME_SUMMIT_M},
 * also a deliberately missing one. Never by order, which shifts as soon as a climb is added. A pass climbed twice names both.
 */
export function keepNames(climbs, old) {
  const named = old.filter((o) => o.name_status === 'approved' && o.lat != null);
  return climbs.map((c) => {
    if (c.lat == null) return c;
    const [nearest] = named.map((o) => ({ o, m: kmAlong([[c.lon, c.lat], [o.lon, o.lat]])[1] * 1000 }))
      .filter(({ m }) => m <= SAME_SUMMIT_M).sort((a, b) => a.m - b.m);
    if (!nearest) return c;
    const { name, name_source, name_status, osm_ref } = nearest.o;
    return { ...c, name, name_source, name_status, osm_ref };
  });
}

const fromRow = (r) => ({ category: r.category, start: r.start_m, end: r.end_m, gain: r.gain_m, grade: r.grade, summit: r.summit_m,
  lat: r.lat, lon: r.lon, name: r.name, name_source: r.name_source, name_status: r.name_status, osm_ref: r.osm_ref });

const fromSet = (s, climbs) => ({ source: s.source_hash, status: s.status, computed_at: s.computed_at, approved_by: s.approved_by,
  approved_at: s.approved_at, climbs: climbs.map(fromRow) });

/** The state of every computed video, for the export; two queries, however many videos there are. */
export async function allClimbs(env) {
  const [s, c] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM climb_set ORDER BY video_id'),
    env.DB.prepare('SELECT * FROM climb ORDER BY video_id, seq'),
  ]);
  const by = Map.groupBy(c.results, (r) => r.video_id);
  return s.results.map((r) => ({ video_id: r.video_id, ...fromSet(r, by.get(r.video_id) ?? []) }));
}

/** A climb as the public gets it: the form of ride_package.climbs, its name only once approved. */
const publicClimb = (r) => ({ category: r.category, start: r.start_m, end: r.end_m, gain: r.gain_m, grade: r.grade, summit: r.summit_m,
  ...(r.name && r.name_status === 'approved' ? { name: r.name } : {}) });

/** The approved climbs by video ({source, climbs, osm}), of one video or of all; {@link currentClimbs} says whether they are public. */
export async function approvedClimbs(env, id = null) {
  const { results } = await env.DB.prepare(`SELECT s.source_hash, c.* FROM climb_set s JOIN climb c ON c.video_id = s.video_id
    WHERE s.status = 'approved' AND (?1 IS NULL OR s.video_id = ?1) ORDER BY c.video_id, c.seq`).bind(id).all();
  const out = new Map();
  for (const r of results) {
    if (!out.has(r.video_id)) out.set(r.video_id, { source: r.source_hash, climbs: [], osm: false });
    const set = out.get(r.video_id), climb = publicClimb(r);
    set.climbs.push(climb);
    if (climb.name && r.name_source === 'osm') set.osm = true; // its names need the credit of OpenStreetMap
  }
  return out;
}

/** A video's approved climbs if they belong to its current heights, else none. */
export async function currentClimbs(approved, el, from) {
  return approved && el && approved.source === (await climbSource(el, from)) ? approved.climbs : [];
}

/** edit_log handler (src/admin.js `change`): all climbs of a video with their state, or null when never computed. */
export const climbsHandler = {
  async get(env, id) {
    const [s, c] = await env.DB.batch([
      env.DB.prepare('SELECT * FROM climb_set WHERE video_id = ?1').bind(id),
      env.DB.prepare('SELECT * FROM climb WHERE video_id = ?1 ORDER BY seq').bind(id),
    ]);
    return s.results[0] ? fromSet(s.results[0], c.results) : null;
  },
  set(env, id, field, v) {
    const out = [env.DB.prepare('DELETE FROM climb WHERE video_id = ?1').bind(id), env.DB.prepare('DELETE FROM climb_set WHERE video_id = ?1').bind(id)];
    if (!v) return out;
    out.push(env.DB.prepare('INSERT INTO climb_set (video_id, source_hash, status, computed_at, approved_by, approved_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(id, v.source, v.status, v.computed_at, v.approved_by ?? null, v.approved_at ?? null));
    v.climbs.forEach((c, i) => out.push(env.DB.prepare(`INSERT INTO climb (video_id, seq, category, start_m, end_m, gain_m, grade, summit_m,
        lat, lon, name, name_source, name_status, osm_ref) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)`)
      .bind(id, i + 1, c.category, c.start, c.end, c.gain, c.grade, c.summit, c.lat ?? null, c.lon ?? null,
        c.name ?? null, c.name_source ?? null, c.name_status ?? null, c.osm_ref ?? null)));
    return out;
  },
};
