// SPDX-License-Identifier: AGPL-3.0-or-later
// D1 limits each row to 2 MB. edit_log stores BOTH the previous and the new sync.
// A normalized track contains only ASCII keys and numbers, so slicing by character is byte exact.
const PART_BYTES = 500_000;

/** The caller batches these immutable parts with sync_track and the undo entry. */
export function storeTrack(env, hash, json) {
  const writes = [];
  if (json.length <= PART_BYTES) return { json, writes };
  const insert = env.DB.prepare('INSERT OR IGNORE INTO sync_track_part (hash, part, json) VALUES (?1, ?2, ?3)');
  for (let i = 0; i < json.length; i += PART_BYTES) {
    writes.push(insert.bind(hash, writes.length, json.slice(i, i + PART_BYTES)));
  }
  return { json: JSON.stringify({ parts: writes.length, hash, bytes: json.length }), writes };
}

/** Return the original wire JSON, including for inline tracks written before migration 0016. */
export async function trackJson(env, json) {
  if (!json?.startsWith('{"parts":')) return json;
  const { parts, hash, bytes } = JSON.parse(json);
  const { results } = await env.DB.prepare('SELECT part, json FROM sync_track_part WHERE hash = ?1 ORDER BY part').bind(hash).all();
  if (results.length !== parts || results.some((row, i) => row.part !== i)) throw new Error('Unvollständiger Scenic-Track');
  const text = results.map(row => row.json).join('');
  if (text.length !== bytes) throw new Error('Ungültige Länge des Scenic-Tracks');
  return text;
}
