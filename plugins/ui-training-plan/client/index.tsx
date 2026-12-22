// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type ServiceDefinition,
  type TrainingAccount,
  trainingAccountState,
  trainingCalendarState,
  trainingConnectService,
  trainingDisconnectService,
  trainingRefreshService,
} from '@ridrs/contracts';
import { buttonClass } from '@ridrs/ui-preview';
import type { UiComponent, UiContext } from '@ridrs/ui-sdk';
import { useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { accountMessage } from './format.ts';
import { type Messages, messages } from './i18n/index.ts';
import { TrainingStyles } from './theme.tsx';

/** The service whose account this plugin shows: its key in the app state. */
const SERVICE = 'intervals.icu';

function IntervalsMark() {
  return (
    <span className="rt-mark" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="currentColor" focusable="false">
        <rect x="3" y="14" width="3.2" height="6" rx="1" />
        <rect x="8.2" y="10.5" width="3.2" height="9.5" rx="1" />
        <rect x="13.4" y="7" width="3.2" height="13" rx="1" />
        <rect x="18.6" y="4" width="3.2" height="16" rx="1" />
      </svg>
    </span>
  );
}

function Chevron() {
  return (
    <svg
      className="rt-chevron"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

/** Calls a service of the account; the planner answers once the work started, its state follows. */
function callAccount(
  ctx: UiContext,
  service: ServiceDefinition<{ readonly key: string }, unknown>,
): void {
  ctx
    .call(service, { key: SERVICE })
    .catch((error: unknown) =>
      ctx.logger.warn(`intervals.icu: "${service.id}" was refused`, error),
    );
}

/** After a rejected token the rider connects again; else for the first time. */
const connectLabel = (account: TrainingAccount, text: Messages): string =>
  account.reason === 'token-rejected' ? text.reconnect : text.connect;

/** The refresh reads at most once a minute (ADR 0078): the button rests for that long. */
const REFRESH_COOLDOWN_MS = 60_000;

function RefreshButton({ ctx, text }: { readonly ctx: UiContext; readonly text: Messages }) {
  const [resting, setResting] = useState(false);
  useEffect(() => {
    if (!resting) {
      return undefined;
    }
    const timer = setTimeout(() => setResting(false), REFRESH_COOLDOWN_MS);
    return () => clearTimeout(timer);
  }, [resting]);
  return (
    <button
      type="button"
      className={buttonClass('link')}
      disabled={resting}
      onClick={() => {
        setResting(true);
        callAccount(ctx, trainingRefreshService);
      }}
    >
      {text.refresh}
    </button>
  );
}

/**
 * The account of intervals.icu heading its column on the Data & connections tab of the settings
 * (ADR 0140, ADR 0150): its state, Connect or Reconnect, Refresh and Disconnect (ADR 0132).
 */
function IntervalsConnectionView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const account = useStateEntries(ctx, trainingAccountState).get(SERVICE);
  const offline = useStateEntries(ctx, trainingCalendarState).get(SERVICE)?.status === 'offline';
  if (!account) {
    return null;
  }

  if (account.state === 'connecting') {
    return (
      <section className="rt-panel" data-testid="intervals-connection">
        <TrainingStyles />
        <IntervalsMark />
        <div className="rt-info">
          <span className="rt-caption">
            <span className="rt-spin" aria-hidden="true" />
            {text.connecting}
          </span>
          <span className="rt-hint">{text.finishSignIn}</span>
        </div>
      </section>
    );
  }

  if (account.state !== 'connected') {
    const message = accountMessage(account, text);
    return (
      <section className="rt-panel" data-testid="intervals-connection">
        <TrainingStyles />
        <IntervalsMark />
        <div className="rt-info">
          <span className="rt-caption">
            <strong className="rt-service">intervals.icu</strong>
            <span className="rt-sep"> · </span>
            <span className="rt-state" data-tone={message ? 'warn' : undefined}>
              <span className="rt-dot" aria-hidden="true" />
              {account.reason === 'rate-limited'
                ? text.connectedAs(account.athleteName)
                : text.notConnected}
            </span>
          </span>
          {message ? <span className="rt-hint rt-warn">{message}</span> : null}
        </div>
        {account.reason === 'rate-limited' ? null : (
          <div className="rt-actions">
            <button
              type="button"
              className={buttonClass('secondary', 'sm')}
              onClick={() => callAccount(ctx, trainingConnectService)}
            >
              {connectLabel(account, text)}
              <Chevron />
            </button>
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="rt-panel" data-testid="intervals-connection">
      <TrainingStyles />
      <IntervalsMark />
      <div className="rt-info">
        <span className="rt-caption">
          <strong className="rt-service">intervals.icu</strong>
          <span className="rt-sep"> · </span>
          <span className="rt-state" data-tone={offline ? 'warn' : 'ok'}>
            <span className="rt-dot" aria-hidden="true" />
            {text.connectedAs(account.athleteName)}
            {offline ? ` · ${text.offline}` : ''}
          </span>
        </span>
      </div>
      <div className="rt-actions">
        <RefreshButton ctx={ctx} text={text} />
        <button
          type="button"
          className={buttonClass('link')}
          aria-label={text.disconnect}
          onClick={() => callAccount(ctx, trainingDisconnectService)}
        >
          {text.disconnectShort}
        </button>
      </div>
    </section>
  );
}

export const IntervalsConnection: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<IntervalsConnectionView ctx={ctx} />);
  return () => root.unmount();
};
