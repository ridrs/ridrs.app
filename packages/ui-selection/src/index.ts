// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Selecting a route or a workout, as the briefing shows it (ADR 0130): a head with search and
 * filters, a list of rows with picture, facts and preview, and Back and Confirm beneath. Shared by
 * the briefing and the ride menu (ADR 0147), so both draw the same list.
 */
export { SelectionIcon } from './icons.tsx';
export {
  type ItemContent,
  type SelectionFilter,
  type SelectionItem,
  type SelectionMessages,
  SelectionView,
} from './selection.tsx';
export { SELECTION_CSS } from './style.ts';
