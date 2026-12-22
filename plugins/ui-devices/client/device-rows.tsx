// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ControllerButton } from '@ridrs/contracts';
import type { ReactNode } from 'react';
import { BUTTON_FACES, type DeviceRow, type Tone } from './devices.ts';
import { useText } from './i18n/index.ts';
import { ArrowIcon, BoltIcon, COLORS } from './theme.tsx';

export const TONE_COLOR: Record<Tone, string> = {
  ok: COLORS.lime,
  busy: COLORS.cyan,
  warn: COLORS.amber,
  none: COLORS.muted,
};

const BADGE = {
  minWidth: 22,
  height: 22,
  padding: '0 4px',
  boxSizing: 'border-box',
  borderRadius: 'var(--ridrs-radius-pill)',
  display: 'grid',
  placeItems: 'center',
  background: COLORS.lime,
  color: 'var(--ridrs-accent-text)',
  fontSize: 13,
  fontStyle: 'normal',
  fontWeight: 500,
} as const;

/** The d-pad buttons show an arrow icon, turned from "up" by these degrees. */
const ARROWS = { up: 0, right: 90, down: 180, left: 270 } as const;

/** Arrows and the power-up bolt are drawn, so they match in size and colour; the rest is text. */
function ButtonFace({ button }: { readonly button: ControllerButton }) {
  if (button in ARROWS) {
    return <ArrowIcon rotate={ARROWS[button as keyof typeof ARROWS]} />;
  }
  if (button === 'power-up-left' || button === 'power-up-right') {
    return <BoltIcon />;
  }
  return BUTTON_FACES[button].symbol;
}

/**
 * The "ok" badge: a check, or the buttons held down on the controller in its place, one badge
 * each (named for screen readers by `aria-label`).
 */
function OkBadges({ row }: { readonly row: Pick<DeviceRow, 'held'> }) {
  const text = useText();
  if (row.held && row.held.length > 0) {
    return row.held.map((button) => (
      <span
        key={button}
        role="img"
        data-testid="status-badge"
        data-button={button}
        data-symbol={BUTTON_FACES[button].symbol}
        aria-label={text.buttons[button]}
        style={BADGE}
      >
        <ButtonFace button={button} />
      </span>
    ));
  }
  return (
    <span aria-hidden data-testid="status-badge" style={BADGE}>
      ✓
    </span>
  );
}

/** Smaller icons sit centred in a badge-wide slot, so every icon shares one centre line. */
const ICON_SLOT = { width: BADGE.minWidth, display: 'grid', placeItems: 'center' } as const;

/** What a status shows: text, tone and, on a connected controller, the buttons held down. */
export type StatusView = Pick<DeviceRow, 'status' | 'tone' | 'held'>;

export function Status({
  row,
  testId,
  warnIcon = true,
}: {
  readonly row: StatusView;
  readonly testId?: string;
  /** Off for the companion: not connected, it is no fault to warn about. */
  readonly warnIcon?: boolean;
}) {
  return (
    <span
      role="status"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 7,
        fontSize: 14,
        whiteSpace: 'nowrap',
        color: TONE_COLOR[row.tone],
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      {/* Text first, icon last: right-aligned rows put every icon in one column. */}
      {testId ? <span data-testid={testId}>{row.status}</span> : row.status}
      {row.tone === 'ok' && <OkBadges row={row} />}
      {row.tone === 'busy' && (
        <span aria-hidden style={ICON_SLOT}>
          <span className="rd-spin" />
        </span>
      )}
      {(row.tone === 'none' || (row.tone === 'warn' && !warnIcon)) && (
        <span aria-hidden style={ICON_SLOT} />
      )}
      {row.tone === 'warn' && warnIcon && (
        <span aria-hidden style={ICON_SLOT}>
          ⚠
        </span>
      )}
    </span>
  );
}

export const PANEL = {
  border: 0,
  borderRadius: 'var(--ridrs-radius)',
  boxShadow: 'var(--ridrs-edge)',
  background: COLORS.panel,
} as const;

/** A count in a pill, centred on the line it sits in; upright, whatever the text around it. */
const COUNT = {
  flex: 'none',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minWidth: 22,
  height: 20,
  padding: '0 7px',
  boxSizing: 'border-box',
  borderRadius: 'var(--ridrs-radius-pill)',
  boxShadow: 'inset 0 0 0 1px var(--ridrs-info)',
  color: COLORS.cyan,
  fontSize: 12,
  fontStyle: 'normal',
  fontWeight: 500,
  lineHeight: 1,
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
} as const;

/** "+2": more devices of the kind were found; the details offer to connect one of them. */
function MoreFound({ count }: { readonly count: number }) {
  const text = useText();
  return (
    <span
      data-testid="more-found"
      role="img"
      aria-label={text.moreFound(count)}
      title={text.moreFound(count)}
      style={COUNT}
    >
      {`+${count}`}
    </span>
  );
}

/** "2 found": while the kind searches, the devices of the kind found, a forgotten one too. */
function FoundCount({ count }: { readonly count: number }) {
  const text = useText();
  return (
    <span data-testid="found-count" style={COUNT}>
      {text.found(count)}
    </span>
  );
}

/** A row of the setup: one box, the whole of it a button. */
export const ROW = {
  ...PANEL,
  width: '100%',
  display: 'grid',
  gridTemplateColumns: '44px 1fr auto 12px',
  alignItems: 'center',
  gap: 10,
  padding: '12px 14px',
  color: 'inherit',
  font: 'inherit',
  textAlign: 'left',
} as const;

export const ROW_TITLE = {
  fontSize: 18,
  lineHeight: 1.25,
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
} as const;

export function Row({
  icon,
  title,
  detail,
  status,
  more = 0,
  found = 0,
  kind,
  warnIcon,
  onOpen,
}: {
  readonly icon: ReactNode;
  readonly title: string;
  readonly detail: string;
  readonly status: StatusView;
  readonly warnIcon?: boolean;
  readonly more?: number;
  readonly found?: number;
  readonly kind: string;
  readonly onOpen: () => void;
}) {
  return (
    <li data-testid="device-row" data-kind={kind}>
      <button type="button" className="rd-row" onClick={onOpen} style={ROW}>
        <span style={{ display: 'flex', justifyContent: 'center', color: COLORS.cyan }}>
          {icon}
        </span>
        <span style={{ minWidth: 0 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <b data-testid="device-title" style={ROW_TITLE}>
              {title}
            </b>
            {more > 0 && <MoreFound count={more} />}
          </span>
          <small
            data-testid="device-detail"
            style={{ display: 'block', color: COLORS.muted, fontSize: 13 }}
          >
            {detail}
          </small>
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
          {found > 0 && <FoundCount count={found} />}
          <Status row={status} {...(warnIcon === undefined ? {} : { warnIcon })} />
        </span>
        <span aria-hidden style={{ color: COLORS.muted, fontStyle: 'normal' }}>
          ›
        </span>
      </button>
    </li>
  );
}
