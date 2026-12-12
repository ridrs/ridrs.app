#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-or-later
// ridrs Scenic side of the video2gpx-review skill: wishlist → job → headless run → payload → upload → publish.
//
//   node scenic.mjs pick    [--n 5] [--retry]   first wishlist videos that fit a headless run (queue order), with skip reasons
//   node scenic.mjs prepare <id> [--grow-km K] [--bbox S,W,N,E] [--no-hint] [--keep-hint]
//                                                job + route GPX into <id>/scenic/, prints the video2gpx-yt.sh options; a wider search
//                                                frame than the job's goes to <id>/scenic/frame.json
//   node scenic.mjs payload <id>                 <id>/scenic/<id>.scenic.json from run/ + review/, checked like the server checks it
//   node scenic.mjs upload  <id>                 POST the payload (Lokalisierungsstufe 2), response in <id>/scenic/upload.json
//   node scenic.mjs publish <id>                 site_published = true (refused for hidden videos and opted-out channels)
//   node scenic.mjs state   <id> <status> [note] record the outcome in _wishlist/state.json (picked|running|published|rejected|fix_pending|failed|skipped)
//
// Server: always the online Scenic https://ridrs.app/scenic and its live database (user decision 2026-11-24): the local
// `pnpm dev` database has no wishes. There is no override to localhost.
// Auth (Cloudflare Access): the service token "video2gpx-review" from the macOS keychain (see KEYCHAIN below), or from the
// environment: CF_ACCESS_CLIENT_ID + CF_ACCESS_CLIENT_SECRET, or CF_ACCESS_TOKEN (`cloudflared access token -app=…`).
//
// The payload is built by the app's own code (apps/video2gpx/src/atlas.ts: qcChecks, buildPayload) and checked by the Scenic's own
// validateResult (web/scenic/src/video2gpx.js), both imported from the ridrs_app checkout, so the contract (VIDEO2GPX-INTEGRATION.md
// section 8) has one implementation. Node ≥ 23.6 strips the TypeScript types.
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

// This skill lives in the ridrs_app repo (apps/video2gpx/.claude/skills/<skill>/scripts): APP is the checkout it is in (main or a
// worktree), so payload builder and validator come from the same commit as the skill. The run data stay outside the repo in
// Ridrs/video2gpx-runs (the first folder above the checkout that has it; V2G_RIDRS overrides).
const APP = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../..');
const RIDRS = process.env.V2G_RIDRS ? resolve(process.env.V2G_RIDRS) : (() => {
  for (let d = dirname(APP); d !== dirname(d); d = dirname(d)) if (existsSync(join(d, 'video2gpx-runs'))) return d;
  console.error(`error: no Ridrs folder with video2gpx-runs/ above ${APP}; set V2G_RIDRS`); process.exit(1);
})();
const RUNS = join(RIDRS, 'video2gpx-runs');
// Scenic uploads are made exactly like the app's manual round trip (job file → app → result file → admin upload), so the run uses
// the app's pipeline: the runner worktree video2gpx-app on the main branch of the ridrs_app checkout (the frozen video2gpx-runner
// stays the reference of the snippet tests). REPO is the main checkout; APP_REF the branch the app is built from.
const REPO = join(RIDRS, 'ridrs_app'), APP_REF = 'main', APP_RUNNER = 'video2gpx-app';
const RUNNER = join(RIDRS, 'ridrs_app-worktrees', APP_RUNNER);
const gitShow = (path) => execFileSync('git', ['-C', REPO, 'show', `${APP_REF}:${path}`], { encoding: 'utf8' });
/** the pipeline hash and version of the app as built from APP_REF (rsm/pipeline/frozen.json, src-tauri/tauri.conf.json) */
function appBuild() {
  const frozen = JSON.parse(gitShow('apps/video2gpx/research/route-shape-matching/rsm/pipeline/frozen.json'));
  const conf = JSON.parse(gitShow('apps/video2gpx/src-tauri/tauri.conf.json'));
  return { code_hash: frozen.code_hash, version: conf.version };
}
const BASE = 'https://ridrs.app/scenic';
const STATE = join(RUNS, '_wishlist/state.json');
const MAX_DURATION_S = 4 * 3600; // the Scenic takes at most 14,400 points
// Upload gate (user decision 2026-12-12): a video is uploaded when the frames place it unambiguously (an `uncertain` pipeline verdict
// passes only then) and the track has at most MAX_JUMPS position jumps without a detected cut (atlas.jumpCuts, entered as cuts).
const MAX_JUMPS = 5;
// A gap in the Scenic route longer than this breaks the hint corridor into parts the decoder cannot join (l4nELza3ohQ: 10.6 km).
const HINT_GAP_M = 1000;
const ID = /^[\w-]{11}$/;

const atlas = await import(join(APP, 'apps/video2gpx/src/atlas.ts'));
const scenic = await import(join(APP, 'web/scenic/src/video2gpx.js'));

const die = (msg, code = 1) => { console.error(`error: ${msg}`); process.exit(code); };
const readJ = (p) => JSON.parse(readFileSync(p, 'utf8'));
const out = (x) => console.log(JSON.stringify(x, null, 2));
const dir = (id) => { const d = join(RUNS, id, 'scenic'); mkdirSync(d, { recursive: true }); return d; };

// The service token "video2gpx-review" lives in the macOS keychain (services KEYCHAIN.id / KEYCHAIN.secret), put there by the user
// with `security add-generic-password -a video2gpx-review -s <service> -w`. The environment variables win when set.
const KEYCHAIN = { id: 'ridrs-scenic-cf-access-client-id', secret: 'ridrs-scenic-cf-access-client-secret' };
function keychain(service) {
  try { return execFileSync('security', ['find-generic-password', '-s', service, '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null; }
  catch { return null; }
}
let creds;
function credentials() {
  if (creds) return creds;
  const env = process.env;
  if (env.CF_ACCESS_CLIENT_ID) creds = { id: env.CF_ACCESS_CLIENT_ID, secret: env.CF_ACCESS_CLIENT_SECRET ?? '' };
  else if (env.CF_ACCESS_TOKEN) creds = { token: env.CF_ACCESS_TOKEN };
  else {
    const id = keychain(KEYCHAIN.id), secret = id && keychain(KEYCHAIN.secret);
    if (id && secret) creds = { id, secret };
  }
  if (!creds) die(`no Cloudflare Access credentials for ${BASE}: put the service token in the keychain (${KEYCHAIN.id}, ${KEYCHAIN.secret}) or set CF_ACCESS_CLIENT_ID + CF_ACCESS_CLIENT_SECRET or CF_ACCESS_TOKEN`);
  return creds;
}

function headers(write) {
  const c = credentials();
  const h = { accept: 'application/json' };
  if (c.id) {
    h['CF-Access-Client-Id'] = c.id;
    h['CF-Access-Client-Secret'] = c.secret;
  }
  if (c.token) h['cf-access-token'] = c.token;
  // The CSRF guard (src/auth.js sameOriginWrite) wants this site's own Origin on writes. It protects browsers that carry the
  // Access cookie; this client carries none, so it states the origin it writes to.
  if (write) { h.origin = new URL(BASE).origin; h['content-type'] = 'application/json'; }
  return h;
}
async function api(method, path, body) {
  const res = await fetch(`${BASE}/api/admin/${path}`, { method, headers: headers(method !== 'GET'), redirect: 'manual', body: body == null ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  // Access answers a token it does not accept with a redirect to its login page (an HTML page with status 200 if followed).
  if (res.status >= 300 && res.status < 400 || /text\/html/.test(res.headers.get('content-type') ?? ''))
    die(`${method} ${path}: Cloudflare Access did not accept the service token (HTTP ${res.status} → login page). Check that the /api/admin application has a policy with action "Service Auth" that includes this token.`);
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok) { const e = new Error(`${method} ${path}: HTTP ${res.status} ${typeof data === 'object' ? data.error ?? '' : String(data).slice(0, 200)}`); e.status = res.status; e.data = data; throw e; }
  return data;
}

const loadState = () => (existsSync(STATE) ? readJ(STATE) : {});
function setState(id, status, note) {
  const s = loadState();
  s[id] = { ...(s[id] ?? {}), status, note: note ?? null, at: new Date().toISOString(), base: BASE };
  mkdirSync(dirname(STATE), { recursive: true });
  writeFileSync(STATE, JSON.stringify(s, null, 2) + '\n');
}

// ------------------------------------------------------------------ pick

async function pick(args) {
  const n = +(args[args.indexOf('--n') + 1] || 0) || 1, retry = args.includes('--retry');
  const q = await api('GET', 'queue'), st = loadState(), picks = [], skipped = [];
  for (const w of q) {
    if (picks.length >= n) break;
    const id = w.video_id, why = (reason) => skipped.push({ id, title: w.title, reason });
    const prev = st[id];
    // picked / running: an interrupted earlier attempt, taken up again (the run script resumes finished steps)
    if (prev && !retry && !['picked', 'running'].includes(prev.status)) { why(`already ${prev.status} on ${prev.at.slice(0, 10)}${prev.note ? `: ${prev.note}` : ''}`); continue; }
    if (w.duration_s && w.duration_s > MAX_DURATION_S) { why(`longer than 4 h (${Math.round(w.duration_s / 60)} min)`); continue; }
    const v = await api('GET', `videos/${id}`);
    if (v.hidden) { why('hidden in the admin'); continue; }
    if (v.channel?.optout) { why('channel opted out'); continue; }
    const job = atlas.parseJob(JSON.stringify(await api('GET', `videos/${id}/video2gpx-job.json`)));
    if (!job.bbox) { why('job has no search area (no route, no pin)'); continue; }
    picks.push({ id, position: w.position, votes: w.votes, priority: w.priority, title: w.title, channel: w.channel, place: w.place, country: w.country,
      duration_min: w.duration_s ? Math.round(w.duration_s / 60) : null, route_level: job.route_level, loc_level: w.loc_level });
  }
  out({ base: BASE, queue_open: q.length, picks, skipped });
}

// ------------------------------------------------------------------ prepare

const box = (b) => (b ? b.join(',') : null);
const KM_PER_DEG = 111.32;
/** [S, W, N, E] grown by km on every side, rounded outwards to 6 decimals */
function growBox([s, w, n, e], km) {
  const dLat = km / KM_PER_DEG, dLon = km / (KM_PER_DEG * Math.cos((((s + n) / 2) * Math.PI) / 180));
  const dn = (x) => Math.floor(x * 1e6) / 1e6, up = (x) => Math.ceil(x * 1e6) / 1e6;
  return [dn(s - dLat), dn(w - dLon), up(n + dLat), up(e + dLon)];
}
const unionBox = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
const distM = ([la1, lo1], [la2, lo2]) => {
  const k = Math.cos((((la1 + la2) / 2) * Math.PI) / 180);
  return Math.hypot((lo2 - lo1) * k, la2 - la1) * KM_PER_DEG * 1000;
};
/** gaps between consecutive points of the route GPX longer than HINT_GAP_M: [{i, m, from, to}] ([lat, lon]) */
function hintGaps(text) {
  const gaps = [];
  for (const line of gpxLines(text))
    for (let i = 1; i < line.length; i++) { const m = distM(line[i - 1], line[i]); if (m > HINT_GAP_M) gaps.push({ i, m: Math.round(m), from: line[i - 1], to: line[i] }); }
  return gaps;
}
const argVal = (args, name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

async function prepare(id, args) {
  const d = dir(id);
  const job = await api('GET', `videos/${id}/video2gpx-job.json`);
  writeFileSync(join(d, 'job.json'), JSON.stringify(job, null, 2) + '\n');
  const plan = atlas.jobPlan(atlas.parseJob(JSON.stringify(job)));
  const opts = [], notes = [];
  if (!plan.bbox) die('the job has no search area: ask the user for one, or skip the video');
  // The search frame may be wider than the job's (user decision 2026-12-12), e.g. when the drive leaves a pin-based frame. The wider
  // frame is recorded in frame.json: `payload` accepts points outside the job's frame only inside it, and `upload` then confirms them
  // to the Scenic (?outside_bbox=1, stored as bbox_override with the token's identity).
  const growKm = argVal(args, '--grow-km'), extra = argVal(args, '--bbox');
  let frame = plan.bbox;
  if (growKm != null) { if (!(+growKm > 0)) die('--grow-km needs a positive number of km'); frame = growBox(frame, +growKm); }
  if (extra != null) { const b = extra.split(',').map(Number); if (b.length !== 4 || b.some((x) => !Number.isFinite(x)) || b[0] >= b[2] || b[1] >= b[3]) die('--bbox needs S,W,N,E'); frame = unionBox(frame, b); }
  const framePath = join(d, 'frame.json');
  if (frame !== plan.bbox) {
    writeFileSync(framePath, JSON.stringify({ job_bbox: plan.bbox, bbox: frame, grow_km: growKm != null ? +growKm : null, extra_bbox: extra ?? null, at: new Date().toISOString() }, null, 2) + '\n');
    notes.push(`search frame widened beyond the job's (${box(plan.bbox)} → ${box(frame)}), recorded in ${framePath}`);
  } else rmSync(framePath, { force: true });
  opts.push('--bbox', box(frame));
  if (plan.start_frame) opts.push('--start-bbox', box(plan.start_frame));
  if (plan.end_frame) opts.push('--end-bbox', box(plan.end_frame));
  let gaps = [];
  if (plan.hint) {
    const res = await fetch(plan.hint.url, { headers: headers(false) });
    if (!res.ok) die(`route GPX ${plan.hint.url}: HTTP ${res.status}`);
    const gpx = await res.text();
    writeFileSync(join(d, 'route.gpx'), gpx);
    gaps = hintGaps(gpx);
    // A gap breaks the corridor apart: the decoder then has to jump between the parts (l4nELza3ohQ). Without the hint the run searches
    // the whole frame; start and end frame of the route stay.
    const drop = args.includes('--no-hint') || (gaps.length && !args.includes('--keep-hint'));
    if (gaps.length) notes.push(`Scenic route has ${gaps.length} gap(s) > ${HINT_GAP_M} m (longest ${Math.max(...gaps.map((g) => g.m))} m)${drop ? ': run without the hint' : ''}`);
    if (drop) opts.push('--no-hint');
    else opts.push('--hint', join(d, 'route.gpx'), '--hint-buffer-m', String(plan.hint.buffer_m));
  } else opts.push('--no-hint');
  opts.push('--vehicle', plan.vehicle);
  if (job.country) opts.push('--country', job.country);
  opts.push('--runner', APP_RUNNER, '--update', '--ref', APP_REF); // the app's pipeline, see RUNNER
  const pjPath = join(RUNS, id, 'run', 'project.json');
  if (existsSync(pjPath)) {
    const pj = readJ(pjPath), h = String(pj.pipeline_hash ?? pj.code_hash ?? '');
    if (h && h !== appBuild().code_hash) opts.push('--fresh'); // an earlier run of other pipeline code: its steps are not reused
  }
  opts.push('--fine-dem'); // always load the finer elevation models along the route (user decision 2026-11-24)
  out({ id, url: job.url, title: job.title, duration_s: job.duration_s, route_level: job.route_level, job: join(d, 'job.json'), notes, hint_gaps: gaps, options: opts,
    command: ['./video2gpx-yt.sh', id, ...opts].map((x) => (/[\s,]/.test(x) && !/^[\d.,-]+$/.test(x) ? `"${x}"` : x)).join(' ') });
}

// ------------------------------------------------------------------ payload

function gpxLines(text) {
  const lines = [];
  for (const seg of text.split(/<\/?(?:trkseg|rte)\b[^>]*>/)) {
    const pts = [...seg.matchAll(/<(?:trkpt|rtept)\b[^>]*?\blat="([-\d.]+)"[^>]*?\blon="([-\d.]+)"|<(?:trkpt|rtept)\b[^>]*?\blon="([-\d.]+)"[^>]*?\blat="([-\d.]+)"/g)]
      .map((m) => (m[1] ? [+m[1], +m[2]] : [+m[4], +m[3]]));
    if (pts.length > 1) lines.push(pts);
  }
  return lines;
}

/** height of an elevation profile {s0, ds, z} at arc length s, linear (the app's ridePanel.zAt) */
function zAt(pr, s) {
  const x = (s - pr.s0) / pr.ds, i = Math.max(0, Math.min(pr.z.length - 2, Math.floor(x))), f = Math.max(0, Math.min(1, x - i));
  return pr.z[i] * (1 - f) + pr.z[i + 1] * f;
}

async function payload(id) {
  const d = dir(id), run = join(RUNS, id, 'run'), rev = join(RUNS, id, 'review');
  for (const f of [join(d, 'job.json'), join(run, 'route_points.json'), join(run, 'project.json'), join(rev, 'verdicts.json'), join(rev, 'scenic-qc.json')])
    if (!existsSync(f)) die(`missing ${f}`);
  const jobText = readFileSync(join(d, 'job.json'), 'utf8'), job = atlas.parseJob(jobText), rawJob = JSON.parse(jobText);
  const rp = readJ(join(run, 'route_points.json')), pj = readJ(join(run, 'project.json'));
  const verdicts = readJ(join(rev, 'verdicts.json')), sq = readJ(join(rev, 'scenic-qc.json'));

  // the skill's success gate: nothing the frames proved wrong, the video placed unambiguously, at most MAX_JUMPS jumps
  const problems = [];
  const wrong = verdicts.filter((v) => v.verdict === 'wrong');
  if (wrong.length) problems.push(`spots judged wrong: ${wrong.map((v) => v.spot).join(', ')}`);
  const controls = verdicts.filter((v) => /^K/.test(v.spot)), okControls = controls.filter((v) => v.verdict === 'correct');
  if (!okControls.length) problems.push('no control spot judged correct');
  const unchecked = verdicts.filter((v) => !['wrong', 'correct', 'correct_uncertain', 'unclear'].includes(v.verdict));
  if (unchecked.length) problems.push(`spots not judged yet: ${unchecked.map((v) => v.spot).join(', ')}`);
  // An `uncertain` verdict passes only when the frames place the whole drive (user decision 2026-12-12): every spot correct or
  // correct_uncertain (none wrong, none unclear), a control spot correct, start, turn and end viewed. The verdict item is then
  // overridden with that note, which goes into the payload's checklist.
  // Editor overrides (user decision 2026-12-12): scenic-qc.json may carry `overrides: { <check id>: "<note>" }` for a blocking QC
  // check the maintainer accepted in the chat, as an editor does in the app's checklist. Only the maintainer's yes puts a note there.
  const vw = sq.viewed ?? {}, overrides = Object.fromEntries(Object.entries(sq.overrides ?? {}).filter(([k, n]) => k !== 'verdict' && String(n ?? '').trim()));
  if (rp.verdict !== 'confident') {
    const unclear = verdicts.filter((v) => v.verdict === 'unclear');
    const placed = rp.verdict === 'uncertain' && !wrong.length && !unclear.length && !unchecked.length && okControls.length && vw.start && vw.turn && vw.end;
    if (placed) overrides.verdict = `Frame-Review: eindeutig lokalisiert, ${verdicts.length} Stellen geprüft (${okControls.length} Kontrollstellen richtig), keine falsch oder unklar; Anfang, Kehre/Kreuzung und Ende angesehen.`;
    else problems.push(`pipeline verdict is ${rp.verdict} (${rp.verdict_basis}) and the frames do not place it unambiguously${unclear.length ? ` (unclear: ${unclear.map((v) => v.spot).join(', ')})` : ''}`);
  }

  const points = rp.points, standstills = (rp.standstills ?? []).map((s) => (Array.isArray(s) ? s : [s.t0, s.t1]));
  const cutTimes = rp.cuts?.times ?? [], introEnd = rp.cuts?.intro_end ?? null;
  const span = atlas.defaultSpan(points, introEnd);
  const v = vw;
  const state = { result: 'headless', t_start: sq.t_start ?? span.t_start, t_end: sq.t_end ?? span.t_end, overrides,
    cuts_checked: sq.cuts_checked ?? [], viewed: { start: !!v.start, turn: !!v.turn, end: !!v.end },
    note: [sq.note, `Headless (video2gpx-yt.sh) und Frame-Review (Skill video2gpx-review). Angesehen: Anfang ${v.start || '–'}; Kehre/Kreuzung ${v.turn || '–'}; Ende ${v.end || '–'}.`].filter(Boolean).join(' ') };
  const hintLines = existsSync(join(d, 'route.gpx')) ? gpxLines(readFileSync(join(d, 'route.gpx'), 'utf8')) : null;
  // elevation (user decision 2026-11-24): the track always carries heights, from run/elevation_profile.json (`rsm.pipeline profile`,
  // made after --fine-dem), the same profile the app passes as eleAt; a profile older than the result is stale
  const profPath = join(run, 'elevation_profile.json');
  let prof = null, elevState = 'missing';
  if (!existsSync(profPath)) problems.push('no elevation profile: run `python -m rsm.pipeline profile --out <run> --dest <run>/elevation_profile.json --dem-dir <dem>` after --fine-dem');
  else if (statSync(profPath).mtimeMs < statSync(join(run, 'refine', 'result.npz')).mtimeMs) { problems.push('elevation profile is older than the result: make it again'); elevState = 'stale'; }
  else { prof = readJ(profPath); elevState = 'current'; }
  const items = atlas.qcChecks({ verdict: rp.verdict, points, standstills, cutTimes, hintLines, hasRoute: !!job.route_gpx, state,
    elevation: { state: elevState, source: prof?.source ?? null } });
  const table = items.map((i) => ({ id: i.id, ok: i.ok, blocking: i.blocking, detail: i.detail }));
  for (const i of items) if (i.blocking && !i.ok && !i.overridden) problems.push(`QC ${i.id}: ${i.detail}`);
  const jumps = state.t_start != null && state.t_end != null ? atlas.jumpCuts(points, cutTimes, state.t_start, state.t_end) : [];
  if (jumps.length > MAX_JUMPS) problems.push(`${jumps.length} position jumps without a detected cut (at most ${MAX_JUMPS}): ${jumps.map((j) => `${Math.round(j.t)} s ${j.m} m`).join(', ')}`);
  // the same pipeline as the app: a run made by other pipeline code (e.g. the frozen test runner) is not uploaded
  const build = appBuild(), runHash = String(pj.pipeline_hash ?? pj.code_hash ?? '');
  if (runHash !== build.code_hash) problems.push(`run made by pipeline ${runHash}, the app (${APP_REF}) has ${build.code_hash}: run it again with the options of "prepare" (--runner ${APP_RUNNER} --update --ref ${APP_REF} --fresh)`);
  if (problems.length) { out({ id, ready: false, problems, qc: table }); process.exit(2); }

  const p = atlas.buildPayload({ job, verdict: rp.verdict, verdict_basis: rp.verdict_basis, points, standstills, cutTimes,
    pipeline_hash: String(pj.pipeline_hash ?? pj.code_hash ?? ''), vehicle: String(pj.effective?.vehicle ?? 'auto'),
    offset_m: typeof pj.effective?.offset_m === 'number' ? pj.effective.offset_m : null, app_version: build.version,
    state, items, eleAt: (a) => zAt(prof, a) });
  if (!p.e) die('the elevation profile does not cover every point of the track (arc_m outside the profile)');
  // the server's own check (bbox, speeds, cuts, size); points outside the job's frame pass only inside the frame of `prepare --grow-km
  // / --bbox` (frame.json), never beyond it
  const framePath = join(d, 'frame.json'), frame = existsSync(framePath) ? readJ(framePath).bbox : null;
  const inFrame = ([lon, lat]) => lat >= frame[0] && lat <= frame[2] && lon >= frame[1] && lon <= frame[3];
  let checked;
  try { checked = scenic.validateResult(p, rawJob, { durationS: rawJob.duration_s, allowOutsideBbox: !!frame }); }
  catch (e) { out({ id, ready: false, problems: [`Scenic would refuse it: ${e.message}`], extra: e.extra ?? null, qc: table }); process.exit(2); }
  if (checked.outside) {
    const beyond = p.t.filter((_, k) => !inFrame(p.c[k]));
    if (beyond.length) { out({ id, ready: false, problems: [`${beyond.length} points (${beyond[0]}–${beyond.at(-1)} s) lie outside the widened search frame ${box(frame)}`], qc: table }); process.exit(2); }
  }
  const text = JSON.stringify(p);
  if (text.length > scenic.MAX_RESULT_BYTES) { out({ id, ready: false, problems: ['payload larger than 1.5 MB'] }); process.exit(2); }
  const file = join(d, atlas.payloadName(job));
  writeFileSync(file, text);
  // what `upload` has to confirm to the Scenic; written with the payload, so a stale one never goes with another file
  writeFileSync(join(d, 'gate.json'), JSON.stringify({ file, outside_bbox: checked.outside ? { ...checked.outside, frame } : null,
    verdict_override: overrides.verdict ?? null, jumps: jumps.map(({ t, m }) => ({ t, m })) }, null, 2) + '\n');
  const agree = items.find((i) => i.id === 'route_agreement')?.value ?? null;
  out({ id, ready: true, file, points: p.t.length, t_start: p.t_start, t_end: p.t_end, route_km: p.route_km, coverage: p.coverage,
    confidence_mean: p.confidence_mean, route_agreement: agree, route_offer: !agree || agree.median_m > scenic.ROUTE_OFFER_M, qc: table,
    outside_bbox: checked.outside, verdict_override: overrides.verdict ?? null, jumps: jumps.map(({ t, m }) => ({ t, m })), elevation: { source: prof.source, ascent_m: prof.ascent_m, min_m: Math.min(...p.e), max_m: Math.max(...p.e) } });
}

// ------------------------------------------------------------------ upload / publish

async function upload(id) {
  const d = dir(id), job = atlas.parseJob(readFileSync(join(d, 'job.json'), 'utf8')), file = join(d, atlas.payloadName(job));
  const gatePath = join(d, 'gate.json');
  if (!existsSync(file) || !existsSync(gatePath)) die(`missing ${file} or ${gatePath}: run "payload ${id}" first`);
  if (statSync(gatePath).mtimeMs < statSync(file).mtimeMs) die(`${gatePath} is older than the payload: run "payload ${id}" again`);
  const gate = readJ(gatePath);
  // points outside the job's frame were accepted by `payload` inside the widened frame of `prepare`: confirm them to the Scenic
  const r = await api('POST', `videos/${id}/video2gpx${gate.outside_bbox ? '?outside_bbox=1' : ''}`, readFileSync(file, 'utf8'));
  writeFileSync(join(d, 'upload.json'), JSON.stringify({ base: BASE, at: new Date().toISOString(), outside_bbox: gate.outside_bbox, response: r }, null, 2) + '\n');
  out({ id, base: BASE, outside_bbox: gate.outside_bbox, response: r });
}

async function publish(id) {
  const v = await api('GET', `videos/${id}`);
  if (v.hidden) die('the video is hidden in the admin: not published');
  if (v.channel?.optout) die('the channel opted out: not published');
  const loc = v.localization?.loc_level ?? v.loc_level ?? null;
  if (loc != null && loc > 2) die(`Lokalisierungsstufe is ${loc}, not 2 or 1: upload first`);
  if (v.site_published) { out({ id, site_published: true, changed: false }); return; }
  const r = await api('PATCH', `videos/${id}`, { site_published: true });
  out({ id, base: BASE, site_published: true, changed: true, response: r, public: `${BASE}/#v=${id}` });
}

// ------------------------------------------------------------------ main

const [cmd, id, ...rest] = process.argv.slice(2);
const needId = () => { if (!ID.test(id || '')) die('a YouTube id (11 characters) is needed'); };
try {
  if (cmd === 'pick') await pick([id, ...rest].filter(Boolean));
  else if (cmd === 'prepare') { needId(); await prepare(id, rest); }
  else if (cmd === 'payload') { needId(); await payload(id); }
  else if (cmd === 'upload') { needId(); await upload(id); }
  else if (cmd === 'publish') { needId(); await publish(id); }
  else if (cmd === 'state') { needId(); if (!rest[0]) die('status missing'); setState(id, rest[0], rest.slice(1).join(' ') || null); out(loadState()[id]); }
  else die('usage: scenic.mjs pick|prepare|payload|upload|publish|state …');
} catch (e) {
  if (e.cause?.code === 'ECONNREFUSED') die(`Scenic not reachable at ${BASE}: check the network and stop; do not fall back to a local server`);
  die(e.data ? `${e.message}\n${JSON.stringify(e.data)}` : e.message);
}
