// SPDX-License-Identifier: AGPL-3.0-or-later

/** The selection's fine-line icons, on a grid of 24, in the briefing's line (`br-icon`). */
const PATHS = {
  route:
    'M6 10.5C4 8.2 3 6.7 3 5.2a3 3 0 0 1 6 0c0 1.5-1 3-3 5.3z M18 11.5c-2-2.3-3-3.8-3-5.3a3 3 0 0 1 6 0c0 1.5-1 3-3 5.3z M6 10.5v2c0 3 12 0 12 4.5 0 3-5 2-8 2 M18 11.5c0 2-5 1.5-7 1.5 M10 19a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
  workout: 'M13.5 2 5 13.5h6L10 22l9-12h-6.5z',
  'chevron-left': 'm15 5-7 7 7 7',
  clear: 'M6 6 18 18 M6 18 18 6',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  filters:
    'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  search: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z M15.5 15.5 21 21',
} as const;

export function SelectionIcon({ name }: { readonly name: keyof typeof PATHS }) {
  return (
    <svg
      className="br-icon"
      data-icon={name}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
