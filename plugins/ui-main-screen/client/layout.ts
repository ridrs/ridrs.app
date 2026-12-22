// SPDX-License-Identifier: AGPL-3.0-or-later

import { uiPathSchema } from '@ridrs/contracts';
import { z } from 'zod';

/** `<pluginId>/<contributionId>`, the key the shell gives every mounted contribution. */
const contributionKey = z
  .string()
  .regex(/^[^/\s]+\/[^/\s]+$/, 'Expected "<pluginId>/<contributionId>"');

const span = z.number().int().min(1).max(12);

/**
 * Which contribution fills the menu, the top bar and the backdrop behind it, which global actions sit beside the top bar and
 * which tiles, in which order and how wide, which screens the content area shows instead of the
 * tiles, beside the menu and the actions (ADR 0058), and which screens a dialog shows over the
 * page, leaving it as it is (ADR 0071). The layout is configuration: the screen's code never names
 * a contribution or another screen.
 */
export const layoutSchema = z
  .strictObject({
    version: z.literal(1),
    menu: contributionKey.optional(),
    topBar: contributionKey.optional(),
    /** A picture behind the top bar and the first row of tiles, on the tiles' page and behind a modal screen. */
    backdrop: contributionKey.optional(),
    actions: z.array(contributionKey).default([]),
    mobileActions: z.array(contributionKey).optional(),
    tiles: z.array(
      z.strictObject({
        contribution: contributionKey,
        columns: z.strictObject({ wide: span, medium: span.optional() }),
      }),
    ),
    screens: z.array(uiPathSchema).default([]),
    /** Those of `screens` that draw themselves as a dialog: the bar is out of reach behind them (ADR 0130). */
    modals: z.array(uiPathSchema).default([]),
    dialogs: z.array(uiPathSchema).default([]),
    /** Cards at the bottom, over the page, that ask for the rider's decision, top one first (ADR 0268). */
    notifications: z.array(contributionKey).default([]),
    /** Layers over everything the main screen shows, such as the one of dragged files (ADR 0093). */
    overlays: z.array(contributionKey).default([]),
  })
  .superRefine(
    (
      { tiles, actions, mobileActions, screens, modals, dialogs, notifications, overlays },
      issues,
    ) => {
      for (const [field, keys] of [
        ['actions', actions],
        ['mobileActions', mobileActions ?? []],
        ['notifications', notifications],
        ['overlays', overlays],
      ] as const) {
        keys.forEach((key, index) => {
          if (keys.indexOf(key) !== index) {
            issues.addIssue({
              code: 'custom',
              path: [field, index],
              message: `"${key}" is placed twice`,
            });
          }
        });
      }
      const seen = new Set<string>();
      tiles.forEach(({ contribution }, index) => {
        if (seen.has(contribution)) {
          issues.addIssue({
            code: 'custom',
            path: ['tiles', index, 'contribution'],
            message: `"${contribution}" is placed twice`,
          });
        }
        seen.add(contribution);
      });
      screens.forEach((screen, index) => {
        if (screens.indexOf(screen) !== index) {
          issues.addIssue({
            code: 'custom',
            path: ['screens', index],
            message: `"${screen}" is named twice`,
          });
        }
      });
      modals.forEach((screen, index) => {
        if (modals.indexOf(screen) !== index || !screens.includes(screen)) {
          issues.addIssue({
            code: 'custom',
            path: ['modals', index],
            message: `"${screen}" is not one of the screens, or named twice`,
          });
        }
      });
      dialogs.forEach((screen, index) => {
        if (dialogs.indexOf(screen) !== index || screens.includes(screen)) {
          issues.addIssue({
            code: 'custom',
            path: ['dialogs', index],
            message: `"${screen}" is named twice`,
          });
        }
      });
    },
  );

export type Layout = z.infer<typeof layoutSchema>;
export type Tile = Layout['tiles'][number];

export type Breakpoint = 'wide' | 'medium' | 'compact';

/** The smallest width of each breakpoint, widest first. */
export const BREAKPOINTS: readonly (readonly [Breakpoint, number])[] = [
  ['wide', 1200],
  ['medium', 768],
  ['compact', 0],
];

export function breakpointAt(width: number): Breakpoint {
  return BREAKPOINTS.find(([, from]) => width >= from)?.[0] ?? 'compact';
}

/** The columns of 12 a tile spans: compact stacks every tile, medium falls back to wide. */
export function columnsAt(tile: Tile, breakpoint: Breakpoint): number {
  if (breakpoint === 'compact') {
    return 12;
  }
  return breakpoint === 'medium' ? (tile.columns.medium ?? tile.columns.wide) : tile.columns.wide;
}
