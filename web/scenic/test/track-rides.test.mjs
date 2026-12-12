// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test test/ — routes uploaded as GPX as rides of the app (ADR 0153): the GPX kept whole in R2, served for a published route,
// listed in the ride catalog's `tracks` with its segments; replacing the GPX keeps the video assignments on the new line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import worker from '../src/worker.js';
import { handleAdmin, HttpError } from '../src/admin.js';
import { ascentOf } from '../src/tracks.js';
import { buildImportSql } from '../scripts/lib/import-sql.mjs';
import { loadVanGestel } from '../scripts/lib/vangestel.mjs';
import { makeD1 } from './d1-shim.mjs';

const VG = fileURLToPath(new URL('./fixtures/vangestel/', import.meta.url));
const BASE = 'https://ridrs.example.org/scenic', WHO = { email: 'editor@example.org', via: 'dev' };
const RIDE = 'vg-test-climb';

// 10 km due north from (46.5, 10.0), a point every ~11 m, climbing 500 m over the first 5 km, then flat.
const N = 901;
const pts = Array.from({ length: N }, (_, i) => [10, 46.5 + (i * 10) / (N - 1) / 111.2, 1000 + Math.min(i, 450) * (500 / 450)]);
const gpx = (p, desc = 'Route: (c) OpenStreetMap contributors (ODbL). Heights: ALS DTM (c) BEV, CC BY 4.0') => `<?xml version="1.0"?>
<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><metadata><name>Meta</name><desc>${desc}</desc></metadata>
<trk><name>Testpass</name><trkseg>${p.map(([lo, la, e]) => `<trkpt lat="${la}" lon="${lo}"><ele>${e}</ele></trkpt>`).join('')}</trkseg></trk></gpx>`;

function setup({ r2 = true } = {}) {
  const DB = makeD1();
  DB.raw.exec(buildImportSql({ videos: [], yt: new Map(), sync: new Map(), rides: loadVanGestel(VG), existing: [], today: '2026-11-21', at: 'x' }).sql.join('\n'));
  DB.raw.exec(readFileSync(new URL('../scripts/publish-initial.sql', import.meta.url), 'utf8'));
  const store = new Map();
  const IMAGES = { put: async (k, v) => { store.set(k, new Uint8Array(v)); }, get: async (k) => (store.has(k) ? { body: store.get(k) } : null),
    delete: async (k) => { store.delete(k); } };
  const ASSETS = { fetch: async () => new Response('', { status: 404 }) };
  const env = { DB, ASSETS, BASE_PATH: '/scenic', ...(r2 ? { IMAGES } : {}) };
  const admin = async (method, path, body) => {
    const init = { method };
    if (body instanceof FormData) init.body = body;
    else if (body) { init.body = JSON.stringify(body); init.headers = { 'content-type': 'application/json' }; }
    const res = await handleAdmin(new Request(`http://localhost:8788/scenic/api/admin/${path}`, init), env, WHO, null).catch((err) => {
      if (err instanceof HttpError) return new Response(JSON.stringify({ error: err.message, status: err.status }), { status: err.status });
      throw err;
    });
    return res.json();
  };
  const get = (path) => worker.fetch(new Request(`${BASE}/${path}`), env, null);
  const form = (text, fields = {}) => {
    const f = new FormData();
    f.set('file', new File([text], 'testpass.gpx', { type: 'application/gpx+xml' }));
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    return f;
  };
  return { env, store, admin, get, form };
}

test('ascentOf counts the climb of the raw points with 3 m hysteresis; none without heights', () => {
  assert.equal(ascentOf([pts]), 500);
  assert.equal(ascentOf([pts.map(([lo, la]) => [lo, la])]), null);
});

test('a published route with its GPX is in the ride catalog, its GPX is served whole, a video assignment is a segment', async () => {
  const { store, admin, get, form } = setup();
  const text = gpx(pts);
  const t = await admin('POST', 'tracks', form(text, { published: '0' }));
  const sha = createHash('sha256').update(text).digest('hex');
  assert.equal(t.gpx_key, `tracks/${sha}.gpx`);
  assert.equal(t.ascent_m, 500);
  assert.deepEqual([...store.keys()], [`tracks/${sha}.gpx`]);

  // Not published: neither in the catalog nor served.
  assert.deepEqual((await (await get('api/ride/v1/catalog.json')).json()).tracks, []);
  assert.equal((await get(`api/tracks/${t.track_id}/route.gpx`)).status, 404);

  await admin('PATCH', `tracks/${t.track_id}`, { published: true });
  // The Van Gestel ride from km 2 to km 6, a video the app does not know from km 6 on: a gap.
  await admin('PUT', `tracks/${t.track_id}/videos`, { segments: [
    { from_km: 2, video_id: RIDE, t_from_s: 10, t_to_s: 400 },
    { from_km: 6, video_id: null },
  ] });
  const res = await get(`api/tracks/${t.track_id}/route.gpx`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/gpx+xml');
  assert.equal(await res.text(), text);

  const [track] = (await (await get('api/ride/v1/catalog.json')).json()).tracks;
  assert.equal(track.id, `track-${t.track_id}`);
  assert.equal(track.title, 'Testpass');
  assert.ok(Math.abs(track.distance - 10000) < 60, track.distance);
  assert.equal(track.ascent, 500);
  assert.equal(track.sparkline.length, 100);
  assert.equal(track.sparkline[0], 1000);
  assert.equal(track.sparkline.at(-1), 1500);
  assert.equal(track.attribution, 'Route: (c) OpenStreetMap contributors (ODbL). Heights: ALS DTM (c) BEV, CC BY 4.0');
  assert.deepEqual(track.download, { kind: 'ridrs-route', url: `${BASE}/api/tracks/${t.track_id}/route.gpx?h=${sha.slice(0, 12)}`, format: 'gpx',
    size: text.length, sha256: sha });
  assert.deepEqual(track.segments.map(({ from_m, to_m, video }) => [Math.round(from_m / 100), Math.round(to_m / 100), video]),
    [[0, 20, null], [20, 60, RIDE], [60, 100, null]]);
  assert.deepEqual([track.segments[1].t_from_s, track.segments[1].t_to_s], [10, 400]);
  assert.equal(track.segments[1].at.length, 2);
  assert.equal(track.videos, 1);
  assert.ok(Math.abs(track.video_share - 0.4) < 0.01, track.video_share);
  assert.ok(track.climbs.length >= 1);
  assert.deepEqual(Object.keys(track.climbs[0]).sort(), ['category', 'end', 'gain', 'grade', 'start', 'summit']);
});

test('a video the app cannot ride is a gap, and neighbouring gaps are one', async () => {
  const { admin, get, form } = setup();
  const t = await admin('POST', 'tracks', form(gpx(pts), { published: '1' }));
  await admin('PUT', `tracks/${t.track_id}/videos`, { segments: [{ from_km: 3, video_id: RIDE, t_from_s: 50, t_to_s: 50 }] });
  const [track] = (await (await get('api/ride/v1/catalog.json')).json()).tracks;
  assert.deepEqual(track.segments.map((x) => x.video), [null]);
  assert.equal(track.videos, 0);
  assert.equal(track.video_share, 0);
});

test('a route whose GPX was not kept (no R2) stays out of the catalog', async () => {
  const { admin, get, form } = setup({ r2: false });
  await admin('POST', 'tracks', form(gpx(pts), { published: '1' }));
  assert.deepEqual((await (await get('api/ride/v1/catalog.json')).json()).tracks, []);
});

test('replacing the GPX keeps name and publication, moves the assignments onto the new line and drops the old file', async () => {
  const { store, admin, get, form } = setup();
  const t = await admin('POST', 'tracks', form(gpx(pts), { published: '1', name: 'Mein Pass' }));
  await admin('PUT', `tracks/${t.track_id}/videos`, { segments: [{ from_km: 2, video_id: RIDE, t_from_s: 10, t_to_s: 400 }] });
  // The same road with 1 km more at the start (from 46.5 - 1 km): the assignment stays at the same place, now 3 km in.
  const longer = [...Array.from({ length: 90 }, (_, i) => [10, 46.5 - (90 - i) / 90 / 111.2, 1000]), ...pts];
  const r = await admin('PUT', `tracks/${t.track_id}/gpx`, form(gpx(longer, 'better heights')));
  assert.equal(r.segments.length, 1);
  assert.ok(Math.abs(r.segments[0].from_km - 3) < 0.02, r.segments[0].from_km);
  const detail = await admin('GET', `tracks/${t.track_id}`);
  assert.deepEqual([detail.name, detail.published, detail.gpx_desc], ['Mein Pass', true, 'better heights']);
  assert.equal(store.size, 1, 'the old file is gone');
  const [track] = (await (await get('api/ride/v1/catalog.json')).json()).tracks;
  assert.ok(Math.abs(track.distance - 11000) < 70, track.distance);
  assert.deepEqual(track.segments.map((x) => [Math.round(x.from_m / 100), x.video]), [[0, null], [30, RIDE]]);
  assert.equal((await admin('PUT', `tracks/${t.track_id}/gpx`, form('nope'))).status, 415);
});

// Published only for routes (ADR 0176): the app gets such a video in `track_videos`, never in `routes`, and only while a
// published route in the catalog rides it.
test('a video published only for routes is in track_videos while a published route rides it, and never in routes', async () => {
  const { env, admin, get, form } = setup();
  env.ASSETS = { fetch: async () => new Response('file') }; // the ride's package files, as the build serves them
  await admin('PATCH', `videos/${RIDE}`, { site_published: 2 });
  const catalog = async () => (await get('api/ride/v1/catalog.json')).json();
  let c = await catalog();
  assert.deepEqual([c.routes.map((r) => r.id), c.track_videos], [[], []]);
  assert.equal((await get(`api/videos/${RIDE}/package.zip`)).status, 404);
  const t = await admin('POST', 'tracks', form(gpx(pts), { published: '1' }));
  await admin('PUT', `tracks/${t.track_id}/videos`, { segments: [{ from_km: 2, video_id: RIDE, t_from_s: 10, t_to_s: 400 }] });
  c = await catalog();
  assert.deepEqual(c.routes.map((r) => r.id), []);
  assert.deepEqual(c.track_videos.map((r) => r.id), [RIDE]);
  assert.deepEqual(Object.keys(c.track_videos[0]).filter((k) => ['download', 'overlay', 'title', 'source'].includes(k)).sort(),
    ['download', 'overlay', 'source', 'title']);
  assert.ok(c.sources[c.track_videos[0].source]);
  assert.deepEqual(c.tracks[0].segments.map((s) => s.video), [null, RIDE]);
  assert.equal((await get(`api/videos/${RIDE}/package.zip`)).status, 200);
  assert.equal((await get(`api/videos/${RIDE}`)).status, 404);
  // Published as a video of its own: back in routes.
  await admin('PATCH', `videos/${RIDE}`, { site_published: 1 });
  c = await catalog();
  assert.deepEqual([c.routes.map((r) => r.id), c.track_videos], [[RIDE], []]);
});
