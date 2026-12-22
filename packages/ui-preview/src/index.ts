// SPDX-License-Identifier: AGPL-3.0-or-later

export { useBriefing } from './briefing.tsx';
export {
  BackPill,
  type BackPillProps,
  Button,
  type ButtonProps,
  type ButtonSize,
  type ButtonVariant,
  buttonClass,
  Chip,
  type ChipProps,
  DialogContent,
  DialogFooter,
  type DialogFooterProps,
  DialogHeader,
  type DialogHeaderProps,
  DurationStepper,
  type DurationStepperProps,
  IconButton,
  type IconButtonProps,
  Notice,
  type NoticeProps,
} from './kit.tsx';
export { HUD_INSETS, KIT_CSS, topBarActionCss } from './kit-style.ts';
export { canDrawMap, loadMapLibre, MAP_ATTRIBUTION, MAP_STYLE, type MapInstance } from './map.ts';
/**
 * The clickable preview of the app's areas in the early alpha (ADR 0059): what the area plugins
 * share, so that none of them imports another.
 */
export {
  ActionButton,
  AreaPage,
  Badge,
  Card,
  type CardFact,
  type CardProps,
  DetailPage,
  iconStyle,
  MenuEntry,
  PreviewLabel,
  reactComponent,
  TodayCard,
  Toggle,
  useBack,
  useShownScreen,
} from './parts.tsx';
export { PREVIEW_CSS } from './style.ts';
export { TOKENS } from './tokens.ts';
export { type UseUserDocument, userDocument } from './user-document.ts';
