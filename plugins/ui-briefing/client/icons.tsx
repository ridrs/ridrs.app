// SPDX-License-Identifier: AGPL-3.0-or-later

/** The briefing's fine-line icons, drawn for it on a grid of 24. */
const PATHS = {
  route:
    'M6 10.5C4 8.2 3 6.7 3 5.2a3 3 0 0 1 6 0c0 1.5-1 3-3 5.3z M18 11.5c-2-2.3-3-3.8-3-5.3a3 3 0 0 1 6 0c0 1.5-1 3-3 5.3z M6 10.5v2c0 3 12 0 12 4.5 0 3-5 2-8 2 M18 11.5c0 2-5 1.5-7 1.5 M10 19a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
  workout: 'M13.5 2 5 13.5h6L10 22l9-12h-6.5z',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z M12 7v5l3.5 2',
  road: 'M8 4 3 20 M16 4l5 16 M12 4v3 M12 10.5v3 M12 17v3',
  mountain: 'M2 19 9 7l4.5 7 2.5-3.5L22 19',
  ascent: 'M6 18 18 6 M9 6h9v9',
  'chevron-right': 'm9 5 7 7-7 7',
  'chevron-left': 'm15 5-7 7 7 7',
  trash: 'M4 7h16 M9.5 7V4h5v3 M6 7l1 13h10l1-13 M10 11v5.5 M14 11v5.5',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  search: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z M15.5 15.5 21 21',
  close: 'm5 5 14 14 M19 5 5 19',
  play: 'M6 3.5v17L21 12z',
  download: 'M12 3v12 M7 10.5l5 5 5-5 M4 20h16',
} as const;

export function Icon({ name }: { readonly name: keyof typeof PATHS }) {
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
