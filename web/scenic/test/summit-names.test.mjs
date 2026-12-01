// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test test/ — summit names (ADR 0133, src/summit-names.js): suggestions from OpenStreetMap only on the admin's button,
// every name public only once the editor approved it. Overpass is replaced; all places here are made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { candidates, overpassQuery } from '../src/summit-names.js';
import { buildImportSql } from '../scripts/lib/import-sql.mjs';
import { makeD1 } from './d1-shim.mjs';

const ID = 'NAMESNAMES1', BASE = 'http://localhost:8788/scenic';
const M_PER_DEG = 111195;
const SUMMIT = { lat: 45 + 9000 / M_PER_DEG, lon: 7, summit: 1140 };
let nextId = 1;
/** An OSM node `m` metres north of the summit. */
const node = (m, tags, id = nextId++) => ({ type: 'node', id, lat: SUMMIT.lat + m / M_PER_DEG, lon: 7, tags });
const pass = (m, name, o = {}) => node(m, { mountain_pass: 'yes', name, ...o });
const names = (list) => list.map((c) => c.name);

test('order: pass, saddle, peak, then viewpoint or place; within one kind the nearest first', () => {
  const list = candidates(SUMMIT, [node(10, { place: 'hamlet', name: 'Dorf' }), node(20, { natural: 'peak', name: 'Monte', ele: '1150' }),
    node(30, { natural: 'saddle', name: 'Sella' }), pass(250, 'Passo Lontano'), pass(200, 'Passo Vicino'), node(5, { tourism: 'viewpoint', name: 'Blick' })]);
  assert.deepEqual(names(list), ['Passo Vicino', 'Passo Lontano', 'Sella', 'Monte', 'Blick', 'Dorf']);
  assert.deepEqual(list.map((c) => c.hint), [false, false, false, false, true, true]);
  assert.match(list[0].osm_ref, /^node\/\d+$/);
  assert.equal(list[0].distance, 200);
});

test('limits: pass and saddle 300 m, peak 150 m and 30 m of height, viewpoint and place 500 m', () => {
  const peak = (m, ele) => node(m, { natural: 'peak', name: `Peak ${m} ${ele}`, ...(ele ? { ele } : {}) });
  const list = candidates(SUMMIT, [pass(295, 'in'), pass(305, 'out'), node(295, { natural: 'saddle', name: 'saddle in' }), node(305, { natural: 'saddle', name: 'saddle out' }),
    peak(145, '1165'), peak(155, '1140'), peak(50, '1175'), peak(60), node(495, { place: 'locality', name: 'place in' }), node(505, { place: 'locality', name: 'place out' }),
    node(10, { place: 'country', name: 'too big' }), node(10, { mountain_pass: 'yes' })]);
  assert.deepEqual(names(list), ['in', 'saddle in', 'Peak 145 1165', 'place in'], 'a peak without a height is not known to be reached by the road');
});

test('a height more than 40 m off marks a suggestion but keeps it; one name is offered once, by its best kind', () => {
  const list = candidates(SUMMIT, [pass(100, 'Passo A', { ele: '1181' }), node(10, { natural: 'saddle', name: 'Passo A', ele: '1140' }),
    pass(120, 'Passo B', { ele: '1180 m' }), pass(130, 'Passo C')]);
  assert.deepEqual(list.map((c) => [c.name, c.kind, c.ele, c.ele_off]),
    [['Passo A', 'pass', 1181, true], ['Passo B', 'pass', 1180, false], ['Passo C', 'pass', null, false]]);
});

test('one query for all summits, without those without a position', () => {
  const q = overpassQuery([SUMMIT, { lat: null, lon: null }, { lat: 46.5, lon: 8.25 }]);
  assert.equal(q.match(/mountain_pass/g).length, 2);
  assert.match(q, /around:300,46\.50000,8\.25000/);
  assert.match(q, /^\[out:json\]/);
});

const PROFILE = [[0, 500], [1, 500], [9, 1140], [10, 1140]];
function setup(t, answer) {
  const DB = makeD1();
  const line = Array.from({ length: 101 }, (_, i) => [45 + (i * 100) / M_PER_DEG, 7]);
  DB.raw.exec(buildImportSql({ videos: [{ video_id: ID, channel_id: 'UCcccccccccccccccccccccc', region: 'Alps', place: 'Test', lat: 45, lon: 7, position_exact: true,
    country: 'IT', country_name: 'Italien', footage: 'real', topics: [], tech: null, exported_at: '2026-11-21', localization: { level: 3, key: 'route', rules_version: 0 },
    route: { distance_km: 10, method: 'osrm_waypoints', line, creator_links: [], check: null, roads: null,
      elevation: { ascent_m: 640, descent_m: 0, min_ele_m: 500, max_ele_m: 1140, max_gradient: 8, profile: PROFILE, source: 'copernicus_glo30' } } }],
  yt: new Map([[ID, { title: 'Test', duration_s: 1200, channel_id: 'UCcccccccccccccccccccccc', channel_title: 'Test' }]]), sync: new Map(), rides: [], today: '2026-11-21', at: 'x' }).sql.join('\n'));
  DB.raw.exec('UPDATE video SET site_published = 1');
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => { requests.push({ url: String(url), init }); return answer(); });
  const env = { DB, BASE_PATH: '/scenic', ADMIN_DEV_EMAIL: 'editor@example.org', ASSETS: { fetch: async () => new Response('', { status: 404 }) } };
  const call = async (path, init) => { const res = await worker.fetch(new Request(`${BASE}/${path}`, init), env, null); return { status: res.status, body: await res.json() }; };
  const admin = (method, path, body) => call(`api/admin/${path}`, { method, headers: { origin: 'http://localhost:8788', 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { DB, env, admin, requests, row: () => ({ ...DB.raw.prepare('SELECT name, name_source, name_status, osm_ref FROM climb').get() }),
    publicName: async () => (await call('api/ride/v1/catalog.json')).body.routes[0].climbs[0]?.name,
    async approved() { // computed and approved climbs, still without names
      const { body } = await admin('POST', `videos/${ID}/climbs`);
      await admin('PATCH', `videos/${ID}/climbs`, { status: 'approved', source: body.source });
      return body.source;
    },
    suggest: () => admin('POST', `videos/${ID}/climbs/names`),
    setName: (source, o, seq = 1) => admin('PATCH', `videos/${ID}/climbs/${seq}`, { source, ...o }) };
}
const osm = (...elements) => () => Response.json({ elements });

test('OpenStreetMap is asked only on the button; the best suggestion is proposed, not public', async (t) => {
  const s = setup(t, osm(node(20, { place: 'hamlet', name: 'Dorf' }), { ...pass(80, 'Passo di Prova'), id: 42 }));
  const source = await s.approved();
  await s.admin('GET', `videos/${ID}`);
  await s.publicName();
  assert.equal(s.requests.length, 0);

  const { status, body } = await s.suggest();
  assert.equal(status, 200);
  assert.equal(s.requests.length, 1);
  assert.match(s.requests[0].url, /overpass/);
  assert.ok(s.requests[0].init.headers['user-agent']);
  assert.deepEqual(body.suggestions.map(names), [['Passo di Prova', 'Dorf']]);
  assert.deepEqual(s.row(), { name: 'Passo di Prova', name_source: 'osm', name_status: 'proposed', osm_ref: 'node/42' });
  assert.equal(await s.publicName(), undefined);
  const state = (await s.admin('GET', `videos/${ID}`)).body.climbs;
  assert.deepEqual([state.status, state.climbs[0].name, state.climbs[0].name_status], ['approved', 'Passo di Prova', 'proposed'], 'the climbs stay approved');

  assert.equal((await s.setName(source, { name: 'Passo di Prova', osm_ref: 'node/42' })).status, 200);
  assert.equal(await s.publicName(), 'Passo di Prova');
  const source_ = async () => (await (await worker.fetch(new Request(`${BASE}/api/ride/v1/catalog.json`), s.env, null)).json()).routes[0];
  assert.equal((await source_()).climbNames, 'openstreetmap', 'the app credits it');
  assert.deepEqual(Object.keys((await source_()).climbs[0]).sort(), ['category', 'end', 'gain', 'grade', 'name', 'start', 'summit'], 'apps refuse a climb with other fields');
  await s.setName(source, { name: 'Von Hand' });
  assert.equal((await source_()).climbNames, undefined);
});

test('a viewpoint or place is only a hint, never proposed; nothing nearby proposes nothing', async (t) => {
  const s = setup(t, osm(node(20, { place: 'hamlet', name: 'Dorf' })));
  await s.approved();
  assert.deepEqual((await s.suggest()).body.suggestions.map(names), [['Dorf']]);
  assert.deepEqual(s.row(), { name: null, name_source: null, name_status: null, osm_ref: null });
});

test('own name, deliberately none, undo; a later suggestion never replaces a decision', async (t) => {
  const s = setup(t, osm(pass(80, 'Passo di Prova')));
  const source = await s.approved();
  await s.setName(source, { name: '  Mein Pass ' });
  assert.deepEqual(s.row(), { name: 'Mein Pass', name_source: 'manual', name_status: 'approved', osm_ref: null });
  await s.suggest();
  assert.equal(s.row().name, 'Mein Pass');
  assert.equal(await s.publicName(), 'Mein Pass');

  const none = (await s.setName(source, { name: '' })).body;
  assert.deepEqual(s.row(), { name: null, name_source: null, name_status: 'approved', osm_ref: null });
  await s.suggest();
  assert.equal(s.row().name, null);
  assert.equal(await s.publicName(), undefined);
  await s.admin('POST', `log/${none.log_id}/undo`);
  assert.equal(await s.publicName(), 'Mein Pass');
});

test('a decision made while OpenStreetMap answers is not overwritten', async (t) => {
  let decide;
  const s = setup(t, async () => { await decide(); return Response.json({ elements: [pass(80, 'Passo di Prova')] }); });
  const source = await s.approved();
  decide = () => s.setName(source, { name: 'Inzwischen' });
  assert.equal((await s.suggest()).status, 200);
  assert.deepEqual([s.row().name, s.row().name_status], ['Inzwischen', 'approved']);
});

test('computing again with the same heights keeps approval, proposals and names', async (t) => {
  const s = setup(t, osm(pass(80, 'Passo di Prova')));
  await s.approved();
  await s.suggest();
  const { body } = await s.admin('POST', `videos/${ID}/climbs`);
  assert.deepEqual([body.changed, body.status, body.climbs[0].name], [false, 'approved', 'Passo di Prova']);
});

test('checks: the result the editor saw, an existing climb, a valid name and reference', async (t) => {
  const s = setup(t, osm());
  assert.equal((await s.suggest()).status, 404, 'nothing computed yet');
  const source = await s.approved();
  assert.equal((await s.setName('another', { name: 'X' })).status, 409);
  assert.equal((await s.setName(source, { name: 'X' }, 2)).status, 404);
  assert.equal((await s.setName(source, {})).status, 400);
  assert.equal((await s.setName(source, { name: 5 })).status, 400);
  assert.equal((await s.setName(source, { name: 'X', osm_ref: 'javascript:1' })).status, 400);
  assert.equal(s.row().name, null);
});

test('Overpass busy, failing or answering only in part: a clear error, nothing stored, names by hand still work', async (t) => {
  const answers = [() => new Response('busy', { status: 429 }), () => new Response('<html>', { status: 504 }), () => { throw new TypeError('network'); }, () => new Response('<html>'),
    () => Response.json({ elements: [pass(80, 'Halb')], remark: 'runtime error: Query timed out' }), () => new Response('bad query', { status: 400 })];
  let i = 0;
  const s = setup(t, () => answers[i]());
  const source = await s.approved();
  for (; i < answers.length; i += 1) {
    const { status, body } = await s.suggest();
    assert.equal(status, i < 3 ? 503 : 502, `answer ${i}`);
    assert.match(body.error, i < 3 ? /ausgelastet/ : /nicht vollständig/);
    assert.match(body.error, /von Hand/);
    assert.equal(s.row().name, null);
  }
  assert.equal(s.requests.length, answers.length, 'never repeated by itself');
  assert.equal((await s.setName(source, { name: 'Von Hand' })).status, 200);
});
