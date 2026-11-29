// SPDX-License-Identifier: AGPL-3.0-or-later

/** The rider's local date of `at` (epoch ms), `YYYY-MM-DD`: "today" is the rider's calendar day. */
export function localDate(at: number): string {
  const date = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The next local midnight after `at` (epoch ms), when a new day of the plan begins. */
export function nextLocalMidnight(at: number): number {
  const date = new Date(at);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
}
