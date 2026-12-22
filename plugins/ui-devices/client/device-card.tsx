// SPDX-License-Identifier: AGPL-3.0-or-later

import type { DeviceCandidate } from '@ridrs/contracts';
import type { ReactNode } from 'react';
import { PANEL, ROW, ROW_TITLE, Status, type StatusView, TONE_COLOR } from './device-rows.tsx';
import { signalBars, type Tone } from './devices.ts';
import { useText } from './i18n/index.ts';
import { BulbIcon, COLORS, FactIcon, type FactKind, LinkIcon } from './theme.tsx';

export const BUTTON = {
  padding: '10px 16px',
  fontSize: 15,
  fontWeight: 500,
  color: 'var(--ridrs-text)',
  background: 'var(--ridrs-surface-raised)',
  border: 0,
  boxShadow: 'var(--ridrs-edge)',
  borderRadius: 'var(--ridrs-radius)',
} as const;

/** One line of the details grid: the term and its value, with an icon. */
export interface Fact {
  readonly icon: FactKind;
  readonly term: string;
  readonly value: ReactNode;
  readonly tone?: Tone;
}

/** At most two facts per line; a value too long for its half is cut, never wrapped. */
function Facts({ facts }: { readonly facts: readonly Fact[] }) {
  return (
    <dl
      data-testid="device-details"
      style={{
        margin: 0,
        display: 'grid',
        gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
        gap: '8px 16px',
        fontSize: 15,
      }}
    >
      {facts.map(({ icon, term, value, tone }) => (
        <div
          key={term}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            minWidth: 0,
            whiteSpace: 'nowrap',
          }}
        >
          <span style={{ display: 'flex', color: COLORS.muted }}>
            <FactIcon icon={icon} />
          </span>
          <dt style={{ color: COLORS.muted }}>{term}</dt>
          <dd
            style={{
              margin: 0,
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              ...(tone ? { color: TONE_COLOR[tone] } : {}),
            }}
          >
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const TONE_ICON: Record<Tone, ReactNode> = {
  ok: '✓',
  busy: <span className="rd-spin" />,
  warn: '⚠',
  none: '○',
};

/** The status in the details' top bar: a pill in the tone's colour. */
export function StatusPill({ status, tone }: { readonly status: string; readonly tone: Tone }) {
  return (
    <span
      role="status"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '4px 12px',
        borderRadius: 'var(--ridrs-radius-pill)',
        border: `1.5px solid ${TONE_COLOR[tone]}`,
        background: `color-mix(in srgb, ${TONE_COLOR[tone]} 12%, transparent)`,
        color: TONE_COLOR[tone],
        fontSize: 14,
        whiteSpace: 'nowrap',
      }}
    >
      <span aria-hidden style={{ display: 'flex', fontStyle: 'normal' }}>
        {TONE_ICON[tone]}
      </span>
      <span data-testid="details-status">{status}</span>
    </span>
  );
}

function Tip({ tip }: { readonly tip: string }) {
  const text = useText();
  return (
    <aside style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <span style={{ color: COLORS.amber }}>
        <BulbIcon />
      </span>
      <span style={{ fontSize: 14 }}>
        <b style={{ display: 'block' }}>{text.tip}</b>
        <span data-testid="details-tip" style={{ color: COLORS.muted }}>
          {tip}
        </span>
      </span>
    </aside>
  );
}

/**
 * The card's top: the icon, the device and how it is linked (the link's icon, its signal and its
 * battery) on the first line; its status below the name.
 */
const CARD_HEADER = {
  display: 'grid',
  gridTemplateColumns: '44px minmax(0, 1fr) auto',
  alignItems: 'center',
  columnGap: ROW.gap,
  rowGap: 4,
  padding: ROW.padding,
} as const;

/** The card's top right: the link's icon, the signal and the battery side by side. */
const CARD_META = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 14,
  justifySelf: 'end',
  color: COLORS.muted,
  fontSize: 13,
} as const;

/** The card's second line: the status. */
const CARD_STATUS = {
  gridColumn: '2 / span 2',
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  columnGap: 12,
  rowGap: 4,
} as const;

/**
 * A row's current device: one card in place of the rows, with no box inside; the page above it
 * names the kind. On top its icon, its name, the link's icon, the signal and the battery; below the
 * name its status as its row has it, with the check and the reading. Below, the facts the top does not show, a tip while there is something to do,
 * and the actions.
 */
export function DetailsCard({
  icon,
  device,
  found,
  battery,
  status,
  warnIcon = true,
  facts = [],
  tip,
  children,
}: {
  readonly icon: ReactNode;
  /** The device, or what kind of device would fit: the kind is the page's heading. */
  readonly device: string;
  /** The device as its link sees it: the link's icon and the signal. */
  readonly found?: DeviceCandidate | undefined;
  /** The battery level in percent, when the device told it. */
  readonly battery?: number | undefined;
  readonly status: StatusView;
  readonly warnIcon?: boolean;
  readonly facts?: readonly Fact[];
  readonly tip?: string | undefined;
  readonly children: ReactNode;
}) {
  const meta = found !== undefined || battery !== undefined;
  return (
    <section aria-label={device} data-testid="details-card" style={PANEL}>
      <header data-testid="card-header" style={CARD_HEADER}>
        <span
          style={{
            gridRow: '1 / span 2',
            display: 'flex',
            justifyContent: 'center',
            color: COLORS.cyan,
          }}
        >
          {icon}
        </span>
        <h2
          data-testid="details-device"
          title={device}
          style={{ ...ROW_TITLE, display: 'block', margin: 0, fontWeight: 500 }}
        >
          {device}
        </h2>
        {meta ? (
          <span style={CARD_META}>
            {found && <LinksAndSignal found={found} />}
            {battery !== undefined && <Battery level={battery} />}
          </span>
        ) : (
          <span aria-hidden />
        )}
        <span style={CARD_STATUS}>
          <Status row={status} testId="card-status" warnIcon={warnIcon} />
        </span>
      </header>
      <div style={{ display: 'grid', gap: 16, padding: '4px 14px 16px' }}>
        {facts.length > 0 && <Facts facts={facts} />}
        {tip && <Tip tip={tip} />}
        {children}
      </div>
    </section>
  );
}

export const ACTIONS = { display: 'flex', flexWrap: 'wrap', gap: 8 } as const;

/** A button with an icon before its word. */
export const ICON_BUTTON = { display: 'inline-flex', alignItems: 'center', gap: 8 } as const;

/** Remove, of a device or the companion: red, with a bin icon. */
export const REMOVE = {
  ...BUTTON,
  ...ICON_BUTTON,
  borderColor: COLORS.red,
  color: COLORS.red,
} as const;

/** The signal of a device found: four bars, as phones show them, the strong ones lit. */
function Signal({ rssi }: { readonly rssi: number }) {
  const bars = signalBars(rssi);
  const name = useText().signal(bars);
  return (
    <span
      role="img"
      aria-label={name}
      title={name}
      data-testid="found-signal"
      style={{ display: 'inline-flex', alignItems: 'flex-end', gap: 2, height: 14, flex: 'none' }}
    >
      {[1, 2, 3, 4].map((bar) => (
        <span
          key={bar}
          style={{
            width: 3,
            height: 3 + bar * 2.75,
            borderRadius: 1,
            background: bar <= bars ? COLORS.cyan : COLORS.line,
          }}
        />
      ))}
    </span>
  );
}

/** A battery level that wants charging soon, in percent. */
export const LOW_BATTERY = 20;

/** The battery level: a battery filled to the level, and the level in percent. */
function Battery({ level }: { readonly level: number }) {
  const name = useText().battery(level);
  const low = level <= LOW_BATTERY;
  return (
    <span
      role="img"
      aria-label={name}
      title={name}
      data-testid="card-battery"
      style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: COLORS.muted }}
    >
      <span
        aria-hidden
        style={{
          position: 'relative',
          width: 20,
          height: 10,
          border: `1.5px solid ${low ? COLORS.red : COLORS.muted}`,
          borderRadius: 2,
          flex: 'none',
        }}
      >
        <span
          style={{
            position: 'absolute',
            inset: 1,
            width: `calc((100% - 2px) * ${level / 100})`,
            background: low ? COLORS.red : COLORS.cyan,
            borderRadius: 1,
          }}
        />
        <span
          style={{
            position: 'absolute',
            right: -4,
            top: 2,
            width: 2,
            height: 4,
            background: low ? COLORS.red : COLORS.muted,
            borderRadius: 1,
          }}
        />
      </span>
      <span aria-hidden style={{ fontSize: 13, fontStyle: 'normal' }}>{`${level} %`}</span>
    </span>
  );
}

/** The links shown and the signal of a device found, at the right of its row. */
export function LinksAndSignal({ found }: { readonly found: DeviceCandidate }) {
  const text = useText();
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: COLORS.muted }}>
      {found.routes.map((route) => (
        <LinkIcon key={route} route={route} label={text.links[route]} />
      ))}
      {found.rssi !== undefined && <Signal rssi={found.rssi} />}
    </span>
  );
}
