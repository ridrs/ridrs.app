// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test test/ — climbs of YouTube routes (ADR 0133, src/climbs.js): computed only on the admin's button, public only once
// approved and while their heights are the current ones; approved names stay with their summit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { categoriseClimbs } from '../../../packages/ride/src/climbs.ts';
import { climbsOf, keepNames, profile100 } from '../src/climbs.js';
import { elevationOf } from '../src/elevation.js';
import { buildImportSql } from '../scripts/lib/import-sql.mjs';
import { makeD1 } from './d1-shim.mjs';

const ID = 'CLIMBCLIMB1', BASE = 'http://localhost:8788/scenic';
const M_PER_DEG = 111195; // of latitude on the sphere of src/elevation.js
// 10 km due north from 45° N: flat for 1 km, 8 km at 8 % (500 to 1140 m), flat for 1 km. 640 m gained = category 1.
const PROFILE = [[0, 500], [1, 500], [9, 1140], [10, 1140]];
const LINE = Array.from({ length: 101 }, (_, i) => [45 + (i * 100) / M_PER_DEG, 7]);
const video = (o = {}) => ({ video_id: ID, channel_id: 'UCcccccccccccccccccccccc', region: 'Alps', place: 'Test', lat: 45, lon: 7, position_exact: true,
  country: 'IT', country_name: 'Italien', footage: 'real', topics: [], tech: null, exported_at: '2026-11-21', localization: { level: 3, key: 'route', rules_version: 0 },
  route: { distance_km: 10, method: 'osrm_waypoints', line: LINE, creator_links: [], check: null, roads: null,
    elevation: { ascent_m: 640, descent_m: 0, min_ele_m: 500, max_ele_m: 1140, max_gradient: 8, profile: PROFILE, source: 'copernicus_glo30' } }, ...o });
const importSql = (v) => buildImportSql({ videos: [v], yt: new Map([[ID, { title: 'Passo di Test', duration_s: 1200, channel_id: v.channel_id, channel_title: 'Test' }]]),
  sync: new Map(), rides: [], today: '2026-11-21', at: 'x' }).sql.join('\n');

/** A synced track (one point per second, 10 m) with heights: 5 km at `grade` %. */
const track = (grade) => ({ v: 1, t: Array.from({ length: 501 }, (_, i) => i), c: Array.from({ length: 501 }, (_, i) => [7, 45 + (i * 10) / M_PER_DEG]),
  e: Array.from({ length: 501 }, (_, i) => 500 + (i * grade) / 10) });

function setup(v = video()) {
  const DB = makeD1();
  DB.raw.exec(importSql(v));
  DB.raw.exec('UPDATE video SET site_published = 1');
  const env = { DB, BASE_PATH: '/scenic', ADMIN_DEV_EMAIL: 'editor@example.org', ASSETS: { fetch: async () => new Response('', { status: 404 }) } };
  const call = async (path, init) => { const res = await worker.fetch(new Request(`${BASE}/${path}`, init), env, null); return { status: res.status, body: await res.json() }; };
  const admin = (method, path, body) => call(`api/admin/${path}`, { method, headers: { origin: 'http://localhost:8788', 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}) });
  return { DB, admin, detail: async () => (await call(`api/videos/${ID}`)).body,
    catalogClimbs: async () => (await call('api/ride/v1/catalog.json')).body.routes[0]?.climbs,
    compute: () => admin('POST', `videos/${ID}/climbs`),
    approve: (source) => admin('PATCH', `videos/${ID}/climbs`, { status: 'approved', source }),
    setTrack(tr, hash) {
      DB.raw.prepare("INSERT OR REPLACE INTO route_sync (video_id, method, t_start_s, t_end_s, path, hash, built_at) VALUES (?, 'video2gpx', 0, 500, ?, ?, 'x')").run(ID, `api/sync/${ID}.json`, hash);
      DB.raw.prepare('INSERT OR REPLACE INTO sync_track (video_id, json, hash) VALUES (?, ?, ?)').run(ID, JSON.stringify(tr), hash);
    } };
}

test('profile: evenly spaced by about 100 m over the whole length, to 0.1 m', () => {
  const p = profile100([[0, 100], [0.55, 155.55], [1.04, 155.55]]);
  assert.equal(p.elevations.length, 11);
  assert.ok(Math.abs(p.spacing - 104) < 1e-9, 'the last sample is the end of the route');
  assert.deepEqual([p.elevations[0], p.elevations.at(-1)], [100, 155.6]);
});

test('climbs: the formula of packages/ride on the route profile, with the summit on the line', () => {
  const el = elevationOf({ route: { profile: PROFILE, distance_km: 10 } });
  const climbs = climbsOf(el, LINE.map(([la, lo]) => [lo, la]));
  assert.deepEqual(climbs.map(({ lat, lon, ...c }) => c), categoriseClimbs(profile100(PROFILE)));
  assert.equal(climbs.length, 1);
  const [c] = climbs;
  assert.deepEqual([c.category, c.start, c.end, c.gain, c.grade, c.summit], ['1', 1000, 9000, 640, 8, 1140]);
  assert.ok(Math.abs(c.lat - (45 + 9000 / M_PER_DEG)) < 0.0001, `${c.lat}`);
  assert.equal(c.lon, 7);
  assert.deepEqual(climbsOf(null, null), []);
});

test('climbs: from the heights of a synced track, also without a route', async () => {
  const s = setup(video({ route: null }));
  s.setTrack(track(8), 'h1');
  const { body } = await s.compute();
  assert.deepEqual(body.climbs.map((c) => [c.category, c.start, c.end, c.gain]), [['2', 0, 5000, 400]]);
  assert.ok(Math.abs(body.climbs[0].lat - (45 + 5000 / M_PER_DEG)) < 0.0001);
  await s.approve(body.source);
  const d = await s.detail();
  assert.equal(d.route, null);
  assert.equal(d.climbs.length, 1);
  assert.equal(d.elevation.source, 'video2gpx', 'the profile comes without a route too');
  assert.ok(d.elevation.profile.length > 1);
});

test('nothing is computed by the import, the catalog or the detail page; nothing is public before the approval', async () => {
  const s = setup();
  assert.deepEqual(await s.catalogClimbs(), []);
  assert.deepEqual((await s.detail()).climbs, []);
  assert.equal((await s.admin('GET', `videos/${ID}`)).body.climbs.status, null);
  assert.equal(s.DB.raw.prepare('SELECT count(*) n FROM climb').get().n, 0);

  const { status, body } = await s.compute();
  assert.equal(status, 200);
  assert.deepEqual([body.status, body.outdated, body.climbs.length], ['proposed', false, 1]);
  assert.deepEqual(await s.catalogClimbs(), []);
  assert.deepEqual((await s.detail()).climbs, []);

  assert.equal((await s.approve('another')).status, 409, 'only what the editor saw can be approved');
  assert.equal((await s.approve(body.source)).body.status, 'approved');
  const shown = [{ category: '1', start: 1000, end: 9000, gain: 640, grade: 8, summit: 1140 }];
  assert.deepEqual(await s.catalogClimbs(), shown);
  assert.deepEqual((await s.detail()).climbs, shown);
});

test('the same result keeps its approval; both steps are in the log and can be undone', async () => {
  const s = setup();
  const { body } = await s.compute();
  await s.approve(body.source);
  assert.deepEqual([(await s.compute()).body.status, (await s.compute()).body.changed], ['approved', false]);
  const log = (await s.admin('GET', `log?video_id=${ID}`)).body.filter((e) => e.entity === 'climbs');
  assert.equal(log.length, 2);
  assert.ok(log.every((e) => e.who === 'editor@example.org'));
  assert.equal((await s.admin('POST', `log/${log[0].id}/undo`)).body.changed, true);
  assert.deepEqual(await s.catalogClimbs(), []);
  assert.equal((await s.admin('GET', `videos/${ID}`)).body.climbs.status, 'proposed');
  await s.admin('POST', `log/${log[1].id}/undo`);
  assert.equal((await s.admin('GET', `videos/${ID}`)).body.climbs.status, null);
});

test('changed heights: outdated, not public, not approvable, not recomputed by themselves', async () => {
  const s = setup();
  await s.approve((await s.compute()).body.source);
  s.setTrack(track(10), 'h1'); // the track's heights now come before the route's profile
  assert.deepEqual(await s.catalogClimbs(), []);
  assert.deepEqual((await s.detail()).climbs, []);
  const state = (await s.admin('GET', `videos/${ID}`)).body.climbs;
  assert.deepEqual([state.status, state.outdated, state.climbs[0].end], ['approved', true, 9000]);
  assert.equal((await s.approve(state.source)).status, 409);
  const next = (await s.compute()).body;
  assert.deepEqual([next.status, next.outdated, next.climbs[0].end], ['proposed', false, 5000]);
  await s.approve(next.source);
  assert.equal((await s.catalogClimbs())[0].end, 5000);
  s.setTrack(track(6), 'h2');
  assert.deepEqual(await s.catalogClimbs(), []);
});

test('a changed route profile makes climbs outdated; an import with the same one does not, and keeps them', async () => {
  const s = setup();
  await s.approve((await s.compute()).body.source);
  s.DB.raw.exec("UPDATE climb SET name = 'Passo di Test', name_source = 'manual', name_status = 'approved'");
  s.DB.raw.exec(importSql(video({ exported_at: '2026-12-01' })));
  assert.equal((await s.catalogClimbs())[0].name, 'Passo di Test');
  const other = video();
  other.route.elevation.profile = [[0, 500], [1, 500], [9, 1141], [10, 1141]];
  s.DB.raw.exec(importSql(other));
  assert.deepEqual(await s.catalogClimbs(), []);
  assert.equal(s.DB.raw.prepare('SELECT name FROM climb').get().name, 'Passo di Test');
  const next = (await s.compute()).body;
  assert.deepEqual([next.status, next.climbs[0].name], ['proposed', 'Passo di Test']);
});

test('names: by the nearest summit within 300 m, never by order; a proposed name is neither kept nor public', async () => {
  const at = (m, o = {}) => ({ lat: 45 + m / M_PER_DEG, lon: 7, ...o });
  const named = (m, name, name_status = 'approved') => at(m, { name, name_source: 'osm', name_status, osm_ref: `node/${m}` });
  const old = [named(1000, 'A'), named(1250, 'B'), named(9000, 'C'), named(20000, 'D', 'proposed'), at(30000, { name: null, name_source: null, name_status: 'approved', osm_ref: null })];
  // A new climb comes first: by order every name would shift.
  const kept = keepNames([at(5000), at(1150), at(9290), at(9310), at(20000), at(30010)], old);
  assert.deepEqual(kept.map((c) => c.name ?? null), [null, 'B', 'C', null, null, null]);
  assert.equal(kept[1].osm_ref, 'node/1250');
  assert.equal(kept[5].name_status, 'approved', 'deliberately without a name');

  const s = setup();
  await s.approve((await s.compute()).body.source);
  s.DB.raw.exec("UPDATE climb SET name = 'Vielleicht', name_source = 'osm', name_status = 'proposed'");
  assert.equal((await s.catalogClimbs())[0].name, undefined);
  assert.equal((await s.detail()).climbs[0].name, undefined);
});

test('no heights: a clear error, nothing stored; a route without climbs can be computed too', async () => {
  const none = setup(video({ route: { ...video().route, elevation: null } }));
  const r = await none.compute();
  assert.equal(r.status, 409);
  assert.match(r.body.error, /Höhen/);
  assert.equal(none.DB.raw.prepare('SELECT count(*) n FROM climb_set').get().n, 0);
  assert.equal((await none.admin('POST', 'videos/UNKNOWNVID1/climbs')).status, 404);

  const flat = video();
  flat.route.elevation.profile = [[0, 500], [10, 510]];
  const { body } = await setup(flat).compute();
  assert.deepEqual([body.status, body.climbs], ['proposed', []]);
});

test('an unreadable track: the editor still opens, nothing is computed from other heights, nothing is public', async () => {
  const s = setup();
  s.setTrack(track(8), 'h1');
  await s.approve((await s.compute()).body.source);
  s.DB.raw.exec("UPDATE sync_track SET json = '{broken'");
  const { status, body } = await s.admin('GET', `videos/${ID}`);
  assert.deepEqual([status, body.climbs.heights, body.climbs.outdated, body.climbs.climbs.length], [200, false, true, 1]);
  assert.equal((await s.compute()).status, 500);
  assert.equal(s.DB.raw.prepare('SELECT end_m FROM climb').get().end_m, 5000);
  assert.deepEqual(await s.catalogClimbs(), []);
});

test('a ride with a package keeps the climbs of its package', async () => {
  const s = setup();
  const own = [{ category: '2', start: 0, end: 5000, gain: 400, grade: 8, summit: 900, name: 'Col de Test' }];
  s.DB.raw.prepare("INSERT INTO ride_package (video_id, climbs, download_url, download_format, download_size, distance_m, ascent_m, sparkline, package) VALUES (?, ?, 'u', 'f', 1, 1, 1, '[]', '[]')").run(ID, JSON.stringify(own));
  assert.equal((await s.compute()).status, 409);
  const d = await s.detail();
  assert.deepEqual(d.climbs, own);
  assert.deepEqual(d.ride.climbs, own);
});

test('export: the climbs with their state and names', async () => {
  const s = setup();
  await s.approve((await s.compute()).body.source);
  const res = await worker.fetch(new Request(`${BASE}/api/admin/export`), { DB: s.DB, BASE_PATH: '/scenic', ADMIN_DEV_EMAIL: 'editor@example.org' }, null);
  const lines = (await res.text()).trim().split('\n').map((l) => JSON.parse(l));
  const { toManual } = await import('../scripts/pull_manual.mjs');
  const manual = toManual(lines);
  assert.equal(manual.climbs[ID].status, 'approved');
  assert.equal(manual.climbs[ID].climbs[0].category, '1');
});
