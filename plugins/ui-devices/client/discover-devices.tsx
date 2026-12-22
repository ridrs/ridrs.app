// SPDX-License-Identifier: AGPL-3.0-or-later

import { type BleRoute, type DeviceCandidate, type DeviceUsedBefore } from '@ridrs/contracts';
import { type CSSProperties, useRef } from 'react';
import { byDevice, type DeviceRow, inShownOrder, linkOf, type RowKind } from './devices.ts';
import { useText } from './i18n/index.ts';
import { COLORS, KindIcon, LinkIcon } from './theme.tsx';
import { ROW, ROW_TITLE, PANEL } from './device-rows.tsx';
import { LinksAndSignal } from './device-card.tsx';

const CHEVRON = (
  <span aria-hidden style={{ color: COLORS.muted, fontStyle: 'normal' }}>
    ›
  </span>
);

/** A device found, over one link: its icon, its name and the link, as a row of the setup has. */
function FoundButton({
  kind,
  found,
  onConnect,
  usedBefore = false,
  className = 'rd-row',
  style = ROW,
}: {
  readonly kind: RowKind;
  readonly found: DeviceCandidate;
  readonly onConnect: () => void;
  /** A device of the kind used before: its row says so. */
  readonly usedBefore?: boolean;
  readonly className?: string;
  readonly style?: CSSProperties;
}) {
  const text = useText();
  const name = found.deviceName || found.deviceId;
  const how = text.connectWith[linkOf(found)];
  return (
    <button
      type="button"
      className={className}
      aria-label={text.connectDevice(name, how)}
      onClick={onConnect}
      style={style}
    >
      <span style={{ display: 'flex', justifyContent: 'center', color: COLORS.cyan }}>
        <KindIcon kind={kind} />
      </span>
      <span style={{ minWidth: 0 }}>
        <b data-testid="found-name" style={{ ...ROW_TITLE, display: 'block' }}>
          {name}
        </b>
        <small style={{ display: 'block', color: COLORS.muted, fontSize: 13 }}>
          {usedBefore && (
            <>
              <span data-testid="found-note">{text.usedBefore}</span>
              {' · '}
            </>
          )}
          {text.connectHow(how)}
        </small>
      </span>
      <LinksAndSignal found={found} />
      {CHEVRON}
    </button>
  );
}

/**
 * A device of the kind used before that no link sees now: a row like the others, quieter, that
 * offers nothing; it connects on its own once it is found.
 */
function UsedBeforeRow({
  kind,
  device,
}: {
  readonly kind: RowKind;
  readonly device: DeviceUsedBefore;
}) {
  const text = useText();
  return (
    <li>
      <div style={{ ...ROW, cursor: 'default', color: COLORS.muted }}>
        <span style={{ display: 'flex', justifyContent: 'center' }}>
          <KindIcon kind={kind} />
        </span>
        <span style={{ minWidth: 0 }}>
          <b data-testid="found-name" style={{ ...ROW_TITLE, display: 'block' }}>
            {device.deviceName}
          </b>
          <small data-testid="found-note" style={{ display: 'block', fontSize: 13 }}>
            {text.notInReach}
          </small>
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <LinkIcon route={device.route} label={text.links[device.route]} />
        </span>
        <span aria-hidden />
      </div>
    </li>
  );
}

/** Another device of the kind found, over one link: a row like those of the setup. */
function FoundRow({
  kind,
  found,
  onConnect,
  usedBefore,
}: {
  readonly kind: RowKind;
  readonly found: DeviceCandidate;
  readonly onConnect: () => void;
  readonly usedBefore: boolean;
}) {
  return (
    <li>
      <FoundButton kind={kind} found={found} onConnect={onConnect} usedBefore={usedBefore} />
    </li>
  );
}

/** The line on top of a box: the row of a device of one link, the box drawing its border. */
const MAIN_LINE = {
  ...ROW,
  border: 'none',
  background: 'transparent',
  borderRadius: '16px 16px 0 0',
} as const;

/** A line below it: another way to connect, smaller and quieter than the line on top. */
const OTHER_LINE = {
  ...MAIN_LINE,
  borderTop: `1px solid ${COLORS.line}`,
  padding: '8px 14px 10px',
  color: COLORS.muted,
  fontSize: 14,
} as const;

/** This device's Bluetooth leads; the companion is the other way. */
const ROUTE_ORDER: Record<BleRoute, number> = { local: 0, companion: 1 };

const routeRank = (c: DeviceCandidate) => ROUTE_ORDER[linkOf(c)];

/**
 * A device found over both links: one box that names it once. On top the row a device of one
 * link has, over this device's Bluetooth; below it, a quieter line per other link.
 */
function FoundGroup({
  kind,
  links,
  onConnect,
  usedBefore,
}: {
  readonly kind: RowKind;
  readonly links: readonly DeviceCandidate[];
  readonly onConnect: (deviceId: string) => void;
  readonly usedBefore: boolean;
}) {
  const [main, ...others] = [...links].sort((a, b) => routeRank(a) - routeRank(b));
  const text = useText();
  if (!main) return null;
  const name = main.deviceName || main.deviceId;
  return (
    <li style={PANEL}>
      <FoundButton
        kind={kind}
        found={main}
        onConnect={() => onConnect(main.deviceId)}
        usedBefore={usedBefore}
        className="rd-row rd-line"
        style={MAIN_LINE}
      />
      {others.map((link, i) => {
        const how = text.connectWith[linkOf(link)];
        const last = i === others.length - 1;
        return (
          <button
            key={link.deviceId}
            type="button"
            className="rd-row rd-line"
            aria-label={text.connectDevice(name, how)}
            onClick={() => onConnect(link.deviceId)}
            style={{ ...OTHER_LINE, borderRadius: last ? '0 0 16px 16px' : 0 }}
          >
            <span aria-hidden />
            <span>{text.orConnect(how)}</span>
            <LinksAndSignal found={link} />
            {CHEVRON}
          </button>
        );
      })}
    </li>
  );
}

export function useDiscoveredDevices(row: DeviceRow) {
  const known = row.deviceId !== '';
  // The strongest first when the details open; then the rows stay where they are.
  const shown = useRef<string[]>([]);
  const others = inShownOrder(
    shown.current,
    row.candidates.filter((c) => c.deviceId !== row.deviceId),
  );
  shown.current = others.map((c) => c.deviceId);
  // The device itself, seen over another link: its card offers that link next to Remove.
  const itself = (c: DeviceCandidate) => known && c.sameDeviceAs === row.deviceId;
  const links = others.filter(itself);
  const groups = byDevice(others.filter((c) => !itself(c)));
  // The devices used before: those found say so, the others follow the devices found.
  const found = new Set(row.candidates.map((c) => c.deviceId));
  const usedIds = new Set(
    row.usedBefore.flatMap((u) => (u.deviceId && found.has(u.deviceId) ? [u.deviceId] : [])),
  );
  const away = row.usedBefore.filter((u) => !u.deviceId || !found.has(u.deviceId));
  const used = (group: readonly DeviceCandidate[]) => group.some((c) => usedIds.has(c.deviceId));

  return { links, groups, away, used };
}

export function DiscoveredDevices({
  row,
  devices,
  connect,
}: {
  readonly row: DeviceRow;
  readonly devices: ReturnType<typeof useDiscoveredDevices>;
  readonly connect: (id: string) => void;
}) {
  const { groups, away, used } = devices;
  const text = useText();
  if (!groups.length && !away.length) return null;
  return (
    <ul
      aria-label={text.devicesFound}
      style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 10 }}
    >
      {groups.map((group) =>
        group.length === 1 && group[0] ? (
          <FoundRow
            key={group[0].deviceId}
            kind={row.kind}
            found={group[0]}
            onConnect={() => connect(group[0]?.deviceId ?? '')}
            usedBefore={used(group)}
          />
        ) : (
          <FoundGroup
            key={group[0]?.deviceId}
            kind={row.kind}
            links={group}
            onConnect={connect}
            usedBefore={used(group)}
          />
        ),
      )}
      {away.map((device) => (
        <UsedBeforeRow
          key={`${device.route}|${device.deviceName}`}
          kind={row.kind}
          device={device}
        />
      ))}
    </ul>
  );
}
