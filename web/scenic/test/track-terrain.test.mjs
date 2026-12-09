// SPDX-License-Identifier: AGPL-3.0-or-later
// node --test test/ — the terrain around a route as the app downloads it with the route's GPX (ridrs_app ADR 0163,
// docs/formats/ridrs-route-terrain-v1.md): uploaded in parts by the route editor (a terrain may be larger than one request),
// checked against the route, kept in R2, listed in the catalog's `download.terrain` and served, also from where a download stopped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import worker from '../src/worker.js';
import { handleAdmin, HttpError } from '../src/admin.js';
import { makeD1 } from './d1-shim.mjs';

const BASE = 'https://ridrs.example.org/scenic', WHO = { email: 'editor@example.org', via: 'dev' };

// 10 km due north from (46.5, 10.0): its haversine length is 10 000 m within a metre.
const N = 901;
const pts = Array.from({ length: N }, (_, i) => [10, 46.5 + (i * 10) / (N - 1) / 111.195, 1000 + i * 0.5]);
const gpx = (p) => `<?xml version="1.0"?>
<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><metadata><desc>Heights: test</desc></metadata>
<trk><name>Testpass</name><trkseg>${p.map(([lo, la, e]) => `<trkpt lat="${la}" lon="${lo}"><ele>${e}</ele></trkpt>`).join('')}</trkseg></trk></gpx>`;

/** A PMTiles v3 file with the terrain's metadata and `pad` bytes standing in for its tiles. */
function terrainFile({ length_m = 10000, format = 'ridrs-route-terrain', pad = 1000 } = {}) {
  const meta = gzipSync(JSON.stringify({ format, version: 1, encoding: 'terrain-rgb',
    zooms: [{ zoom: 10, corridor_m: 40000 }, { zoom: 15, corridor_m: 1000 }],
    sources: [{ name: 'glo30', tiles: 3, attribution: 'Copernicus GLO-30 © DLR/ESA', licence: 'Copernicus' },
      { name: 'at_als_dtm', tiles: 9, attribution: 'ALS DTM © BEV', licence: 'CC-BY-4.0' }],
    length_m, generator: 'test' }));
  const header = new Uint8Array(127), view = new DataView(header.buffer);
  header.set(new TextEncoder().encode('PMTiles'));
  header[7] = 3;
  view.setBigUint64(24, 127n, true); // metadata offset
  view.setBigUint64(32, BigInt(meta.length), true); // metadata length
  header[97] = 2; // internal compression: gzip
  header[99] = 2; // tile type: png
  header[100] = 10; header[101] = 15;
  const out = new Uint8Array(127 + meta.length + pad);
  out.set(header);
  out.set(meta, 127);
  for (let i = 0; i < pad; i++) out[127 + meta.length + i] = i % 251;
  return out;
}

/** An R2 bucket in memory with the parts of multipart uploads and ranged reads. */
function bucket() {
  const store = new Map(), uploads = new Map();
  const slice = (bytes, range) => (range ? bytes.slice(range.offset ?? 0, range.length != null ? (range.offset ?? 0) + range.length : undefined) : bytes);
  const object = (key, bytes, range) => ({ key, size: bytes.length, body: new Blob([slice(bytes, range)]).stream(),
    arrayBuffer: async () => slice(bytes, range).buffer, range });
  const multipart = (key, uploadId) => ({ key, uploadId,
    uploadPart: async (partNumber, value) => {
      const bytes = new Uint8Array(value instanceof ReadableStream ? await new Response(value).arrayBuffer() : value);
      uploads.get(uploadId).set(partNumber, bytes);
      return { partNumber, etag: createHash('md5').update(bytes).digest('hex') };
    },
    complete: async (parts) => {
      const got = uploads.get(uploadId);
      const bytes = Buffer.concat(parts.sort((a, b) => a.partNumber - b.partNumber).map((p) => got.get(p.partNumber)));
      store.set(key, new Uint8Array(bytes));
      uploads.delete(uploadId);
      return object(key, store.get(key));
    },
    abort: async () => { uploads.delete(uploadId); } });
  return {
    store,
    put: async (k, v) => { store.set(k, new Uint8Array(v)); },
    get: async (k, opts) => (store.has(k) ? object(k, store.get(k), opts?.range) : null),
    head: async (k) => (store.has(k) ? { key: k, size: store.get(k).length } : null),
    delete: async (k) => { store.delete(k); },
    createMultipartUpload: async (key) => { const id = `u${uploads.size + 1}-${key}`; uploads.set(id, new Map()); return multipart(key, id); },
    resumeMultipartUpload: (key, uploadId) => multipart(key, uploadId),
  };
}

function setup() {
  const DB = makeD1();
  const IMAGES = bucket();
  const env = { DB, ASSETS: { fetch: async () => new Response('', { status: 404 }) }, BASE_PATH: '/scenic', IMAGES };
  const admin = async (method, path, body) => {
    const init = { method };
    if (body instanceof FormData || body instanceof Uint8Array) init.body = body;
    else if (body) { init.body = JSON.stringify(body); init.headers = { 'content-type': 'application/json' }; }
    const res = await handleAdmin(new Request(`http://localhost:8788/scenic/api/admin/${path}`, init), env, WHO, null).catch((err) => {
      if (err instanceof HttpError) return new Response(JSON.stringify({ error: err.message, status: err.status }), { status: err.status });
      throw err;
    });
    return res.json();
  };
  const get = (path, headers = {}) => worker.fetch(new Request(`${BASE}/${path}`, { headers }), env, null);
  const form = (text, fields = {}) => {
    const f = new FormData();
    f.set('file', new File([text], 'testpass.gpx', { type: 'application/gpx+xml' }));
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    return f;
  };
  /** Uploads a terrain as the route editor does: begun, in parts of `part_size`, finished. */
  const upload = async (id, bytes, partSize) => {
    const begun = await admin('POST', `tracks/${id}/terrain`);
    if (begun.error) return begun;
    const size = partSize ?? begun.part_size, parts = [];
    for (let n = 1, at = 0; at < bytes.length; n++, at += size) {
      parts.push(await admin('PUT', `tracks/${id}/terrain/${n}?key=${encodeURIComponent(begun.key)}&upload=${encodeURIComponent(begun.upload_id)}`,
        bytes.slice(at, at + size)));
    }
    return admin('POST', `tracks/${id}/terrain/done`, { key: begun.key, upload_id: begun.upload_id, parts });
  };
  return { env, store: IMAGES.store, admin, get, form, upload };
}

const catalogTrack = async (get) => (await (await get('api/ride/v1/catalog.json')).json()).tracks[0];

test('a terrain uploaded in parts is checked, kept and listed with the route in the catalog', async () => {
  const { admin, get, form, upload } = setup();
  const t = await admin('POST', 'tracks', form(gpx(pts), { published: '1' }));
  const bytes = terrainFile({ pad: 3000 });
  const done = await upload(t.track_id, bytes, 1200);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  assert.deepEqual([done.terrain_bytes, done.terrain_sha256], [bytes.length, sha256]);

  const track = await catalogTrack(get);
  assert.deepEqual(track.download.terrain, {
    url: `${BASE}/api/tracks/${t.track_id}/terrain.pmtiles?h=${sha256.slice(0, 12)}`,
    format: 'ridrs-route-terrain', size: bytes.length, sha256, zooms: [10, 15],
    attribution: 'Copernicus GLO-30 © DLR/ESA · ALS DTM © BEV',
  });
  const detail = await admin('GET', `tracks/${t.track_id}`);
  assert.equal(detail.terrain_bytes, bytes.length);
});

test('the terrain is served whole, and from where a download stopped', async () => {
  const { admin, get, form, upload } = setup();
  const t = await admin('POST', 'tracks', form(gpx(pts), { published: '1' }));
  const bytes = terrainFile();
  await upload(t.track_id, bytes);
  const whole = await get(`api/tracks/${t.track_id}/terrain.pmtiles`);
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get('content-length'), String(bytes.length));
  assert.deepEqual(new Uint8Array(await whole.arrayBuffer()), bytes);
  const rest = await get(`api/tracks/${t.track_id}/terrain.pmtiles`, { range: 'bytes=500-' });
  assert.equal(rest.status, 206);
  assert.equal(rest.headers.get('content-range'), `bytes 500-${bytes.length - 1}/${bytes.length}`);
  assert.deepEqual(new Uint8Array(await rest.arrayBuffer()), bytes.slice(500));
  // Not published: not served.
  await admin('PATCH', `tracks/${t.track_id}`, { published: false });
  assert.equal((await get(`api/tracks/${t.track_id}/terrain.pmtiles`)).status, 404);
});

test('a terrain of another route or of another format is refused and not kept', async () => {
  const { store, admin, get, form, upload } = setup();
  const t = await admin('POST', 'tracks', form(gpx(pts), { published: '1' }));
  const other = await upload(t.track_id, terrainFile({ length_m: 12000 }));
  assert.equal(other.status, 422);
  assert.match(other.error, /12\.0 km/);
  assert.equal((await upload(t.track_id, terrainFile({ format: 'something-else' }))).status, 422);
  assert.equal((await upload(t.track_id, new TextEncoder().encode('not a pmtiles file'))).status, 422);
  assert.equal([...store.keys()].filter((k) => k.startsWith('terrain/')).length, 0);
  assert.equal((await catalogTrack(get)).download.terrain, undefined);
});

test('a new terrain replaces the old one, a new GPX drops it, and it can be removed', async () => {
  const { store, admin, get, form, upload } = setup();
  const t = await admin('POST', 'tracks', form(gpx(pts), { published: '1' }));
  await upload(t.track_id, terrainFile({ pad: 10 }));
  await upload(t.track_id, terrainFile({ pad: 20 }));
  const terrains = () => [...store.keys()].filter((k) => k.startsWith('terrain/'));
  assert.equal(terrains().length, 1, 'the old terrain is gone');

  await admin('DELETE', `tracks/${t.track_id}/terrain`);
  assert.equal(terrains().length, 0);
  assert.equal((await catalogTrack(get)).download.terrain, undefined);

  await upload(t.track_id, terrainFile());
  // The terrain was made around the old line: a new GPX leaves the route without one.
  const shifted = pts.map(([lo, la, e]) => [lo + 0.001, la, e]);
  await admin('PUT', `tracks/${t.track_id}/gpx`, form(gpx(shifted)));
  assert.equal(terrains().length, 0);
  assert.equal((await catalogTrack(get)).download.terrain, undefined);
  assert.equal((await get(`api/tracks/${t.track_id}/terrain.pmtiles`)).status, 404);
});
