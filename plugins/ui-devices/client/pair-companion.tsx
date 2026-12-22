// SPDX-License-Identifier: AGPL-3.0-or-later

import { bridgeConnectService, bridgeForgetService } from '@ridrs/contracts';
import type { UiContext } from '@ridrs/ui-sdk';
import { useEffect, useRef, useState } from 'react';
import { type CompanionRow } from './devices.ts';
import { useText } from './i18n/index.ts';
import { PhoneIcon, TrashIcon } from './theme.tsx';
import { BUTTON, ACTIONS, REMOVE, DetailsCard, type Fact } from './device-card.tsx';

/** Where the companion is paired (QR code, code fields): another plugin contributes it. */
const PAIRING_SLOT = 'setup/companion';

/** Asks the companion bridge (a service, ADR 0069). */
function callBridge(
  ctx: UiContext,
  service: typeof bridgeConnectService | typeof bridgeForgetService,
): void {
  ctx
    .call(service, {})
    .catch((error: unknown) => ctx.logger.warn('The companion bridge refused', error));
}

export function CompanionDetails({
  ctx,
  companion,
  onClose,
}: {
  readonly ctx: UiContext;
  readonly companion: CompanionRow;
  /** Connect closes the details once the companion is connected, as for a device. */
  readonly onClose: () => void;
}) {
  const pairing = useRef<HTMLDivElement>(null);
  const [awaited, setAwaited] = useState(false);
  useEffect(() => {
    if (awaited && companion.state === 'connected') {
      onClose();
    }
  }, [awaited, companion.state, onClose]);
  useEffect(() => (pairing.current ? ctx.slot(PAIRING_SLOT, pairing.current) : undefined), [ctx]);
  const paired = companion.state !== 'unpaired' && companion.state !== 'rejected';
  const text = useText();
  const facts: Fact[] = companion.reason
    ? [{ icon: 'status', term: text.reason, value: companion.reason, tone: companion.tone }]
    : [];
  const reconnect = companion.state === 'disconnected' || companion.state === 'unreachable';
  return (
    <DetailsCard
      icon={<PhoneIcon />}
      device={companion.detail}
      status={companion}
      warnIcon={false}
      facts={facts}
      tip={companion.tip}
    >
      <div ref={pairing} data-testid="slot-setup-companion" />
      {(reconnect || paired) && (
        <div style={ACTIONS}>
          {reconnect && (
            <button
              type="button"
              style={BUTTON}
              onClick={() => {
                callBridge(ctx, bridgeConnectService);
                setAwaited(true);
              }}
            >
              {companion.state === 'unreachable' ? text.tryAgain : text.connect}
            </button>
          )}
          {paired && (
            // As a device's Remove; the details stay open and show the pairing again.
            <button
              type="button"
              style={REMOVE}
              onClick={() => callBridge(ctx, bridgeForgetService)}
            >
              <TrashIcon />
              {text.remove}
            </button>
          )}
        </div>
      )}
    </DetailsCard>
  );
}
