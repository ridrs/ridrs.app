// SPDX-License-Identifier: AGPL-3.0-or-later

import { activityStateChangedEvent, type RideFtpTest, rideFtpTestState } from '@ridrs/contracts';
import type { UiComponent, UiContext } from '@ridrs/ui-sdk';
import { useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { messages } from './i18n/index.ts';

/** The session of the ride under way; undefined between rides. */
function useRideSession(ctx: UiContext): string | undefined {
  const [session, setSession] = useState<string>();
  useEffect(
    () =>
      ctx.events.subscribe(activityStateChangedEvent, ({ payload }) =>
        setSession(payload.state === 'running' || payload.state === 'paused' ? payload.sessionId : undefined),
      ),
    [ctx],
  );
  return session;
}

/**
 * The ramp test's FTP on the HUD (ADR 0172): from the ramp's first step on, the FTP the rider
 * would have if they stopped now, as `ftp-detection` derives it, with the difference to the FTP
 * the ride is ridden with (green once above) and the step. Once the ramp ended, its result, still.
 * Not shown in a ride without a ramp. It only reads (AGENTS.md rule 10).
 */
function FtpEstimateView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const session = useRideSession(ctx);
  const tests = useStateEntries(ctx, rideFtpTestState);
  const test: RideFtpTest | undefined = session ? tests.get(session) : undefined;
  const ramp = test?.ramp;
  if (!ramp || ramp.state === 'before' || ramp.estimate === undefined) return null;

  const ended = ramp.state === 'ended';
  const change = test.rideFtp === undefined ? undefined : ramp.estimate - test.rideFtp;
  return (
    <section
      data-testid="widget-ftp-estimate"
      data-status="available"
      data-state={ramp.state}
      aria-live="off"
      style={{
        pointerEvents: 'auto',
        minWidth: 180,
        padding: '12px 18px',
        borderRadius: 'var(--ridrs-radius)',
        background: 'var(--ridrs-card-quiet)',
        boxShadow: 'var(--ridrs-edge), var(--ridrs-shadow)',
        color: 'var(--ridrs-text)',
        fontFamily: 'var(--ridrs-font-text)',
      }}
    >
      <div
        data-testid="label"
        style={{
          fontFamily: 'var(--ridrs-font-mono)',
          fontSize: 'var(--ridrs-size-label)',
          letterSpacing: '.12em',
          textTransform: 'uppercase',
          color: ended ? 'var(--ridrs-accent)' : 'var(--ridrs-info)',
        }}
      >
        {ended ? text.result : text.title}
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
        <span data-testid="value" style={{ fontSize: 'var(--ridrs-size-hero)', fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>
          {ramp.estimate}
        </span>
        <span data-testid="unit" style={{ fontSize: 'var(--ridrs-size-body)' }}>
          {text.unit}
        </span>
      </div>
      <div style={{ display: 'flex', gap: 12, fontSize: 'var(--ridrs-size-small)', fontVariantNumeric: 'tabular-nums' }}>
        {change === undefined ? null : (
          <span
            data-testid="change"
            aria-label={`${text.change(change)} ${text.changeLabel}`}
            style={{ color: change > 0 ? 'var(--ridrs-ok)' : 'var(--ridrs-text-muted)', fontWeight: change > 0 ? 600 : 400 }}
          >
            {text.change(change)}
          </span>
        )}
        {ramp.step === undefined ? null : (
          <span data-testid="step" style={{ opacity: 0.8 }}>
            {text.step(ramp.step, ramp.steps)}
          </span>
        )}
      </div>
    </section>
  );
}

export const FtpEstimateWidget: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<FtpEstimateView ctx={ctx} />);
  return () => root.unmount();
};
