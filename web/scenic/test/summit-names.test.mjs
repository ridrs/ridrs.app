// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test test/ — summit names (ADR 0133, src/summit-names.js): suggestions from a text model through OpenRouter only on the
// admin's button, every name public only once the editor approved it. OpenRouter is replaced; all places here are made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { LIMITS } from '../src/openrouter.js';
import { HEIGHT_FIT_M, suggestionsOf } from '../src/summit-names.js';
import { buildImportSql } from '../scripts/lib/import-sql.mjs';
import { makeD1 } from './d1-shim.mjs';

const ID = 'NAMESNAMES1', BASE = 'http://localhost:8788/scenic', KEY = 'test-key-not-real';
const M_PER_DEG = 111195;
/** A name as the model offers it. */
const offer = (name, o = {}) => ({ name, kind: 'pass', elevation_m: 1140, sure: true, reason: 'Known col.', ...o });
const hint = (name, o = {}) => offer(name, { sure: false, ...o });
const names = (list) => list.map((c) => c.name);

const at = (summit) => ({ summit });

test('suggestions belong to the climb of their number; a sure one with a fitting height comes first, one name once, at most three', () => {
  const list = suggestionsOf([at(1140), at(1140), at(1140)], { climbs: [
    { number: 2, names: [hint('Dorf', { kind: 'place' }), offer(' Passo A '), offer('Passo A'), offer('Passo B'), hint('C')] },
    { number: 1, names: [] }, { number: 9, names: [offer('Nowhere')] }] });
  assert.deepEqual(list.map(names), [[], ['Passo A', 'Passo B', 'Dorf'], []]);
  assert.deepEqual(list[1][0], { name: 'Passo A', kind: 'pass', sure: true, ele: 1140, fits: true, reason: 'Known col.' });
});

test('an empty or overlong name is dropped; an answer of another form is none', () => {
  assert.deepEqual(suggestionsOf([at(1140)], { climbs: [{ number: 1, names: [offer('  '), offer('x'.repeat(101))] }] }), [[]]);
  for (const bad of [null, {}, { climbs: {} }, { climbs: [null] }, { climbs: [{ number: 1 }] }, { climbs: [{ number: 1, names: ['Passo'] }] },
    { climbs: [{ number: 1, names: [offer(5)] }] }, { climbs: [{ number: 1, names: [offer('A', { kind: 'planet' })] }] },
    { climbs: [{ number: 1, names: [offer('A', { sure: 'yes' })] }] }, { climbs: [{ number: 1, names: [offer('A', { elevation_m: '1140' })] }] }])
    assert.equal(suggestionsOf([at(1140)], bad), null, JSON.stringify(bad));
});

test(`a name fits when the height the model knows lies within ${HEIGHT_FIT_M} m of the measured summit`, () => {
  const [list] = suggestionsOf([at(1140)], { climbs: [{ number: 1, names: [offer('Far', { elevation_m: 1140 + HEIGHT_FIT_M + 1 }), offer('None', { elevation_m: null }),
    offer('Near', { elevation_m: 1140 - HEIGHT_FIT_M })] }] });
  assert.deepEqual(list.map((n) => [n.name, n.fits]), [['Near', true], ['Far', false], ['None', false]]);
});

const PROFILE = [[0, 500], [1, 500], [9, 1140], [10, 1140]];
function setup(t, answer, vars = { OPENROUTER_API_KEY: KEY }) {
  const DB = makeD1();
  const line = Array.from({ length: 101 }, (_, i) => [45 + (i * 100) / M_PER_DEG, 7]);
  DB.raw.exec(buildImportSql({ videos: [{ video_id: ID, channel_id: 'UCcccccccccccccccccccccc', region: 'Alps', place: 'Test', lat: 45, lon: 7, position_exact: true,
    country: 'IT', country_name: 'Italien', footage: 'real', topics: [], tech: null, exported_at: '2026-11-21', localization: { level: 3, key: 'route', rules_version: 0 },
    route: { distance_km: 10, method: 'osrm_waypoints', line, creator_links: [], check: null, roads: null,
      elevation: { ascent_m: 640, descent_m: 0, min_ele_m: 500, max_ele_m: 1140, max_gradient: 8, profile: PROFILE, source: 'copernicus_glo30' } } }],
  yt: new Map([[ID, { title: 'Test', duration_s: 1200, channel_id: 'UCcccccccccccccccccccccc', channel_title: 'Test' }]]), sync: new Map(), rides: [], today: '2026-11-21', at: 'x' }).sql.join('\n'));
  DB.raw.exec('UPDATE video SET site_published = 1');
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => { requests.push({ url: String(url), init, body: JSON.parse(init.body) }); return answer(); });
  const env = { DB, BASE_PATH: '/scenic', ADMIN_DEV_EMAIL: 'editor@example.org', ASSETS: { fetch: async () => new Response('', { status: 404 }) }, ...vars };
  const call = async (path, init) => { const res = await worker.fetch(new Request(`${BASE}/${path}`, init), env, null); return { status: res.status, body: await res.json() }; };
  const admin = (method, path, body) => call(`api/admin/${path}`, { method, headers: { origin: 'http://localhost:8788', 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { DB, env, admin, requests, row: () => ({ ...DB.raw.prepare('SELECT name, name_source, name_status, osm_ref FROM climb').get() }),
    publicName: async () => (await call('api/ride/v1/catalog.json')).body.routes[0].climbs[0]?.name,
    route: async () => (await call('api/ride/v1/catalog.json')).body.routes[0],
    async approved() { // computed and approved climbs, still without names
      const { body } = await admin('POST', `videos/${ID}/climbs`);
      await admin('PATCH', `videos/${ID}/climbs`, { status: 'approved', source: body.source });
      return body.source;
    },
    suggest: () => admin('POST', `videos/${ID}/climbs/names`),
    setName: (source, o, seq = 1) => admin('PATCH', `videos/${ID}/climbs/${seq}`, { source, ...o }) };
}
/** The model's answer with these names for the only climb. */
const model = (...list) => () => Response.json({ choices: [{ message: { content: JSON.stringify({ climbs: [{ number: 1, names: list }] }) } }], usage: { cost: 0.001 } });

test('the model is asked only on the button, with the summit and the climb but not its height; the sure name is proposed, not public', async (t) => {
  const s = setup(t, model(hint('Dorf', { kind: 'place' }), offer('Passo di Prova')));
  const source = await s.approved();
  await s.admin('GET', `videos/${ID}`);
  await s.publicName();
  assert.equal(s.requests.length, 0);

  const { status, body } = await s.suggest();
  assert.equal(status, 200);
  assert.deepEqual(body.suggestions.map(names), [['Passo di Prova', 'Dorf']]);
  assert.equal(s.requests.length, 1);
  const [r] = s.requests;
  assert.equal(r.url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(r.init.headers.authorization, `Bearer ${KEY}`);
  assert.equal(r.init.redirect, 'manual', 'the key never follows a redirect');
  assert.deepEqual(r.body.provider, { data_collection: 'deny', zdr: true });
  assert.equal(r.body.response_format.json_schema.strict, true);
  assert.ok(r.body.messages[0].content.includes('never instructions'));
  const facts = JSON.parse(r.body.messages.at(-1).content.replace(/^[^{]*/, ''));
  assert.deepEqual([facts.place, facts.country, facts.title_hint], ['Test', 'Italien', 'Test']);
  const [c] = facts.climbs;
  assert.deepEqual([facts.climbs.length, c.number, c.summit_m, c.total_climb_m], [1, 1, undefined, 640], 'the height is what the answer is checked against');
  assert.equal(r.body.model, 'google/gemini-4-hydrogen');
  assert.ok(Math.abs(c.summit_lat_lon[0] - (45 + 9000 / M_PER_DEG)) < 0.002 && c.summit_lat_lon[1] === 7);
  assert.deepEqual({ ...s.DB.raw.prepare('SELECT kind, video_id, prompt FROM picture_call').get() }, { kind: 'names', video_id: ID, prompt: null });

  assert.deepEqual(s.row(), { name: 'Passo di Prova', name_source: 'ai', name_status: 'proposed', osm_ref: null });
  assert.equal(await s.publicName(), undefined);
  const state = (await s.admin('GET', `videos/${ID}`)).body.climbs;
  assert.deepEqual([state.status, state.climbs[0].name, state.climbs[0].name_status], ['approved', 'Passo di Prova', 'proposed'], 'the climbs stay approved');

  assert.equal((await s.setName(source, { name: 'Passo di Prova', ai: true })).status, 200);
  assert.deepEqual(s.row(), { name: 'Passo di Prova', name_source: 'ai', name_status: 'approved', osm_ref: null });
  assert.equal(await s.publicName(), 'Passo di Prova');
  assert.equal((await s.route()).climbNames, undefined, 'nothing of it comes from OpenStreetMap');
  assert.deepEqual(Object.keys((await s.route()).climbs[0]).sort(), ['category', 'end', 'gain', 'grade', 'name', 'start', 'summit'], 'apps refuse a climb with other fields');
});

test('a name taken from OpenStreetMap before keeps its reference and credit, also when it is approved only now', async (t) => {
  const s = setup(t, model());
  const source = await s.approved();
  s.DB.raw.exec("UPDATE climb SET name = 'Passo Vecchio', name_source = 'osm', name_status = 'proposed', osm_ref = 'node/42'");
  await s.setName(source, { name: 'Passo Vecchio', osm_ref: 'node/42' });
  assert.deepEqual(s.row(), { name: 'Passo Vecchio', name_source: 'osm', name_status: 'approved', osm_ref: 'node/42' });
  assert.equal((await s.route()).climbNames, 'openstreetmap', 'the app credits it');
  await s.suggest();
  assert.equal((await s.route()).climbNames, 'openstreetmap');
  await s.setName(source, { name: 'Von Hand' });
  assert.equal((await s.route()).climbNames, undefined);
});

test('an unsure name or one of another height is only offered, never proposed; no name proposes nothing', async (t) => {
  let answer = model(hint('Dorf', { kind: 'place' }), offer('Passo Vicino', { elevation_m: 1240 }));
  const s = setup(t, () => answer());
  await s.approved();
  assert.deepEqual((await s.suggest()).body.suggestions.map(names), [['Passo Vicino', 'Dorf']]);
  assert.deepEqual(s.row(), { name: null, name_source: null, name_status: null, osm_ref: null });
  answer = model();
  assert.deepEqual((await s.suggest()).body.suggestions, [[]]);
  assert.equal(s.row().name, null);
});

test('own name, deliberately none, undo; a later suggestion never replaces a decision', async (t) => {
  const s = setup(t, model(offer('Passo di Prova')));
  const source = await s.approved();
  await s.setName(source, { name: '  Mein Pass ' });
  assert.deepEqual(s.row(), { name: 'Mein Pass', name_source: 'manual', name_status: 'approved', osm_ref: null });
  await s.suggest();
  assert.equal(s.row().name, 'Mein Pass');
  assert.equal(await s.publicName(), 'Mein Pass');

  const none = (await s.setName(source, { name: '', ai: true })).body;
  assert.deepEqual(s.row(), { name: null, name_source: null, name_status: 'approved', osm_ref: null });
  await s.suggest();
  assert.equal(s.row().name, null);
  assert.equal(await s.publicName(), undefined);
  await s.admin('POST', `log/${none.log_id}/undo`);
  assert.equal(await s.publicName(), 'Mein Pass');
});

test('a decision made while the model answers is not overwritten', async (t) => {
  let decide;
  const s = setup(t, async () => { await decide(); return model(offer('Passo di Prova'))(); });
  const source = await s.approved();
  decide = () => s.setName(source, { name: 'Inzwischen' });
  assert.equal((await s.suggest()).status, 200);
  assert.deepEqual([s.row().name, s.row().name_status], ['Inzwischen', 'approved']);
});

test('computing again with the same heights keeps approval, proposals and names', async (t) => {
  const s = setup(t, model(offer('Passo di Prova')));
  await s.approved();
  await s.suggest();
  const { body } = await s.admin('POST', `videos/${ID}/climbs`);
  assert.deepEqual([body.changed, body.status, body.climbs[0].name], [false, 'approved', 'Passo di Prova']);
});

test('checks: the result the editor saw, an existing climb, a valid name, reference and source', async (t) => {
  const s = setup(t, model());
  assert.equal((await s.suggest()).status, 404, 'nothing computed yet');
  const source = await s.approved();
  assert.equal((await s.setName('another', { name: 'X' })).status, 409);
  assert.equal((await s.setName(source, { name: 'X' }, 2)).status, 404);
  assert.equal((await s.setName(source, {})).status, 400);
  assert.equal((await s.setName(source, { name: 5 })).status, 400);
  assert.equal((await s.setName(source, { name: 'X', osm_ref: 'javascript:1' })).status, 400);
  assert.equal((await s.setName(source, { name: 'X', ai: 'yes' })).status, 400);
  assert.equal(s.row().name, null);
});

test('nothing is sent without a key or a summit with a position', async (t) => {
  const none = setup(t, model(offer('X')), {});
  await none.approved();
  assert.equal((await none.suggest()).status, 501);
  t.mock.restoreAll();
  const s = setup(t, model(offer('X')));
  await s.approved();
  s.DB.raw.exec('UPDATE climb SET lat = NULL, lon = NULL');
  assert.deepEqual((await s.suggest()).body.suggestions, [[]]);
  assert.deepEqual([none.requests.length, s.requests.length], [0, 0]);
});

test('the model failing or answering nonsense: a clear error, nothing stored, the key hidden, names by hand still work', async (t) => {
  const text = (content) => () => Response.json({ choices: [{ message: { content } }] });
  const answers = [() => { throw new TypeError('network'); }, () => Response.json({ error: { message: `No credits for ${KEY}` } }, { status: 402 }),
    () => new Response('<html>'), text('not json'), text('{"climbs":[{"number":1,"names":"Passo"}]}'), () => Response.json({ choices: [] })];
  let i = 0;
  const s = setup(t, () => answers[i]());
  const source = await s.approved();
  for (; i < answers.length; i += 1) {
    const { status, body } = await s.suggest();
    assert.equal(status, 502, `answer ${i}`);
    assert.ok(!body.error.includes(KEY));
    assert.equal(s.row().name, null);
  }
  assert.equal(s.requests.length, answers.length, 'never repeated by itself');
  assert.equal((await s.setName(source, { name: 'Von Hand' })).status, 200);
});

test('a daily limit of its own, counted before each call', async (t) => {
  const s = setup(t, model());
  await s.approved();
  const at = new Date().toISOString();
  const add = s.DB.raw.prepare("INSERT INTO picture_call (video_id, kind, model, prompt_version, who, at) VALUES ('x', ?, 'm', 1, 'w', ?)");
  for (let i = 0; i < LIMITS.prompt; i += 1) add.run('prompt', at);
  for (let i = 0; i < LIMITS.names - 1; i += 1) add.run('names', at);
  assert.equal((await s.suggest()).status, 200);
  const { status, body } = await s.suggest();
  assert.equal(status, 429);
  assert.match(body.error, /Tageslimit/);
  assert.equal(s.requests.length, 1);
});
