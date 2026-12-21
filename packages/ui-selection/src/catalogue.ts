// SPDX-License-Identifier: AGPL-3.0-or-later

import type { SelectionFilter, SelectionItem } from './selection.tsx';

// Plain keyboards should find both Col de Prémol and Sweet Spot 3×12.
const fold = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('×', 'x');

/** Keep catalogue order (including planned workouts and free ride) unless the caller ranks it. */
export function searchNames<T extends { readonly name: string }>(
  items: readonly T[],
  query: string,
  accepts: (item: T) => boolean,
  keywords?: (item: T) => readonly (string | undefined)[],
): T[] {
  // A separator specifies direction. "Marburg -" must exclude "Lahntal - Marburg".
  const phrase = fold(query.trim()).replace(/\s+/g, ' ');
  const parts = phrase.split(' ').filter(Boolean);
  const directional = parts.includes('-');
  return items.filter((item) => {
    if (!accepts(item)) return false;
    if (!parts.length) return true;
    const name = fold(item.name);
    if (directional) return name.includes(phrase);
    if (parts.every((part) => name.includes(part))) return true;
    if (!keywords) return false;
    // Require a whole facet label. "sweet" finds a title, "sweet spot" also finds the goal.
    const labels = keywords(item).flatMap((label) => {
      if (!label) return [];
      const words = fold(label.trim()).split(/\s+/);
      return words.every((word) => parts.includes(word)) ? words : [];
    });
    return parts.every((part) => name.includes(part) || labels.includes(part));
  });
}

/** Leave out choices that would show everything or nothing. Free ride and no workout don't count. */
export function usefulFilters(
  items: readonly SelectionItem[],
  filters: readonly SelectionFilter[],
) {
  const filtered = items.filter((item) => item.filters);
  return filters.filter(({ id }) => {
    const count = filtered.filter((item) => item.filters?.includes(id)).length;
    return count > 0 && count < filtered.length;
  });
}

export function workoutFilters(
  items: readonly SelectionItem[],
  library: readonly { readonly folder?: string | undefined }[],
  text: { readonly planned: string; readonly library: string },
) {
  return usefulFilters(items, [
    { id: 'planned', label: text.planned },
    { id: 'library', label: text.library },
    ...[...new Set(library.flatMap(({ folder }) => folder ?? []))]
      .sort((a, b) => a.localeCompare(b))
      .map((folder) => ({ id: `folder/${folder}`, label: folder })),
  ]);
}

/** "1 h 3 min", "45 min", "30 s". */
export function durationText(seconds: number): string {
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h > 0) return m > 0 ? `${h} h ${m} min` : `${h} h`;
  if (m > 0) return total % 60 > 0 ? `${m} min ${total % 60} s` : `${m} min`;
  return `${total} s`;
}

export function workoutDetails(
  entry: { readonly date?: string | undefined; readonly folder?: string | undefined },
  text: { readonly trainingLoad: string; readonly planned: string },
  seconds: number,
  load: number | undefined,
) {
  return {
    duration: durationText(seconds),
    facts: [
      ...(load === undefined ? [] : [`${text.trainingLoad} ${Math.round(load)}`]),
      ...(entry.date ? [`${text.planned} ${entry.date}`] : []),
      ...(entry.folder ? [entry.folder] : []),
    ],
  };
}
