// SPDX-License-Identifier: AGPL-3.0-or-later
// SQL of the import (scripts/import.mjs): ../export -> D1 upserts. Pure, so test/import.test.mjs can run it
// against the migrations in node:sqlite.
//
// "Manual fields always win" (CLOUDFLARE-KONZEPT.md 3.5, 4.3): the import never writes
//   - editorial fields: stars, editor_note, editors_pick, hidden (not in the upsert at all),
//   - video columns with a manual_field row (MANUAL_VIDEO_COLS: place, region, pin, country): new videos get
//     the export's values on INSERT; existing ones keep a manual column's value in the upsert,
//   - a route, localization or sync row whose video has manual_field 'route', 'localization' or 'sync'
//     (manual route, discarded route, anchors, Prüfmodus result),
//   - a localization a person verified (verified_at set).
//
// Rows written count (D1 bills every row; the free plan allows 100,000 a day): a row whose values did not change is not
// written again. Upserts update only when a compared column differs; STAMPS (dates of the run) are written along, never compared.
// No scratch tables and no rebuild of the search index: an unchanged import writes only its import_run row.
//
// Van Gestel rides (scripts/lib/vangestel.mjs, migrations/0007) come in beside the export as `rides`: each a video of its source
// with a route from the creator's GPX track, Lokalisierungsstufe 3 and its ride package. `rides: null` (no catalog folder)
// leaves their rows as they are; a list removes the rides that left it.
import { addedDate, elevation, thin } from './vangestel.mjs';
import { FTS_INSERT } from '../../src/search-index.js';

/** Video columns the admin can edit and the export also sets. */
export const MANUAL_VIDEO_COLS = ['place', 'region', 'lat', 'lon', 'position_exact', 'country', 'country_name'];

const GERMAN = new Intl.DisplayNames('de', { type: 'region' });
const germanName = (code) => { try { return code ? GERMAN.of(code) : null; } catch { return null; } };

export const q = (v) => {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'object') v = JSON.stringify(v);
  return `'${String(v).replaceAll("'", "''")}'`;
};
const notManual = (field, id = 'excluded.video_id') => `NOT EXISTS (SELECT 1 FROM manual_field m WHERE m.video_id = ${id} AND m.field = '${field}')`;
/** Columns that only date a run: written with a change, but alone no reason to write a row. */
export const STAMPS = ['updated_at', 'built_at'];
/**
 * INSERT … ON CONFLICT DO UPDATE … WHERE something changed. `keep`: columns written on INSERT only. `guard`: manual_field that
 * blocks insert and update. `manual`: columns that keep their value where a manual_field row of the same name exists.
 */
export const upsert = (table, key, row, { keep = [], guard = null, manual = [] } = {}) => {
  const cols = Object.keys(row), upd = cols.filter((c) => c !== key && !keep.includes(c));
  const own = (c) => notManual(c, `${table}.${key}`);
  const set = [...upd.map((c) => `${c}=excluded.${c}`),
    ...manual.map((c) => `${c}=CASE WHEN ${own(c)} THEN excluded.${c} ELSE ${table}.${c} END`)].join(', ');
  const diff = [...upd.filter((c) => !STAMPS.includes(c)).map((c) => `${table}.${c} IS NOT excluded.${c}`),
    ...manual.map((c) => `(${table}.${c} IS NOT excluded.${c} AND ${own(c)})`)].join(' OR ');
  const vals = cols.map((c) => q(row[c])).join(', ');
  const tail = `ON CONFLICT(${key}) DO UPDATE SET ${set} WHERE ${diff};`;
  if (!guard) return `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${vals}) ${tail}`;
  return `INSERT INTO ${table} (${cols.join(', ')}) SELECT ${vals} WHERE ${notManual(guard, q(row[key]))} ${tail}`;
};
/** The road shares of a route: changed shares updated, new ones inserted, the ones that left removed (not for a manual route). */
const roadRows = (id, roads) => {
  const rows = [['class', roads?.class_share], ['surface', roads?.surface_share]].flatMap(([dim, shares]) => Object.entries(shares ?? {}).map(([value, share]) => [dim, value, share]));
  const guard = notManual('route', q(id));
  const stay = rows.length ? ` AND (dim, value) NOT IN (VALUES ${rows.map(([d, v]) => `(${q(d)}, ${q(v)})`).join(', ')})` : '';
  return [`DELETE FROM route_road WHERE video_id = ${q(id)}${stay} AND ${guard};`,
    ...rows.map(([dim, value, share]) => `INSERT INTO route_road (video_id, dim, value, share, source) SELECT ${q(id)}, ${q(dim)}, ${q(value)}, ${q(share)}, 'valhalla_osm' WHERE ${guard}
      ON CONFLICT(video_id, dim, value) DO UPDATE SET share=excluded.share, source=excluded.source WHERE route_road.share IS NOT excluded.share OR route_road.source IS NOT excluded.source;`)];
};

/**
 * `existing`: the videos D1 holds now ([{video_id, source}], read by scripts/import.mjs), to remove the ones that left the export;
 * without it only videos of opted-out channels are removed.
 * @param {{videos: object[], yt: Map<string, object>, sync: Map<string, object>, existing?: {video_id: string, source: string}[], rides?: object[]|null, today: string, at?: string}} o
 * @returns {{sql: string[], routes: number, channels: number, countries: Map<string|null, number>}}
 */
export function buildImportSql({ videos, yt, sync, existing = [], rides = null, today, at = new Date().toISOString() }) {
  const sql = [];
  const channels = new Map();
  for (const s of yt.values()) {
    if (s.channel_id) channels.set(s.channel_id, { channel_id: s.channel_id, name: s.channel_title, country: s.channel_country, api_fetched_at: s.fetched_at });
  }
  for (const c of channels.values()) sql.push(upsert('channel', 'channel_id', c));
  // Videos the YouTube snapshot does not cover yet still reference their channel: insert a bare row, never overwrite.
  for (const id of new Set(videos.map((v) => v.channel_id).filter((id) => id && !channels.has(id)))) {
    sql.push(`INSERT INTO channel (channel_id) VALUES (${q(id)}) ON CONFLICT(channel_id) DO NOTHING;`);
  }

  let routes = 0;
  const countries = new Map();
  for (const v of videos) {
    const a = yt.get(v.video_id) || {};
    countries.set(v.country ?? null, (countries.get(v.country ?? null) ?? 0) + 1);
    sql.push(upsert('video', 'video_id', {
      video_id: v.video_id, channel_id: a.channel_id || v.channel_id,
      title: a.title, published_at: a.published_at, duration_s: a.duration_s, view_count: a.view_count, like_count: a.like_count,
      definition: a.definition, projection: a.projection, embeddable: a.embeddable, region_blocked: a.region_blocked,
      region_allowed: a.region_allowed, audio_language: a.audio_language, status: a.status, api_fetched_at: a.fetched_at,
      region: v.region, place: v.place, lat: v.lat, lon: v.lon, position_exact: v.position_exact,
      country: v.country ?? null, country_name: v.country_name ?? null,
      footage: v.footage, footage_source: v.footage_source, vehicle: v.vehicle, topics: v.topics,
      added_at: today, updated_at: today,
    }, { keep: ['added_at', ...MANUAL_VIDEO_COLS], manual: MANUAL_VIDEO_COLS })); // keep the first import date and manual columns
    if (v.tech) {
      sql.push(upsert('video_tech', 'video_id', {
        video_id: v.video_id, max_height: v.tech.max_height, max_width: v.tech.max_width, fps: v.tech.fps, hdr: v.tech.hdr,
        codecs: v.tech.codecs, bitrate_kbps: v.tech.bitrate_kbps, aspect: v.tech.aspect, source: v.tech.source, checked_at: v.tech.checked_at,
      }));
    }
    if (v.route) {
      routes++;
      sql.push(upsert('route', 'video_id', {
        video_id: v.video_id, distance_km: v.route.distance_km, method: v.route.method, polyline: v.route.line,
        gpx_path: `gpx/${v.video_id}.gpx`, creator_links: v.route.creator_links,
        check_status: v.route.check?.[0] ?? null, check_note: v.route.check?.[1] ?? null, built_at: v.exported_at,
        ascent_m: v.route.elevation?.ascent_m ?? null, descent_m: v.route.elevation?.descent_m ?? null,
        min_ele_m: v.route.elevation?.min_ele_m ?? null, max_ele_m: v.route.elevation?.max_ele_m ?? null,
        max_gradient: v.route.elevation?.max_gradient ?? null, profile: v.route.elevation?.profile ?? null,
        ele_source: v.route.elevation?.source ?? null,
        main_road_class: v.route.roads?.main_class ?? null, unpaved_share: v.route.roads?.unpaved_share ?? null,
        tunnel_km: v.route.roads?.tunnel_km ?? null, bridge_km: v.route.roads?.bridge_km ?? null,
      }, { guard: 'route' }));
      sql.push(...roadRows(v.video_id, v.route.roads));
    } else {
      sql.push(`DELETE FROM route_road WHERE video_id = ${q(v.video_id)} AND ${notManual('route', q(v.video_id))};`,
        `DELETE FROM route WHERE video_id = ${q(v.video_id)} AND ${notManual('route', q(v.video_id))};`);
    }
    // Lokalisierungsstufe (concept 2.5): an unverified video2gpx track is level 2, otherwise the export's level.
    const t = sync.get(v.video_id);
    const loc = t ? { loc_level: 2, loc_key: 'anchored', method: t.method } : { loc_level: v.localization.level, loc_key: v.localization.key, method: v.route?.method ?? (v.position_exact ? 'pin' : 'gazetteer') };
    sql.push(`INSERT INTO localization (video_id, loc_level, loc_key, method, rules_version, updated_at) VALUES (${q(v.video_id)}, ${loc.loc_level}, ${q(loc.loc_key)}, ${q(loc.method)}, ${v.localization.rules_version}, ${q(today)})
      ON CONFLICT(video_id) DO UPDATE SET loc_level=excluded.loc_level, loc_key=excluded.loc_key, method=excluded.method, rules_version=excluded.rules_version, updated_at=excluded.updated_at
      WHERE localization.verified_at IS NULL AND ${notManual('localization')}
        AND (localization.loc_level, localization.loc_key, localization.method, localization.rules_version) IS NOT (excluded.loc_level, excluded.loc_key, excluded.method, excluded.rules_version);`);
    if (t) {
      sql.push(upsert('route_sync', 'video_id', { video_id: v.video_id, method: t.method, t_start_s: t.tStart, t_end_s: t.tEnd, path: `sync/${v.video_id}.json`, hash: t.hash, built_at: today }, { guard: 'sync' }));
    }
  }

  // Van Gestel rides: their source, then per ride the video, its route, level 3 and the ride package.
  const rideRows = [];
  for (const s of new Map((rides ?? []).map((r) => [r.source.id, r.source])).values()) {
    sql.push(upsert('source', 'source_id', { source_id: s.id, name: s.name, author: s.author, url: s.url,
      license_id: s.license?.id, license_name: s.license?.name, license_url: s.license?.url }));
  }
  for (const r of rides ?? []) {
    const rt = r.route, el = elevation(rt.sparkline, rt.distance);
    const [lat, lon] = r.line[0] ?? [rt.start?.latitude, rt.start?.longitude];
    const pin = { video_id: r.id, place: rt.tour?.name ?? rt.title.split(' - ')[0], region: null, lat, lon, position_exact: 1,
      country: r.country, country_name: germanName(r.country) };
    rideRows.push(pin);
    countries.set(r.country ?? null, (countries.get(r.country ?? null) ?? 0) + 1);
    sql.push(upsert('video', 'video_id', {
      ...pin, source: r.source.id, channel_id: null, title: rt.title, published_at: addedDate(rt.added), duration_s: rt.duration,
      definition: null, projection: 'rectangular', embeddable: 0, status: null, footage: 'real', topics: [], added_at: today, updated_at: today,
    }, { keep: ['added_at', ...MANUAL_VIDEO_COLS], manual: MANUAL_VIDEO_COLS }));
    routes++;
    sql.push(upsert('route', 'video_id', {
      video_id: r.id, distance_km: Math.round(rt.distance / 100) / 10, method: 'creator_gpx', polyline: thin(r.line, 150), gpx_path: `gpx/${r.id}.gpx`,
      creator_links: [rt.page], check_status: null, check_note: null, built_at: today,
      ascent_m: rt.ascent, descent_m: el.descent, min_ele_m: rt.elevation?.min ?? null, max_ele_m: rt.elevation?.max ?? null,
      max_gradient: el.maxGradient, profile: el.profile, ele_source: 'creator_gpx',
      main_road_class: null, unpaved_share: null, tunnel_km: null, bridge_km: null,
    }, { guard: 'route' }));
    // The creator's track runs with the video (its control file maps it), but nobody checked it: level 3.
    sql.push(`INSERT INTO localization (video_id, loc_level, loc_key, method, rules_version, updated_at) VALUES (${q(r.id)}, 3, 'estimated', 'creator_gpx', 0, ${q(today)})
      ON CONFLICT(video_id) DO UPDATE SET loc_level=excluded.loc_level, loc_key=excluded.loc_key, method=excluded.method, updated_at=excluded.updated_at
      WHERE localization.verified_at IS NULL AND ${notManual('localization')}
        AND (localization.loc_level, localization.loc_key, localization.method) IS NOT (excluded.loc_level, excluded.loc_key, excluded.method);`);
    sql.push(upsert('ride_package', 'video_id', {
      video_id: r.id, page_url: rt.page, download_url: rt.download.url, download_format: rt.download.format, download_size: rt.download.size,
      download_etag: rt.download.etag ?? null, tour_name: rt.tour?.name ?? null, tour_part: rt.tour?.part ?? null, level: rt.level ?? null,
      track_type: rt.trackType ?? null, bike_type: rt.bikeType ?? null, distance_m: rt.distance, ascent_m: rt.ascent, sparkline: rt.sparkline, climbs: rt.climbs ?? [],
      thumbnail: r.thumbnail, overlay: r.overlay, package: r.package, built_at: today,
    }));
  }

  // Videos that left the export, and channels that opted out, are removed with all their pipeline rows. Without a catalog folder
  // (rides null) the rides stay. D1 limits a statement to 100 KB, so the ids go in batches.
  const inExport = new Set([...videos, ...rideRows].map((v) => v.video_id));
  const sources = rides ? ['youtube', 'vangestel'] : ['youtube'];
  const left = existing.filter((v) => sources.includes(v.source) && !inExport.has(v.video_id)).map((v) => v.video_id);
  const goneSets = ['SELECT video_id FROM video WHERE channel_id IN (SELECT channel_id FROM channel_optout)'];
  for (let i = 0; i < left.length; i += 500) goneSets.push(left.slice(i, i + 500).map(q).join(', '));
  // sync_anchor and localization_log reference video (D1 enforces foreign keys); manual_field, edit_log and the
  // other phase-4 tables keep their rows, so a video that comes back keeps its manual data.
  for (const gone of goneSets) {
    for (const t of ['video_tech', 'route_road', 'route', 'route_sync', 'localization', 'sync_anchor', 'localization_log', 'sync_track', 'ride_package', 'video']) {
      sql.push(`DELETE FROM ${t} WHERE video_id IN (${gone});`);
    }
  }

  // Search index (src/search-index.js): only the rows whose text changed or whose video left, then the videos without a row.
  sql.push(`DELETE FROM video_fts WHERE rowid IN (SELECT f.rowid FROM video_fts f LEFT JOIN video v ON v.video_id = f.video_id
    LEFT JOIN channel c ON c.channel_id = v.channel_id LEFT JOIN source s ON s.source_id = v.source
    WHERE v.video_id IS NULL OR (f.title, f.place, f.region, f.channel) IS NOT (v.title, v.place, v.region, COALESCE(c.name, s.author)));`);
  sql.push(`${FTS_INSERT} WHERE v.video_id NOT IN (SELECT video_id FROM video_fts);`);
  sql.push(`INSERT INTO import_run (at, source, videos, routes, note) VALUES (${q(at)}, 'export', ${inExport.size}, ${routes}, ${q(`${sync.size} sync tracks${rides ? `, ${rides.length} Van Gestel rides` : ''}`)});`);
  return { sql, routes, channels: channels.size, countries };
}

