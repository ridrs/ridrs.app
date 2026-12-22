// SPDX-License-Identifier: AGPL-3.0-or-later

import type { DeviceStatus } from '@ridrs/contracts';
import { buttonClass } from '@ridrs/ui-preview';
import type { UiContext } from '@ridrs/ui-sdk';
import { useMessages } from '@ridrs/ui-sdk/react';
import { useEffect, useRef, useState } from 'react';
import { StatusPill } from './device-card.tsx';
import { Row } from './device-rows.tsx';
import {
  type BridgeStatus,
  describeCompanion,
  describeDevices,
  overLinksInReach,
  type Readings,
  type RowKind,
  summarize,
} from './devices.ts';
import { messages, TextContext } from './i18n/index.ts';
import { useDiscovery } from './links.ts';
import { CompanionDetails } from './pair-companion.tsx';
import { DeviceDetails } from './reconnect-device.tsx';
import { BikeIcon, COLORS, DeviceStyles, KindIcon, PhoneIcon } from './theme.tsx';

/** A dialog's title: the shared 40 px display size (docs/design/unification). */
const TITLE = {
  textAlign: 'center',
  fontSize: 'var(--ridrs-size-hero)',
  margin: '14px 0 6px',
} as const;

const SUBTITLE = {
  textAlign: 'center',
  color: COLORS.muted,
  fontSize: 15,
  margin: '0 0 18px',
} as const;

/** Which row's details are open: a kind of device, or the companion. */
type Open = RowKind | 'companion';

/**
 * Connect Your Devices: one row per kind, live; a connected device proves in its status that it
 * works. A click on a row shows its details instead of the rows; Back closes them. While the
 * setup is open, the device plugins keep looking for devices, so others of a kind show up as
 * "+1", and a kind that searches counts the devices found.
 * Close (Done once everything is connected) leads back to the main screen; a ride never needs
 * a device, so nothing here blocks it.
 */
export function DeviceSetupView({
  ctx,
  devices,
  readings,
  bridge,
}: {
  readonly ctx: UiContext;
  readonly devices: readonly DeviceStatus[];
  readonly readings: Readings;
  /** The companion bridge, when its transport runs. */
  readonly bridge?: BridgeStatus;
}) {
  const text = useMessages(ctx, messages);
  const [open, setOpen] = useState<Open | undefined>();
  // The row whose details were open last gets the focus back when they close.
  const opened = useRef<Open | undefined>(open);
  // A thought on the heart, another each time the details open; the UI only, never the ride.
  const [thought, setThought] = useState(0);
  const show = (row: Open) => {
    opened.current = row;
    setThought(Math.floor(Math.random() * text.thoughts.length));
    setOpen(row);
  };
  const close = () => setOpen(undefined);
  // While the setup is open, every device link looks for devices.
  useDiscovery(ctx);

  const summary = summarize(devices, text);
  const rows = describeDevices(overLinksInReach(devices, bridge?.state), readings, text);
  const companion = bridge ? describeCompanion(bridge, text) : undefined;
  const openRow = open === 'companion' ? undefined : rows.find((r) => r.kind === open);
  const details = (open === 'companion' && companion !== undefined) || openRow !== undefined;
  const heading =
    open === 'companion' && companion
      ? { icon: <PhoneIcon />, title: companion.title, about: companion.about }
      : openRow
        ? {
            icon: <KindIcon kind={openRow.kind} />,
            title: openRow.title,
            about:
              openRow.kind === 'heart-rate'
                ? (text.thoughts[thought] ?? openRow.about)
                : openRow.about,
            // At the top right: whether ridrs looks for devices of the kind, over any link.
            searching: openRow.scanning.length > 0,
          }
        : undefined;
  const back = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    // The details are a short stop: Back has the focus; closed, the focus is on their row again.
    if (details) {
      back.current?.focus();
    } else if (opened.current) {
      list.current
        ?.querySelector<HTMLButtonElement>(`[data-kind="${opened.current}"] button`)
        ?.focus();
    }
  }, [details]);
  // Opened, the setup puts the focus on its first row, so keyboard/controller navigation starts there.
  useEffect(() => {
    if (!opened.current) {
      list.current?.querySelector<HTMLButtonElement>('button')?.focus();
    }
  }, []);
  // Back closes the details, or leaves the setup.
  const leave = useRef(close);
  leave.current = details ? close : () => ctx.leave();
  useEffect(() => ctx.onBack(() => leave.current()), [ctx]);
  return (
    <TextContext.Provider value={text}>
      <main
        style={{
          boxSizing: 'border-box',
          minHeight: '100%',
          padding: '32px 16px',
          display: 'flex',
          justifyContent: 'center',
          background: 'transparent',
          color: 'var(--ridrs-text)',
          fontStyle: 'normal',
        }}
      >
        <DeviceStyles />
        <div
          style={{
            position: 'relative',
            width: '100%',
            maxWidth: 600,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {/* The details' top bar: Back at the left, whether ridrs looks at the right. */}
          {heading && (
            <div
              data-testid="details-bar"
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <button
                ref={back}
                type="button"
                aria-label={text.back}
                className="rd-back"
                onClick={close}
                style={{
                  width: 40,
                  height: 40,
                  display: 'grid',
                  placeItems: 'center',
                  borderRadius: '50%',
                  border: 0,
                  boxShadow: 'var(--ridrs-edge)',
                  background: 'var(--ridrs-surface-raised)',
                  color: 'var(--ridrs-text)',
                  fontSize: 22,
                  fontStyle: 'normal',
                }}
              >
                <span aria-hidden>‹</span>
              </button>
              {'searching' in heading && (
                <StatusPill
                  status={heading.searching ? text.searching : text.notSearching}
                  tone={heading.searching ? 'busy' : 'none'}
                />
              )}
            </div>
          )}
          {/* The details name the kind they show, the rows the setup. */}
          {heading ? (
            <>
              <div style={{ display: 'flex', justifyContent: 'center', color: COLORS.cyan }}>
                {heading.icon}
              </div>
              <h1 style={TITLE}>{heading.title}</h1>
              <p data-testid="details-about" style={SUBTITLE}>
                {heading.about}
              </p>
            </>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'center', color: COLORS.cyan }}>
                <BikeIcon />
              </div>
              <h1 style={TITLE}>
                {text.titleStart} {text.titleEnd}
              </h1>
              <p data-testid="device-summary" aria-live="polite" style={SUBTITLE}>
                {summary.text}
              </p>
            </>
          )}
          {open === 'companion' && companion ? (
            <CompanionDetails ctx={ctx} companion={companion} onClose={close} />
          ) : openRow ? (
            <DeviceDetails
              ctx={ctx}
              row={openRow}
              companion={bridge?.state === 'connected'}
              onClose={close}
            />
          ) : (
            <ul
              ref={list}
              aria-label={text.devices}
              style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 10 }}
            >
              {rows.map((row) => (
                <Row
                  key={row.kind}
                  kind={row.kind}
                  icon={<KindIcon kind={row.kind} />}
                  title={row.title}
                  detail={row.detail}
                  status={row}
                  more={row.more}
                  found={row.found}
                  onOpen={() => show(row.kind)}
                />
              ))}
              {companion && (
                <Row
                  kind="companion"
                  icon={<PhoneIcon />}
                  title={companion.title}
                  detail={companion.detail}
                  status={companion}
                  warnIcon={false}
                  onOpen={() => show('companion')}
                />
              )}
            </ul>
          )}
          {!details && (
            <button
              type="button"
              className={buttonClass('primary', 'lg', 'rd-continue')}
              data-testid="setup-leave"
              onClick={() => ctx.leave()}
              style={{ marginTop: 22 }}
            >
              {summary.settled ? text.done : text.close} <span aria-hidden>»</span>
            </button>
          )}
        </div>
      </main>
    </TextContext.Provider>
  );
}
