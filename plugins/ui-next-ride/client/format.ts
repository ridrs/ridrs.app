// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Messages } from './i18n/index.ts';

const DAY_MS = 86_400_000;

/** `YYYY-MM-DD` as the rider's local midnight. */
function localMidnight(date: string): Date {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** "Today", "Tomorrow", else "Fri 6 Nov", in the rider's language. */
export function dayLabel(date: string, now: number, text: Messages): string {
  const today = new Date(now);
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const day = localMidnight(date);
  // Rounded: a day with a clock change is 23 or 25 hours long.
  const days = Math.round((day.getTime() - startOfToday) / DAY_MS);
  if (days === 0) return text.today;
  if (days === 1) return text.tomorrow;
  return new Intl.DateTimeFormat(text.dateLocale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
    .format(day)
    .replace(',', '');
}

/** "1 h 15 min", "2 h", "12 min". */
export function durationLabel(seconds: number): string {
  const total = Math.round(seconds / 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h > 0) return m > 0 ? `${h} h ${m} min` : `${h} h`;
  return `${m} min`;
}
