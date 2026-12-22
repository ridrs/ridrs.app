// SPDX-License-Identifier: AGPL-3.0-or-later

import { activityStateChangedEvent, type RideFtpTest, rideFtpTestState } from '@ridrs/contracts';
import { Button, KIT_CSS } from '@ridrs/ui-preview';
import type { UiComponent, UiContext } from '@ridrs/ui-sdk';
import { useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { estimateShown } from '@ridrs/workout';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { messages } from './i18n/index.ts';

/** The session of the ride under way; undefined between rides. */
function useRideSession(ctx: UiContext): string | undefined {
  const [session, setSession] = useState<string>();
  useEffect(
    () =>
      ctx.events.subscribe(activityStateChangedEvent, ({ payload }) =>
        setSession(
          payload.state === 'running' || payload.state === 'paused' ? payload.sessionId : undefined,
        ),
      ),
    [ctx],
  );
  return session;
}

/** The FTP test of the ride under way, if its workout is an FTP ramp test. */
function useRideTest(ctx: UiContext): RideFtpTest | undefined {
  const session = useRideSession(ctx);
  const tests = useStateEntries(ctx, rideFtpTestState);
  return session ? tests.get(session) : undefined;
}

const signed = (watts: number) => `${watts > 0 ? '+' : watts < 0 ? '−' : '±'}${Math.abs(watts)} W`;

/**
 * The ramp test on the HUD (ADR 0172, ADR 0173): from the ramp's first step on, the step and its
 * target; once the FTP the rider would have if they stopped now says something (75 % of the ride's
 * FTP, or the third step without one), that FTP, counted up as `ftp-detection` derives it, with
 * the difference to the ride's FTP (green once above). Once the ramp ended, its result, still. Not
 * shown in a ride without a ramp test. It only reads (AGENTS.md rule 10).
 */
function FtpEstimateView({ ctx }: { readonly ctx: UiContext }) {
  const test = useRideTest(ctx);
  return test ? <Estimate ctx={ctx} test={test} /> : null;
}

function Estimate({
  ctx,
  test,
}: {
  readonly ctx: UiContext;
  readonly test: Pick<RideFtpTest, 'ramp' | 'rideFtp'>;
}) {
  const text = useMessages(ctx, messages);
  const ramp = test.ramp;
  if (!ramp || ramp.state === 'before') return null;

  const ended = ramp.state === 'ended';
  const estimate = ramp.estimate;
  const shown =
    estimate !== undefined && (ended || estimateShown(estimate, ramp.step ?? 1, test.rideFtp));
  const change = !shown || test.rideFtp === undefined ? undefined : estimate - test.rideFtp;
  return (
    <section
      data-testid="widget-ftp-estimate"
      data-status="available"
      data-state={ramp.state}
      aria-live="off"
      style={{
        display: 'grid',
        gridTemplateColumns: '1fr auto',
        alignItems: 'center',
        gap: '3px 10px',
        borderTop: '1px solid var(--ridrs-line)',
        padding: '9px 16px 10px',
        fontVariantNumeric: 'tabular-nums',
        color: 'var(--ridrs-text)',
        fontFamily: 'var(--ridrs-font-text)',
      }}
    >
      <div
        data-testid="label"
        style={{
          fontFamily: 'var(--ridrs-font-mono)',
          fontSize: 'var(--ridrs-size-label)',
          letterSpacing: '.06em',
          textTransform: 'uppercase',
          color: ended ? 'var(--ridrs-accent)' : 'var(--ridrs-info)',
        }}
      >
        {ended ? text.result : shown ? text.title : text.running}
      </div>
      {ramp.step !== undefined && (
        <span
          data-testid="step"
          style={{
            fontSize: 'var(--ridrs-size-small)',
            justifySelf: 'end',
            color: 'var(--ridrs-text-muted)',
          }}
        >
          {text.step(ramp.step, ramp.steps)}
        </span>
      )}
      <div
        style={{ gridColumn: 1, display: 'flex', alignItems: 'baseline', gap: 4, lineHeight: 1.08 }}
      >
        {shown ? (
          <>
            <span
              data-testid="value"
              style={{ fontSize: 'var(--ridrs-size-value)', fontWeight: 600 }}
            >
              {estimate}
            </span>
            <span data-testid="unit" style={{ fontSize: 'var(--ridrs-size-body)' }}>
              {text.unit}
            </span>
          </>
        ) : ramp.target === undefined ? null : (
          <span
            data-testid="target"
            style={{ fontSize: 'var(--ridrs-size-value)', fontWeight: 500 }}
          >
            {text.target(ramp.target)}
          </span>
        )}
      </div>
      {change !== undefined && (
        <span
          data-testid="change"
          aria-label={`${text.change(change)} ${text.changeLabel}`}
          style={{
            justifySelf: 'end',
            fontSize: 'var(--ridrs-size-body)',
            color: change > 0 ? 'var(--ridrs-ok)' : 'var(--ridrs-text-muted)',
            fontWeight: change > 0 ? 600 : 400,
          }}
        >
          {text.change(change)}
        </span>
      )}
    </section>
  );
}

const RESULT_CSS = `
.fr-layer { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: auto;
  background: color-mix(in srgb, var(--ridrs-bg) 55%, transparent); }
.fr-card { display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 36px 48px;
  border-radius: var(--ridrs-radius); background: var(--ridrs-card); box-shadow: var(--ridrs-edge), var(--ridrs-shadow);
  color: var(--ridrs-text); font-family: var(--ridrs-font-text); text-align: center; }
.fr-kicker { font-family: var(--ridrs-font-mono); font-size: var(--ridrs-size-label); letter-spacing: .14em;
  text-transform: uppercase; color: var(--ridrs-accent); }
.fr-label { font-size: var(--ridrs-size-title); color: var(--ridrs-text-muted); }
.fr-ftp { font-family: var(--ridrs-font-display, var(--ridrs-font-text)); font-weight: 600; line-height: 1;
  font-size: calc(var(--ridrs-size-hero) * 2.4); color: var(--ridrs-accent); font-variant-numeric: tabular-nums; }
.fr-ftp small { font-size: var(--ridrs-size-value); margin-left: 8px; }
.fr-facts { display: flex; gap: 18px; flex-wrap: wrap; justify-content: center; font-size: var(--ridrs-size-body);
  font-variant-numeric: tabular-nums; }
.fr-up { color: var(--ridrs-ok); font-weight: 600; }
.fr-line { margin: 0; max-width: 40ch; font-size: var(--ridrs-size-body); line-height: 1.5; }
`;

/** The sessions whose result the rider closed: it comes once per ride. */
const closed = new Set<string>();

/**
 * The ramp test's result over the ride (ADR 0173): when the workout player ended the ramp, the FTP
 * fills the screen, with the FTP so far and the gain, while the cool-down goes on beneath it.
 * Continue (focused), Enter or Back closes it; the tile keeps the result. Adopting it waits for the
 * finish (ADR 0172). Keyboard and controller usable (AGENTS.md rule 12); it only reads (rule 10).
 */
function FtpResultView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const test = useRideTest(ctx);
  const [, setClosedCount] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const ramp = test?.ramp;
  if (test && ramp && ramp.state !== 'ended') closed.delete(test.sessionId);
  const open =
    test !== undefined &&
    ramp?.state === 'ended' &&
    ramp.estimate !== undefined &&
    !closed.has(test.sessionId);

  const close = useRef(() => {});
  close.current = () => {
    if (!test) return;
    closed.add(test.sessionId);
    setClosedCount((count) => count + 1);
  };
  useEffect(() => {
    if (!open) return undefined;
    button.current?.focus();
    return ctx.onBack(() => close.current());
  }, [ctx, open]);

  if (!open || !test || ramp?.estimate === undefined) return null;
  const change = test.rideFtp === undefined ? undefined : ramp.estimate - test.rideFtp;
  return (
    <div className="fr-layer" data-testid="ftp-result" role="dialog" aria-labelledby="fr-label">
      <style>{KIT_CSS}</style>
      <style>{RESULT_CSS}</style>
      <div className="fr-card">
        <span className="fr-kicker">{text.finished}</span>
        <span className="fr-label" id="fr-label">
          {text.yourFtp}
        </span>
        <span className="fr-ftp" data-testid="result-ftp">
          {ramp.estimate}
          <small>{text.unit}</small>
        </span>
        {test.rideFtp === undefined ? null : (
          <div className="fr-facts">
            <span data-testid="result-before">{text.before(test.rideFtp)}</span>
            {change === undefined ? null : (
              <span data-testid="result-change" className={change > 0 ? 'fr-up' : undefined}>
                {signed(change)}
              </span>
            )}
          </div>
        )}
        <p className="fr-line">
          {change === undefined || change > 0 ? text.adoptLater : text.spinDown}
        </p>
        <Button ref={button} variant="primary" size="lg" onClick={() => close.current()}>
          {text.continue}
        </Button>
      </div>
    </div>
  );
}

export const FtpEstimatePreview: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(
    <Estimate
      ctx={ctx}
      test={{ rideFtp: 250, ramp: { state: 'running', estimate: 254, step: 12, steps: 20 } }}
    />,
  );
  return () => root.unmount();
};

export const FtpEstimateWidget: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<FtpEstimateView ctx={ctx} />);
  return () => root.unmount();
};

export const FtpResultOverlay: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<FtpResultView ctx={ctx} />);
  return () => root.unmount();
};
