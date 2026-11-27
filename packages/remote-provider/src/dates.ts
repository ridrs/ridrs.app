// SPDX-License-Identifier: AGPL-3.0-or-later

/** The rider's local date of an instant, `YYYY-MM-DD`. */
export function localDate(epochMs: number, addDays = 0): string {
  const at = new Date(epochMs);
  const day = new Date(at.getFullYear(), at.getMonth(), at.getDate() + addDays);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}
