// SPDX-License-Identifier: AGPL-3.0-or-later

export const WIDTH = 344;
export const SINGLE_LINE_TITLE = {
  display: 'block',
  minWidth: 0,
  flex: 1,
  fontSize: 'var(--ridrs-size-body)',
  fontWeight: 600,
  lineHeight: 1.3,
  color: '#f1f5f9',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  textShadow: '0 1px 3px rgb(8 13 22 / .9)',
} as const;

/**
 * A light top scrim along the full-bleed map, the route's single-line title on it: it fades out
 * over many stops (an eased curve), so no edge shows where it ends.
 */
export const TITLE_SCRIM =
  'linear-gradient(180deg, rgb(8 13 22 / .85) 0%, rgb(8 13 22 / .65) 22%, rgb(8 13 22 / .3) 46%, rgb(8 13 22 / .15) 68%, rgb(8 13 22 / .05) 86%, transparent 100%)';
