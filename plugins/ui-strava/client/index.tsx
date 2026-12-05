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
 * The head of Strava's column in the data matrix of the settings (ADR 0132, ADR 0140, ADR 0150):
 * the mark, the name, the state with its dot, and the actions as quiet links; the connect button
 * keeps Strava's brand orange (`#fc4c02`). Class names carry the plugin's prefix; plugins share no code.
 */
const CSS = `
.sv-panel { display: grid; grid-template-columns: 40px minmax(0, 1fr); align-items: start; gap: 2px 12px;
  font: 500 14px var(--ridrs-font-text); color: var(--ridrs-text); }
.sv-mark { grid-row: span 2; display: grid; place-items: center; width: 40px; height: 40px; border-radius: 10px;
  background: rgb(252 76 2 / .14); box-shadow: inset 0 0 0 1px rgb(252 76 2 / .32); color: #fc4c02; }
.sv-mark svg { width: 20px; height: 20px; display: block; }
.sv-info { display: contents; }
.sv-caption { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; min-width: 0; padding-top: 1px;
  color: var(--ridrs-text-muted); font-size: 13px; line-height: 1.3; }
.sv-service { color: var(--ridrs-text); font-size: 16px; font-weight: 600; }
.sv-sep { display: none; }
.sv-state { display: inline-flex; align-items: flex-start; gap: 6px; min-width: 0; font-weight: 500; }
.sv-state[data-tone="ok"] { color: var(--ridrs-text); }
.sv-state[data-tone="warn"] { color: var(--ridrs-warn); }
.sv-dot { width: 8px; height: 8px; margin-top: 5px; border-radius: 50%; background: rgb(176 189 209 / .45); flex: none; }
.sv-state[data-tone="ok"] .sv-dot { background: var(--ridrs-ok); box-shadow: 0 0 8px rgb(61 220 132 / .6); }
.sv-state[data-tone="warn"] .sv-dot { background: var(--ridrs-warn); }
.sv-hint { grid-column: 2; color: var(--ridrs-text-muted); font-size: 12.5px; line-height: 1.35; }
.sv-warn { color: var(--ridrs-warn); }
.sv-actions { grid-column: 1 / -1; display: flex; align-items: center; gap: 0 12px; flex-wrap: wrap; padding-top: 4px; }
.sv-button { display: inline-flex; align-items: center; gap: 6px; min-height: 28px; padding: 2px 0;
  border: 0; background: none; color: var(--ridrs-text-muted); font: 500 13px var(--ridrs-font-text);
  text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.sv-button.sv-brand { padding: 6px 12px; border-radius: var(--ridrs-radius-sm);
  background: linear-gradient(160deg, #fc4c02, #c83b00) #c83b00; color: #fff; font-weight: 600;
  text-decoration: none; }
.sv-chevron { width: 14px; height: 14px; opacity: .85; }
.sv-spin { display: inline-block; width: 14px; height: 14px; border-radius: 50%;
  border: 2px solid rgb(255 255 255 / .2); border-top-color: #fc4c02; animation: sv-spin 1s linear infinite; }
@keyframes sv-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .sv-spin { animation: none; } }
`;

/**
 * A neutral activity line, not Strava's logo: its marks may be used only as the files and in the
 * ways Strava's brand guidelines give (ADR 0132).
 */
function ServiceMark() {
  return (
    <span className="sv-mark" aria-hidden="true">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
      >
        <path d="M3 12h4l3-8 4 16 3-8h4" />
      </svg>
    </span>
  );
}

function Chevron() {
  return (
    <svg
      className="sv-chevron"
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
        <ServiceMark />
        <div className="sv-info">
          <span className="sv-caption">
            <span className="sv-spin" aria-hidden="true" />
            {text.connecting}
          </span>
          <span className="sv-hint">{text.finishSignIn}</span>
        </div>
      </section>
    );
  }
  if (account.state !== 'connected') {
    const rateLimited = account.reason === 'rate-limited';
    const message = account.reason === undefined ? undefined : text.accountReasons[account.reason];
    return (
      <section className="sv-panel" data-testid="strava-connection">
        <style>{CSS}</style>
        <ServiceMark />
        <div className="sv-info">
          <span className="sv-caption">
            <strong className="sv-service">Strava</strong>
            <span className="sv-sep"> · </span>
            <span className="sv-state" data-tone={message ? 'warn' : undefined}>
              <span className="sv-dot" aria-hidden="true" />
              {rateLimited ? text.connectedAs(account.athleteName) : text.notConnected}
            </span>
          </span>
          {message ? <span className="sv-hint sv-warn">{message}</span> : null}
        </div>
        {rateLimited ? null : (
          <div className="sv-actions">
            <button type="button" className="sv-button sv-brand" onClick={() => callAccount(ctx, trainingConnectService)}>
              {account.reason === 'token-rejected' ? text.reconnect : text.connect}
              <Chevron />
            </button>
          </div>
        )}
      </section>
    );
  }
  return (
    <section className="sv-panel" data-testid="strava-connection">
      <style>{CSS}</style>
      <ServiceMark />
      <div className="sv-info">
        <span className="sv-caption">
          <strong className="sv-service">Strava</strong>
          <span className="sv-sep"> · </span>
          <span className="sv-state" data-tone="ok">
            <span className="sv-dot" aria-hidden="true" />
            {text.connectedAs(account.athleteName)}
          </span>
        </span>
      </div>
      <div className="sv-actions">
        <button
          type="button"
          className="sv-button"
          aria-label={text.disconnect}
          onClick={() => callAccount(ctx, trainingDisconnectService)}
        >
          {text.disconnectShort}
        </button>
      </div>
    </section>
  );
}

export const StravaConnection: UiComponent = (container, ctx) => {
  const root = createRoot(container);
  root.render(<StravaConnectionView ctx={ctx} />);
  return () => root.unmount();
};
