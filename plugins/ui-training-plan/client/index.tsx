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
import type { UiComponent, UiContext } from '@ridrs/ui-sdk';
import { useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { accountMessage } from './format.ts';
import { type Messages, messages } from './i18n/index.ts';
import { TrainingStyles } from './theme.tsx';

/** The service whose account this plugin shows: its key in the app state. */
const SERVICE = 'intervals.icu';

/** Calls a service of the account; the planner answers once the work started, its state follows. */
function callAccount(ctx: UiContext, service: ServiceDefinition<{ readonly key: string }, unknown>): void {
  ctx.call(service, { key: SERVICE }).catch((error: unknown) =>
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
      className="rt-button"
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
 * The account of intervals.icu in the Me area: its state, Connect or Reconnect, Refresh and
 * Disconnect. The planned workouts themselves are in the next ride on the Ride page (ADR 0123).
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
        <span className="rt-caption">
          <span className="rt-spin" aria-hidden="true" />
          {text.connecting}
        </span>
        <span className="rt-hint">{text.finishSignIn}</span>
      </section>
    );
  }

  if (account.state !== 'connected') {
    const message = accountMessage(account, text);
    return (
      <section className="rt-panel" data-testid="intervals-connection">
        <TrainingStyles />
        <span className="rt-caption">
          intervals.icu · {account.reason === 'rate-limited' ? text.connectedAs(account.athleteName) : text.notConnected}
        </span>
        {message ? <span className="rt-hint rt-warn">{message}</span> : null}
        {account.reason === 'rate-limited' ? null : (
          <button
            type="button"
            className="rt-button"
            onClick={() => callAccount(ctx, trainingConnectService)}
          >
            {connectLabel(account, text)}
          </button>
        )}
      </section>
    );
  }

  return (
    <section className="rt-panel" data-testid="intervals-connection">
      <TrainingStyles />
      <span className="rt-caption">
        intervals.icu · {text.connectedAs(account.athleteName)}
        {offline ? ` · ${text.offline}` : ''}
      </span>
      <span className="rt-hint">{text.comesFromHere}</span>
      <RefreshButton ctx={ctx} text={text} />
      <button
        type="button"
        className="rt-button rt-quiet"
        onClick={() => callAccount(ctx, trainingDisconnectService)}
      >
        {text.disconnect}
      </button>
    </section>
  );
}

export const IntervalsConnection: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<IntervalsConnectionView ctx={ctx} />);
  return () => root.unmount();
};
