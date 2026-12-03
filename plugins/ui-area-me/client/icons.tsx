// SPDX-License-Identifier: AGPL-3.0-or-later

/** Fine-line technical icons for the Me performance dashboard, drawn on a 24 × 24 grid. */
const PATHS = {
  bike: 'M5.5 17.5a3.5 3.5 0 1 0 0 .01M18.5 17.5a3.5 3.5 0 1 0 0 .01M15 6a1 1 0 1 0 0-.01M12 17.5V14l-3-3 4-3 2 3h3M5.5 17.5 9 11',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM12 7v5l3.5 2',
  zap: 'M13.5 2 5 13.5h6L10 22l9-12h-6.5z',
  bars: 'M4 20v-5M9.3 20v-9M14.7 20V7M20 20V4',
  heart:
    'M19.5 12.6 12 20l-7.5-7.4A5 5 0 0 1 12 6a5 5 0 0 1 7.5 6.6z',
  link: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
  pencil: 'M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z',
  /** A screen: data kept on this device. */
  device: 'M3 4h18v12H3zM8 20h8M12 16v4',
  /** A neutral activity line, not Strava's logo (ADR 0132). */
  pulse: 'M3 12h4l3-8 4 16 3-8h4',
  /** Lucide's settings cog (ISC, see the folder's LICENSE). */
  cog: 'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
} as const;

export type MeIconName = keyof typeof PATHS;

export function MeIcon({ name }: { readonly name: MeIconName }) {
  return (
    <svg
      className="me-svg-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
