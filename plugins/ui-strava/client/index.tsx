// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type ServiceDefinition,
  type TrainingAccount,
  trainingAccountState,
  trainingConnectService,
  trainingDisconnectService,
} from '@ridrs/contracts';
import type { UiComponent, UiContext } from '@ridrs/ui-sdk';
import { useMessages } from '@ridrs/ui-sdk/react';
import { useLayoutEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { messages } from './i18n/index.ts';

/** The account this plugin shows: its key in `training.account` (ADR 0116). */
const SERVICE = 'strava';

/**
 * The look is the unified one (docs/design/unified); the connect button is Strava's orange, as
 * its brand guidelines ask. Class names carry the plugin's prefix; plugins share no code.
 */
const CSS = `
.sv-panel { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; height: 100%;
  padding: 20px; border: 0; border-radius: var(--ridrs-radius); box-shadow: var(--ridrs-edge);
  background: var(--ridrs-card-quiet); font: 500 14px var(--ridrs-font-text); color: var(--ridrs-text); }
.sv-caption { display: inline-flex; align-items: center; gap: 8px; color: var(--ridrs-text-muted); font-size: 13px; }
.sv-hint { color: var(--ridrs-text-muted); font-size: 13px; }
.sv-warn { color: var(--ridrs-warn); }
.sv-button { padding: 10px 20px; border: 0; border-radius: var(--ridrs-radius); box-shadow: var(--ridrs-edge);
  background: var(--ridrs-surface-raised); color: var(--ridrs-text-muted);
  font: 500 var(--ridrs-size-body) var(--ridrs-font-text); cursor: pointer; }
.sv-button.sv-brand { background: #fc4c02; color: #fff; }
.sv-button:focus-visible { outline: 2px solid var(--ridrs-focus, var(--ridrs-accent)); outline-offset: 2px; }
.sv-spin { display: inline-block; width: 14px; height: 14px; border-radius: 50%;
  border: 2px solid rgb(255 255 255 / .2); border-top-color: #fc4c02; animation: sv-spin 1s linear infinite; }
@keyframes sv-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .sv-spin { animation: none; } }
`;

function useAccount(ctx: UiContext): TrainingAccount | undefined {
  const [account, setAccount] = useState<TrainingAccount>();
  useLayoutEffect(
    () => ctx.state.watch(trainingAccountState, ({ entries }) => setAccount(entries.get(SERVICE))),
    [ctx],
  );
  return account;
}

function callAccount(ctx: UiContext, service: ServiceDefinition<{ readonly key: string }, unknown>): void {
  ctx.call(service, { key: SERVICE }).catch((error: unknown) =>
    ctx.logger.warn(`Strava: "${service.id}" was refused`, error),
  );
}

function StravaConnectionView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const account = useAccount(ctx);
  if (!account) {
    return null;
  }
  if (account.state === 'connecting') {
    return (
      <section className="sv-panel" data-testid="strava-connection">
        <style>{CSS}</style>
        <span className="sv-caption">
          <span className="sv-spin" aria-hidden="true" />
          {text.connecting}
        </span>
        <span className="sv-hint">{text.finishSignIn}</span>
      </section>
    );
  }
  if (account.state !== 'connected') {
    const rateLimited = account.reason === 'rate-limited';
    const message = account.reason === undefined ? undefined : text.accountReasons[account.reason];
    return (
      <section className="sv-panel" data-testid="strava-connection">
        <style>{CSS}</style>
        <span className="sv-caption">
          Strava · {rateLimited ? text.connectedAs(account.athleteName) : text.notConnected}
        </span>
        {message ? <span className="sv-hint sv-warn">{message}</span> : null}
        {rateLimited ? null : (
          <button type="button" className="sv-button sv-brand" onClick={() => callAccount(ctx, trainingConnectService)}>
            {account.reason === 'token-rejected' ? text.reconnect : text.connect}
          </button>
        )}
      </section>
    );
  }
  return (
    <section className="sv-panel" data-testid="strava-connection">
      <style>{CSS}</style>
      <span className="sv-caption">Strava · {text.connectedAs(account.athleteName)}</span>
      <span className="sv-hint">{text.uploads}</span>
      <button type="button" className="sv-button" onClick={() => callAccount(ctx, trainingDisconnectService)}>
        {text.disconnect}
      </button>
    </section>
  );
}

export const StravaConnection: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<StravaConnectionView ctx={ctx} />);
  return () => root.unmount();
};
