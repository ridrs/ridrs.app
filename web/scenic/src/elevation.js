// SPDX-License-Identifier: AGPL-3.0-or-later
// The heights of a video, by one rule for every consumer (ride catalog, detail API /api/videos/<id>, Incyclist package and its
// LIESMICH): the synced track's own heights `e` (video2gpx, one per sample, the finer profile) when it has them, else the
// route's profile (row `route`: Copernicus DEM, at most 200 points, or the creator's GPX). The source goes with the heights.
import { eleAt, kmAlong } from '../site/lib/route-sync.js';

/** Points of a sparkline: evenly spaced elevations from start to end. */
const SPARKLINE = 100;

/** Ups and downs smaller than this, in m, are noise of the elevation, not climbs. */
const HYSTERESIS = 3;

const RADIUS = 6371008.8;
const rad = (deg) => (deg * Math.PI) / 180;
/** m between two points [lon, lat]. */
function haversine([lon1, lat1], [lon2, lat2]) {
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * RADIUS * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * What a synced track (`{t, c, e}`, up to ten samples per video second) says of a ride: its distance in m,
 * the m climbed (ups of at least 3 m), its profile [[km, ele], …] and the s it runs; none without
 * elevations.
 */
export function trackFacts(track) {
  const { t, c, e } = track ?? {};
  if (!Array.isArray(t) || !Array.isArray(c) || !Array.isArray(e) || t.length < 2 || c.length !== t.length || e.length !== t.length) {
    return null;
  }
  let distance = 0;
  let ascent = 0;
  let low = e[0];
  const profile = [[0, e[0]]];
  for (let i = 1; i < t.length; i += 1) {
    distance += haversine(c[i - 1], c[i]);
    profile.push([distance / 1000, e[i]]);
    if (e[i] - low >= HYSTERESIS) {
      ascent += e[i] - low;
      low = e[i];
    } else if (e[i] < low) low = e[i];
  }
  return { distance: Math.round(distance), ascent: Math.round(ascent), profile, duration: t.at(-1) - t[0] };
}

/** `n` elevations evenly spaced along a profile [[km, ele], …], linearly between its points. */
export function sparklineOf(profile, n = SPARKLINE) {
  const end = profile.at(-1)[0];
  let i = 0;
  return Array.from({ length: n }, (_, k) => {
    const km = (end * k) / (n - 1);
    while (i < profile.length - 2 && profile[i + 1][0] < km) i += 1;
    const [a, b] = [profile[i], profile[i + 1] ?? profile[i]];
    const share = b[0] > a[0] ? (km - a[0]) / (b[0] - a[0]) : 0;
    return Math.round(a[1] + (b[1] - a[1]) * Math.min(1, Math.max(0, share)));
  });
}

/** Points of the detail page's elevation profile made from a synced track (the route's DEM profile has at most 200). */
const PROFILE_POINTS = 400;
/** The window of the steepest gradient, in m, as for the route's DEM profile (pov-atlas scripts/elevation.py GRADE_M). */
const GRADE_M = 200;

/**
 * The elevation block of `/api/videos/<id>` (`route.elevation`) from a synced track's own heights `e` (the video2gpx profile), in the
 * fields of the route's DEM profile: ascent and descent with the same hysteresis as {@link trackFacts}, the range, the steepest climb over
 * {@link GRADE_M} and a profile [[km, ele], …] of {@link PROFILE_POINTS} points. Null without heights.
 */
export function trackElevation(track, facts = trackFacts(track)) {
  if (!facts) return null;
  const { profile } = facts;
  let descent = 0;
  let high = profile[0][1];
  let min = Infinity;
  let max = -Infinity;
  for (const [, e] of profile) {
    min = Math.min(min, e);
    max = Math.max(max, e);
    if (high - e >= HYSTERESIS) {
      descent += high - e;
      high = e;
    } else if (e > high) high = e;
  }
  let steepest = 0;
  for (let i = 0, j = 0; i < profile.length; i += 1) {
    while (j < profile.length - 1 && (profile[j][0] - profile[i][0]) * 1000 < GRADE_M) j += 1;
    const m = (profile[j][0] - profile[i][0]) * 1000;
    if (m < GRADE_M) break;
    steepest = Math.max(steepest, ((profile[j][1] - profile[i][1]) / m) * 100);
  }
  const end = profile.at(-1)[0];
  const n = Math.min(PROFILE_POINTS, profile.length);
  const heights = sparklineOf(profile, n);
  return {
    ascent_m: facts.ascent, descent_m: Math.round(descent), min_ele_m: Math.round(min), max_ele_m: Math.round(max),
    max_gradient: Math.round(steepest * 10) / 10,
    profile: heights.map((e, k) => [Math.round(((end * k) / (n - 1)) * 1000) / 1000, e]),
    source: 'video2gpx',
  };
}

/** What each source of heights is called in the API (`source`) and credited as in the package's LIESMICH. */
const COPERNICUS = 'Copernicus DEM GLO-30 (c) DLR e.V. 2010-2014 and (c) Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA';
export const ELEVATION_CREDIT = {
  video2gpx: `Höhenprofil von video2gpx (amtliche Geländemodelle, wo vorhanden; sonst ${COPERNICUS})`,
  copernicus_glo30: COPERNICUS,
  creator_gpx: 'GPX-Datei der Urheberin oder des Urhebers',
};

const parseJson = (s) => { if (typeof s !== 'string') return s ?? null; try { return JSON.parse(s); } catch { return null; } };

/**
 * The heights of a video: from its synced track `{t, c, e}` when it has heights, else from its route row (`profile` as JSON or array,
 * `ascent_m`, `descent_m`, `min_ele_m`, `max_ele_m`, `max_gradient`, `ele_source`, `distance_km`). Null when neither has any.
 * @returns {{from: 'track'|'route', source: string, credit: string, distance_m: number, duration_s: number|null, ascent_m: number,
 *   descent_m: number|null, min_ele_m: number|null, max_ele_m: number|null, max_gradient: number|null, profile: number[][]}|null}
 *   `profile` [[km, ele], …] in full (the track's: up to ten samples per video second); `duration_s` only from a track.
 */
export function elevationOf({ track = null, route = null } = {}) {
  const facts = trackFacts(track);
  if (facts) {
    const b = trackElevation(track, facts);
    return { from: 'track', source: 'video2gpx', credit: ELEVATION_CREDIT.video2gpx, distance_m: facts.distance, duration_s: facts.duration,
      ascent_m: b.ascent_m, descent_m: b.descent_m, min_ele_m: b.min_ele_m, max_ele_m: b.max_ele_m, max_gradient: b.max_gradient, profile: facts.profile, block: b };
  }
  const profile = parseJson(route?.profile);
  if (!(profile?.length > 1)) return null;
  const source = route.ele_source ?? 'copernicus_glo30';
  return { from: 'route', source, credit: ELEVATION_CREDIT[source] ?? COPERNICUS,
    distance_m: route.distance_km > 0 ? Math.round(route.distance_km * 1000) : Math.round(profile.at(-1)[0] * 1000), duration_s: null,
    ascent_m: route.ascent_m ?? 0, descent_m: route.descent_m ?? null, min_ele_m: route.min_ele_m ?? null, max_ele_m: route.max_ele_m ?? null,
    max_gradient: route.max_gradient ?? null, profile };
}

/** `route.elevation` of `/api/videos/<id>`: the fields of the route's profile; a track's profile thinned to {@link PROFILE_POINTS}. */
export function elevationBlock(el) {
  if (!el) return null;
  if (el.from === 'track') return el.block;
  return { ascent_m: el.ascent_m, descent_m: el.descent_m, min_ele_m: el.min_ele_m, max_ele_m: el.max_ele_m, max_gradient: el.max_gradient,
    profile: el.profile, source: el.source };
}

/**
 * One height per point of `track` (the track the package is written from, perhaps resampled): the track's own `e`, else the profile
 * interpolated by km along the track, scaled to the profile's length (the track's line and the route differ a little in length).
 */
export function heightsAlong(el, track) {
  if (!el) return null;
  if (Array.isArray(track.e) && track.e.length === track.t.length) return track.e;
  const k = kmAlong(track.c);
  const scale = el.profile.at(-1)[0] / (k.at(-1) || 1);
  return k.map((x) => Math.round(eleAt(el.profile, x * scale) * 10) / 10);
}
