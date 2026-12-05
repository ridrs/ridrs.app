// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test test/ — the import SQL (scripts/lib/import-sql.mjs) run against the migrations in node:sqlite:
// pipeline fields are updated, everything set by hand stays ("manual fields always win").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildImportSql, MANUAL_VIDEO_COLS } from '../scripts/lib/import-sql.mjs';
import { makeD1 } from './d1-shim.mjs';
import { FTS_INSERT } from '../src/search-index.js';

const video = (id, o = {}) => ({ video_id: id, channel_id: 'UCaaaaaaaaaaaaaaaaaaaaaa', region: 'Alps', place: 'Bormio', lat: 46.5, lon: 10.4,
  position_exact: true, country: 'IT', country_name: 'Italien', footage: 'real', topics: [], tech: null, exported_at: '2026-11-18',
  localization: { level: 4, key: 'route', rules_version: 0 },
  route: { distance_km: 20, method: 'osrm_waypoints', line: [[46.5, 10.4], [46.6, 10.5]], creator_links: [], check: null,
    elevation: { ascent_m: 100, descent_m: 50, profile: [[0, 1200], [20, 1300]], source: 'copernicus_glo30' }, roads: { class_share: { primary: 1 }, surface_share: { asphalt: 1 } } },
  ...o });
// `existing`: the videos already in D1, as scripts/import.mjs reads them before it builds the SQL.
const run = (db, videos, sync = new Map(), today = '2026-11-18') => {
  const existing = db.raw.prepare('SELECT video_id, source FROM video').all().map((r) => ({ ...r }));
  const { sql } = buildImportSql({ videos, yt: new Map(), sync, existing, today, at: 'x' });
  db.raw.exec(sql.join('\n'));
};
/** Rows the import wrote (D1 bills every row written; the free plan allows 100,000 a day). */
const writes = (db, f) => { const n = () => row(db, 'SELECT total_changes() n').n; const a = n(); f(); return n() - a; };
const row = (db, sql, ...a) => db.raw.prepare(sql).get(...a);

test('import keeps manual fields, editorial fields, manual routes and localizations', () => {
  const db = makeD1();
  run(db, [video('AAAAAAAAAAA'), video('BBBBBBBBBBB'), video('CCCCCCCCCCC'), video('DDDDDDDDDDD')]);
  assert.equal(row(db, 'SELECT count(*) n FROM video').n, 4);
  // Edits as the admin makes them (src/admin.js): values plus manual_field rows.
  db.raw.exec(`
    UPDATE video SET stars = 5, editors_pick = 1, editor_note = 'Top', hidden = 1, place = 'Passo dello Stelvio', lat = 46.53, lon = 10.45, position_exact = 1
      WHERE video_id = 'AAAAAAAAAAA';
    INSERT INTO manual_field (video_id, field) VALUES ('AAAAAAAAAAA', 'place'), ('AAAAAAAAAAA', 'lat'), ('AAAAAAAAAAA', 'lon'), ('AAAAAAAAAAA', 'position_exact');
    UPDATE route SET polyline = '[[1,1],[2,2]]', method = 'manual_osrm' WHERE video_id = 'AAAAAAAAAAA';
    INSERT INTO manual_field (video_id, field) VALUES ('AAAAAAAAAAA', 'route');
    UPDATE localization SET loc_level = 2, loc_key = 'anchored', method = 'anchors_manual' WHERE video_id = 'AAAAAAAAAAA';
    INSERT INTO manual_field (video_id, field) VALUES ('AAAAAAAAAAA', 'localization');
    INSERT INTO sync_anchor (video_id, video_t_s, lon, lat, source) VALUES ('AAAAAAAAAAA', 12, 10.4, 46.5, 'manual');
    DELETE FROM route_road WHERE video_id = 'BBBBBBBBBBB'; DELETE FROM route WHERE video_id = 'BBBBBBBBBBB';
    INSERT INTO manual_field (video_id, field) VALUES ('BBBBBBBBBBB', 'route');
    UPDATE localization SET loc_level = 1, loc_key = 'verified', verified_at = '2026-11-18' WHERE video_id = 'CCCCCCCCCCC';
  `);
  // The pipeline changes place, pin, route and level of every video.
  const changed = (id) => video(id, { place: 'Neu', lat: 47, lon: 11, region: 'Italy', localization: { level: 5, key: 'route_rough', rules_version: 1 },
    route: { ...video(id).route, method: 'routed_mymaps', line: [[47, 11], [47.1, 11.1]], distance_km: 33 } });
  run(db, ['AAAAAAAAAAA', 'BBBBBBBBBBB', 'CCCCCCCCCCC', 'DDDDDDDDDDD'].map(changed));

  const a = row(db, "SELECT * FROM video WHERE video_id = 'AAAAAAAAAAA'");
  assert.equal(a.place, 'Passo dello Stelvio');
  assert.equal(a.lat, 46.53);
  assert.equal(a.lon, 10.45);
  assert.equal(a.region, 'Italy', 'region is not manual here, so the pipeline value comes through');
  assert.deepEqual([a.stars, a.editors_pick, a.editor_note, a.hidden], [5, 1, 'Top', 1]);
  assert.equal(row(db, "SELECT method FROM route WHERE video_id = 'AAAAAAAAAAA'").method, 'manual_osrm');
  assert.equal(row(db, "SELECT loc_level FROM localization WHERE video_id = 'AAAAAAAAAAA'").loc_level, 2);
  assert.equal(row(db, "SELECT count(*) n FROM sync_anchor WHERE video_id = 'AAAAAAAAAAA'").n, 1);
  // Discarded route stays discarded (no row, no road shares).
  assert.equal(row(db, "SELECT count(*) n FROM route WHERE video_id = 'BBBBBBBBBBB'").n, 0);
  assert.equal(row(db, "SELECT count(*) n FROM route_road WHERE video_id = 'BBBBBBBBBBB'").n, 0);
  // Verified stays verified.
  assert.equal(row(db, "SELECT loc_level FROM localization WHERE video_id = 'CCCCCCCCCCC'").loc_level, 1);
  // Without manual fields everything follows the pipeline.
  const d = row(db, "SELECT v.place, v.lat, r.method, l.loc_level FROM video v JOIN route r USING (video_id) JOIN localization l USING (video_id) WHERE video_id = 'DDDDDDDDDDD'");
  assert.deepEqual({ ...d }, { place: 'Neu', lat: 47, method: 'routed_mymaps', loc_level: 5 });
  assert.equal(row(db, "SELECT count(*) n FROM video_fts WHERE video_fts MATCH 'Stelvio'").n, 1);
});

test('import removes videos that left the export, including their anchors (foreign keys), but keeps the edit log', () => {
  const db = makeD1();
  run(db, [video('AAAAAAAAAAA'), video('BBBBBBBBBBB')]);
  db.raw.exec(`INSERT INTO sync_anchor VALUES ('BBBBBBBBBBB', 5, 10, 46, 'manual');
    INSERT INTO localization_log VALUES ('BBBBBBBBBBB', 'now', 4, 3, 'anchors_added');
    INSERT INTO edit_log (video_id, entity, field, who, at) VALUES ('BBBBBBBBBBB', 'anchor', '5', 'a@b', 'now');`);
  run(db, [video('AAAAAAAAAAA')]);
  assert.equal(row(db, "SELECT count(*) n FROM video WHERE video_id = 'BBBBBBBBBBB'").n, 0);
  assert.equal(row(db, 'SELECT count(*) n FROM edit_log').n, 1);
});

test('every manual video column is protected', () => {
  assert.deepEqual(MANUAL_VIDEO_COLS, ['place', 'region', 'lat', 'lon', 'position_exact', 'country', 'country_name']);
  const db = makeD1();
  run(db, [video('AAAAAAAAAAA')]);
  db.raw.exec(`UPDATE video SET region = 'X', country = 'CH', country_name = 'Schweiz' WHERE video_id = 'AAAAAAAAAAA';
    INSERT INTO manual_field (video_id, field) VALUES ('AAAAAAAAAAA', 'region'), ('AAAAAAAAAAA', 'country'), ('AAAAAAAAAAA', 'country_name');`);
  run(db, [video('AAAAAAAAAAA', { region: 'Y', country: 'AT', country_name: 'Österreich' })]);
  const a = row(db, "SELECT region, country, country_name FROM video WHERE video_id = 'AAAAAAAAAAA'");
  assert.deepEqual({ ...a }, { region: 'X', country: 'CH', country_name: 'Schweiz' });
});

test('an import of unchanged data writes nothing but its own run row, even on a later day', () => {
  const db = makeD1();
  const all = ['AAAAAAAAAAA', 'BBBBBBBBBBB', 'CCCCCCCCCCC'].map((id) => video(id, { tech: { max_height: 2160, fps: 60, codecs: ['vp9'] } }));
  run(db, all, new Map([['BBBBBBBBBBB', { method: 'video2gpx', tStart: 1, tEnd: 99, hash: 'h' }]]));
  // a manual place as the admin sets it (src/admin.js): value, manual_field row, search row
  db.raw.exec(`INSERT INTO manual_field (video_id, field) VALUES ('AAAAAAAAAAA', 'place'); UPDATE video SET place = 'Hand' WHERE video_id = 'AAAAAAAAAAA';
    DELETE FROM video_fts WHERE video_id = 'AAAAAAAAAAA'; ${FTS_INSERT} WHERE v.video_id = 'AAAAAAAAAAA';`);
  const n = writes(db, () => run(db, all, new Map([['BBBBBBBBBBB', { method: 'video2gpx', tStart: 1, tEnd: 99, hash: 'h' }]]), '2026-11-19'));
  assert.equal(n, 1, 'only the import_run row');
  assert.equal(row(db, "SELECT place FROM video WHERE video_id = 'AAAAAAAAAAA'").place, 'Hand');
});

test('an import writes only the rows that changed and keeps the search index right', () => {
  const db = makeD1();
  const all = ['AAAAAAAAAAA', 'BBBBBBBBBBB', 'CCCCCCCCCCC'].map((id) => video(id));
  const full = writes(db, () => run(db, all));
  const next = [video('AAAAAAAAAAA', { place: 'Gavia' }), all[1], video('CCCCCCCCCCC', { route: { ...all[2].route, roads: { class_share: { primary: 0.5, secondary: 0.5 }, surface_share: { asphalt: 1 } } } })];
  const n = writes(db, () => run(db, next, new Map(), '2026-11-19'));
  // video A, its search row (FTS5 writes a few internal rows), C's road shares (primary updated, secondary inserted), import_run
  assert.ok(n < full && n > 1, `${n} rows written, the first import wrote ${full}`);
  assert.equal(row(db, "SELECT count(*) n FROM video_fts WHERE video_fts MATCH 'Gavia'").n, 1);
  assert.equal(row(db, "SELECT count(*) n FROM video_fts WHERE video_fts MATCH 'Bormio'").n, 2);
  assert.equal(row(db, 'SELECT count(*) n FROM video_fts').n, 3);
  assert.equal(row(db, "SELECT updated_at FROM video WHERE video_id = 'AAAAAAAAAAA'").updated_at, '2026-11-19');
  assert.equal(row(db, "SELECT updated_at FROM video WHERE video_id = 'BBBBBBBBBBB'").updated_at, '2026-11-18');
  assert.deepEqual(db.raw.prepare("SELECT value, share FROM route_road WHERE video_id = 'CCCCCCCCCCC' AND dim = 'class' ORDER BY value").all().map((r) => ({ ...r })),
    [{ value: 'primary', share: 0.5 }, { value: 'secondary', share: 0.5 }]);
  // a road class that left the route is removed
  writes(db, () => run(db, [next[0], next[1], all[2]], new Map(), '2026-11-20'));
  assert.equal(row(db, "SELECT count(*) n FROM route_road WHERE video_id = 'CCCCCCCCCCC' AND dim = 'class'").n, 1);
});
