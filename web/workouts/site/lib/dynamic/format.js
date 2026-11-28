// SPDX-License-Identifier: AGPL-3.0-or-later
// Display helpers for dynamic workouts: pure, with the translation function passed in (tests use the English texts).

/** Minutes with up to two decimals in the locale's notation (94.5 → "94,5" in German). */
export const fmtMinutes = (seconds, lang = 'en') => (Math.round((seconds / 60) * 100) / 100).toLocaleString(lang);

/** A failed hard check as text. */
export function failText(f, t) {
  const cls = (c) => t(`class.${c}`);
  return t(`fail.${f.code}`, { cls: f.cls ? cls(f.cls) : '', was: f.was ? cls(f.was) : '' });
}

/** Light markup of long texts: escape, then **bold** and [n] as a link to source n. */
export function rich(text) {
  return String(text)
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/\[(\d+)\]/g, '<a class="ref" href="#src$1">[$1]</a>');
}
