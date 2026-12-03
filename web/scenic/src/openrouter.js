// SPDX-License-Identifier: AGPL-3.0-or-later
// Calls to OpenRouter (ridrs_app ADR 0133), made only on the admin's buttons: the AI pictures (src/pictures.js) and the names of
// summits (src/summit-names.js). Every call is counted before it is sent (picture_call, migration 0013) and never repeated by
// itself. `fail(status, message)` throws.
const API = 'https://openrouter.ai/api/v1/';
/** Only providers that neither collect nor keep the data. */
const PROVIDER = { data_collection: 'deny', zdr: true };
export const MODEL = { prompt: 'google/gemini-3.6-flash', hero: 'google/gemini-nano-banana-2.1', names: 'google/gemini-4-hydrogen' };
/**
 * Version of the rules a call was made with: for prompt and hero those in src/pictures.js and site/lib/picture-prompt.js (1 and 2
 * were the pilot's), for names those in src/summit-names.js (1 gave the model the summit's height and had no height check).
 */
export const VERSION = { prompt: 3, hero: 3, names: 2 };
/** Calls per UTC day. */
export const LIMITS = { prompt: 100, hero: 40, names: 100 };
const LABEL = { prompt: 'Prompts', hero: 'Bilder', names: 'Namensanfragen' };

export const today = () => new Date().toISOString().slice(0, 10);

/** Counts a call and returns its id. Check and insert are one statement, so two clicks at once cannot both take the last one. */
async function count(env, who, id, kind, model, prompt, fail) {
  const r = await env.DB.prepare(`INSERT INTO picture_call (video_id, kind, model, prompt, prompt_version, who, at)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE (SELECT count(*) FROM picture_call WHERE kind = ?2 AND substr(at, 1, 10) = ?8) < ?9`)
    .bind(id, kind, model, prompt, VERSION[kind], who, new Date().toISOString(), today(), LIMITS[kind]).run();
  if (!r.meta.changes) fail(429, `Tageslimit erreicht: ${LIMITS[kind]} ${LABEL[kind]} (neuer Tag um 0 Uhr UTC)`);
  return r.meta.last_row_id;
}

/** One counted call to OpenRouter with `model` (the kind's own by default); its answer when it worked. */
export async function call(env, who, id, kind, path, body, fail, model = MODEL[kind]) {
  if (!env.OPENROUTER_API_KEY) fail(501, 'Das Secret OPENROUTER_API_KEY fehlt');
  const number = await count(env, who, id, kind, model, body.prompt ?? null, fail);
  // redirect manual: fetch would send the key on to the redirect's target.
  const res = await fetch(API + path, { method: 'POST', redirect: 'manual', body: JSON.stringify({ ...body, model, provider: PROVIDER }),
    headers: { authorization: `Bearer ${env.OPENROUTER_API_KEY}`, 'content-type': 'application/json' } }).catch(() => null);
  if (!res) fail(502, 'OpenRouter war nicht erreichbar. Der Aufruf kann trotzdem Geld gekostet haben: zuerst bei OpenRouter nachsehen');
  if (!res.ok) {
    const reason = await res.json().then((x) => String(x.error?.message ?? ''), () => '');
    fail(502, `OpenRouter hat abgelehnt (${res.status})${reason ? `: ${reason.replaceAll(env.OPENROUTER_API_KEY, '…').slice(0, 300)}` : ''}`);
  }
  return { number, res };
}

/**
 * The models that make pictures and have an endpoint that keeps no data (the only ones PROVIDER lets through), as { id, name },
 * the hero's default first, the others by name; null when OpenRouter's lists cannot be read. Both lists are public: no key is sent.
 */
export async function imageModels() {
  const get = (path) => fetch(API + path, { redirect: 'manual' }).then((r) => (r.ok ? r.json() : null), () => null);
  const [models, zdr] = await Promise.all([get('models?output_modalities=image'), get('endpoints/zdr')]);
  if (!Array.isArray(models?.data) || !Array.isArray(zdr?.data)) return null;
  const private_ = new Set(zdr.data.map((e) => e.model_id));
  return models.data.filter((m) => m.architecture?.output_modalities?.includes('image') && private_.has(m.id))
    .map((m) => ({ id: String(m.id), name: String(m.name ?? m.id) }))
    .sort((a, b) => (b.id === MODEL.hero) - (a.id === MODEL.hero) || a.name.localeCompare(b.name));
}

/** The text model's JSON answer to `system` and `user` in the form of `schema` (null when it is no JSON), and what it cost. */
export async function askJson(env, who, id, kind, { system, user, name, schema, maxTokens = 4000 }, fail) {
  const { res } = await call(env, who, id, kind, 'chat/completions', {
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    max_tokens: maxTokens, reasoning: { effort: 'low', exclude: true },
    response_format: { type: 'json_schema', json_schema: { name, strict: true, schema } } }, fail);
  const data = await res.json().catch(() => null);
  let answer = null;
  try { answer = JSON.parse(data.choices[0].message.content); } catch { /* the caller checks it */ }
  return { answer, cost: data?.usage?.cost ?? null };
}
