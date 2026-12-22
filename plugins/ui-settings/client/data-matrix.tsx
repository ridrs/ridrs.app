// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  activityStateChangedEvent,
  athleteProfileState,
  type DataSource,
  DEFAULT_PROVIDER,
  dataLibrarySourcesState,
  dataSelectService,
  dataSourceState,
  dataToggleLibraryService,
  dataToggleUploadService,
  dataUploadTargetsState,
  LIBRARY_SOURCES_KEY,
  type StateDefinition,
  type TrainingAccount,
  trainingAccountState,
  trainingCalendarState,
  trainingLibraryState,
  UPLOAD_TARGETS_KEY,
} from '@ridrs/contracts';
import type { UiContext } from '@ridrs/ui-sdk';
import { useLanguage, useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import type { Messages } from './i18n/en.ts';
import { messages } from './i18n/index.ts';

/**
 * Where services such as Strava and intervals.icu are connected and disconnected (ADR 0140): each
 * service's card heads its column, mounted `for` its provider id (ADR 0150).
 */
const CONNECTION_SLOT = 'settings/connection';

/**
 * Data & connections as one matrix (ADR 0150): this device and every service as columns, what is
 * read and what is sent as rows. Rows are `display: contents`, so their cells sit in the grid's
 * columns while each row stays one group for assistive technology and the arrows.
 */
export const MATRIX_CSS = `
.st-matrix-scroll { overflow-x: auto; scroll-padding-left: var(--st-row-width); --st-row-width: 190px; padding: 4px; margin: -4px; }
.st-matrix { display: grid; grid-template-columns: minmax(var(--st-row-width), 1.15fr) repeat(var(--st-columns), minmax(170px, 1fr));
  min-width: calc(var(--st-row-width) + var(--st-columns) * 170px); border-radius: var(--ridrs-radius-lg, 18px);
  box-shadow: var(--ridrs-edge); background: rgb(7 12 22 / .55); overflow: clip; }
/* Keep the data type in sight when the service columns extend past the pane. */
.st-corner, .st-rowhead { position: sticky; left: 0; z-index: 1; }
.st-rowhead { background: var(--ridrs-card-bottom); }
@container settings (max-width: 540px) {
  .st-matrix-scroll { --st-row-width: min(40cqi, 150px); }
  .st-matrix .st-rowhead, .st-matrix .st-corner { padding: 12px 8px; overflow-wrap: anywhere; }
  .st-matrix .st-col { padding: 12px; }
  .st-matrix .st-band { position: sticky; left: 0; width: fit-content; padding-left: 8px; }
}
.st-corner, .st-col { display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 18px 20px;
  background: linear-gradient(160deg, #16243d, #0c1424) #0f192c; border-bottom: 1px solid var(--ridrs-line); }
.st-col { border-left: 1px solid var(--ridrs-line); }
.st-corner h2 { margin: 0; }
.st-corner p { margin: 0; color: var(--ridrs-text-muted); font-size: 14px; line-height: 1.35; }
.st-col-head { display: grid; grid-template-columns: 40px minmax(0, 1fr); align-items: center; gap: 2px 12px; }
.st-col-mark { grid-row: span 2; align-self: start; display: grid; place-items: center; width: 40px; height: 40px; border-radius: 10px;
  background: #05080f; box-shadow: inset 0 0 0 1px var(--ridrs-line); color: var(--ridrs-text);
  font: 600 16px var(--ridrs-font-text); }
.st-col-mark svg { width: 20px; height: 20px; }
.st-col-service { grid-column: 2; padding-top: 1px; overflow: hidden; color: var(--ridrs-text); font-size: 16px; font-weight: 600; text-overflow: ellipsis;
  white-space: nowrap; }
.st-col-state { grid-column: 2; color: var(--ridrs-text-muted); font-size: 13px; }
.st-card-slot[hidden] { display: none; }
.st-card-slot > [data-contribution] { display: flex; min-width: 0; }
.st-card-slot > [data-contribution] > * { flex: 1 1 auto; min-width: 0; }
.st-band { grid-column: 1 / -1; padding: 12px 20px; color: var(--ridrs-info);
  background: var(--ridrs-surface);
  font: 500 11px var(--ridrs-font-mono); letter-spacing: .12em; text-transform: uppercase; }
.st-band[data-next] { border-top: 1px solid var(--ridrs-line); }
.st-matrix [data-row] { display: contents; }
.st-rowhead { display: flex; flex-direction: column; justify-content: center; gap: 2px; min-height: 76px;
  padding: 12px 20px; }
.st-rowhead strong { color: var(--ridrs-text); font-size: 15px; font-weight: 500; }
.st-rowhead span { color: var(--ridrs-text-muted); font-size: 13px; line-height: 1.3; }
/* Every cell is a control over one line of status, kept even when empty, so the controls of a row
   stay on one line whatever stands below them. */
.st-cell { display: grid; grid-template-rows: 1fr 32px 1fr; justify-items: center; align-items: center;
  min-height: 76px; padding: 6px 12px; text-align: center; }
.st-cell { border-left: 1px solid var(--ridrs-line); }
.st-matrix [data-row] + [data-row] > * { border-top: 1px solid var(--ridrs-line); }
.st-matrix [data-row]:is(:focus-within, :hover) > * { background: var(--ridrs-surface-raised); }
.st-cell > :first-child { grid-row: 2; }
.st-cell > :nth-child(2) { grid-row: 3; align-self: start; padding-top: 4px; }
.st-dash { color: rgb(176 189 209 / .4); }
.st-radio { position: relative; display: grid; place-items: center; width: 30px; height: 30px; padding: 0;
  border: 2px solid rgb(176 189 209 / .45); border-radius: 50%; background: transparent; cursor: pointer; }
.st-radio[aria-checked="true"] { border-color: var(--ridrs-accent); }
.st-radio[aria-checked="true"]::after { content: ""; width: 14px; height: 14px; border-radius: 50%;
  background: var(--ridrs-accent); }
.st-status { color: var(--ridrs-text-muted); font-size: 12px; line-height: 1.3; }
.st-status[data-tone="ok"] { color: var(--ridrs-ok); }
.st-status[data-tone="warn"] { color: var(--ridrs-warn); }
.st-switch { position: relative; display: inline-flex; align-items: center; justify-content: flex-end;
  width: 66px; height: 32px; padding: 0 11px; border: 0; border-radius: var(--ridrs-radius-pill, 999px);
  background: rgb(255 255 255 / .1); color: var(--ridrs-text-muted); font: 700 12px var(--ridrs-font-mono);
  letter-spacing: .06em; cursor: pointer; }
.st-switch::after { content: ""; position: absolute; top: 4px; left: 4px; width: 24px; height: 24px;
  border-radius: 50%; background: var(--ridrs-text-muted); transition: left .15s ease; }
.st-switch[aria-checked="true"] { justify-content: flex-start; background: var(--ridrs-ok); color: #052313; }
.st-switch[aria-checked="true"]::after { left: calc(100% - 28px); background: #0b1220; }
/* Locked on: this device always keeps it. Quieter than a switch that can change, still plainly on. */
.st-switch:disabled { background: rgb(61 220 132 / .28); color: rgb(241 245 249 / .8); cursor: default; }
.st-switch:disabled::after { background: rgb(241 245 249 / .75); }
@media (prefers-reduced-motion: reduce) { .st-switch::after { transition: none; } }
`;

/** A phone, the mark of this device's column (from Lucide, ISC). */
function DeviceMark() {
  return (
    <span className="st-col-mark" aria-hidden="true">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
      >
        <rect x="5" y="2" width="14" height="20" rx="2" />
        <path d="M12 18h.01" />
      </svg>
    </span>
  );
}

/** Whether a ride is under way: a new source then applies from the next ride. */
function useRiding(ctx: UiContext): boolean {
  const [riding, setRiding] = useState(false);
  useEffect(
    () =>
      ctx.events.subscribe(activityStateChangedEvent, ({ payload }) =>
        setRiding(payload.state === 'running' || payload.state === 'paused'),
      ),
    [ctx],
  );
  return riding;
}

/** A column of the matrix: a provider by its id and the name it gives itself. */
interface Column {
  readonly provider: string;
  readonly label: string;
}

/** The state of an account as its column says it, for a service without a card of its own. */
function accountState(account: TrainingAccount, text: Messages): string {
  if (account.state === 'connected') {
    return account.athleteName ?? text.matrix.connected;
  }
  return account.state === 'connecting' ? text.matrix.connecting : text.matrix.notConnected;
}

/**
 * The head of a service's column: its own card from `settings/connection`, mounted for its id;
 * without one, its name and state.
 */
function ServiceHead({
  ctx,
  column,
  account,
}: {
  readonly ctx: UiContext;
  readonly column: Column;
  readonly account?: TrainingAccount;
}) {
  const text = useMessages(ctx, messages);
  const slot = useRef<HTMLDivElement>(null);
  const [card, setCard] = useState(false);
  useEffect(() => {
    const container = slot.current;
    if (!container) {
      return undefined;
    }
    const check = () => setCard(container.querySelector('[data-contribution] > *') !== null);
    const observer = new MutationObserver(check);
    observer.observe(container, { childList: true, subtree: true });
    const release = ctx.slot(CONNECTION_SLOT, container, { for: column.provider });
    check();
    return () => {
      observer.disconnect();
      release();
    };
  }, [ctx, column.provider]);
  return (
    <div className="st-col" data-column={column.provider} data-column-name={column.label}>
      <div ref={slot} className="st-card-slot" hidden={!card} />
      {card ? null : (
        <div className="st-col-head">
          <span className="st-col-mark" aria-hidden="true">
            {column.label.charAt(0).toUpperCase()}
          </span>
          <span className="st-col-service">{column.label}</span>
          <span className="st-col-state">
            {account ? accountState(account, text) : text.matrix.noAccount}
          </span>
        </div>
      )}
    </div>
  );
}

/** ridrs first, then the other providers by their name. */
function columnsOf(labels: ReadonlyMap<string, string>, thisDevice: string): readonly Column[] {
  return [
    { provider: DEFAULT_PROVIDER, label: thisDevice },
    ...[...labels]
      .filter(([provider]) => provider !== DEFAULT_PROVIDER)
      .map(([provider, label]) => ({ provider, label }))
      .sort((a, b) => a.label.localeCompare(b.label) || a.provider.localeCompare(b.provider)),
  ];
}

const Dash = () => (
  <span className="st-dash" aria-hidden="true">
    —
  </span>
);

/**
 * The source of a data type with a choice (ADR 0075): a radio per provider that offers it, the
 * chosen one checked with its status below it.
 */
function SourceRow<D>({
  ctx,
  type,
  topic,
  name,
  hint,
  columns,
}: {
  readonly ctx: UiContext;
  /** The data type, the key of `data.source`. */
  readonly type: string;
  readonly topic: StateDefinition<DataSource<D>>;
  readonly name: string;
  readonly hint: string;
  readonly columns: readonly Column[];
}) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const providers = useStateEntries(ctx, topic);
  const current = useStateEntries(ctx, dataSourceState).get(type)?.provider ?? DEFAULT_PROVIDER;
  const choose = (provider: string) =>
    ctx
      .call(dataSelectService, { key: type, provider })
      .catch((error: unknown) => ctx.logger.warn(`Could not choose the source: ${String(error)}`));
  return (
    <div role="radiogroup" aria-label={name} data-row={type}>
      <div className="st-rowhead">
        <strong>{name}</strong>
        <span>{hint}</span>
      </div>
      {columns.map(({ provider }) => {
        const source = providers.get(provider);
        if (!source) {
          return (
            <div key={provider} className="st-cell">
              <Dash />
            </div>
          );
        }
        const chosen = provider === current;
        const loadedAt =
          source.fetchedAt === undefined
            ? undefined
            : new Date(source.fetchedAt).toLocaleTimeString(language, {
                hour: '2-digit',
                minute: '2-digit',
              });
        return (
          <div key={provider} className="st-cell">
            <button
              type="button"
              role="radio"
              className="st-radio"
              aria-checked={chosen}
              aria-label={`${name}: ${provider === DEFAULT_PROVIDER ? text.thisDevice : source.label}`}
              onClick={() => choose(provider)}
            />
            {chosen ? (
              <span
                className="st-status"
                role="status"
                data-tone={
                  source.status === 'ready'
                    ? 'ok'
                    : source.status === 'loading'
                      ? undefined
                      : 'warn'
                }
              >
                {text.status(source.status, loadedAt)}
              </span>
            ) : (
              <span className="st-status" aria-hidden="true" />
            )}
          </div>
        );
      })}
    </div>
  );
}

/** One switch of the matrix: "ON" or "OFF" inside, named by its row and provider. */
function Switch({
  name,
  on,
  disabled = false,
  text,
  onChange,
}: {
  readonly name: string;
  readonly on: boolean;
  readonly disabled?: boolean;
  readonly text: Messages;
  readonly onChange?: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      className="st-switch"
      aria-checked={on}
      aria-label={name}
      disabled={disabled}
      onClick={() => onChange?.(!on)}
    >
      <span aria-hidden="true">{on ? text.matrix.on : text.matrix.off}</span>
    </button>
  );
}

/**
 * Data & connections (ADR 0150): the sources read, the libraries included and the rides sent, by
 * provider. This device's library and its rides are always kept: their switches are on and
 * disabled.
 */
export function DataMatrix({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const riding = useRiding(ctx);
  const accounts = useStateEntries(ctx, trainingAccountState);
  const profiles = useStateEntries(ctx, athleteProfileState);
  const calendars = useStateEntries(ctx, trainingCalendarState);
  const libraries = useStateEntries(ctx, trainingLibraryState);
  const excluded = new Set(
    useStateEntries(ctx, dataLibrarySourcesState).get(LIBRARY_SOURCES_KEY)?.excluded ?? [],
  );
  const disabledUploads = new Set(
    useStateEntries(ctx, dataUploadTargetsState).get(UPLOAD_TARGETS_KEY)?.disabled ?? [],
  );

  // Every provider of a data type, and every service with an account, by the name it gives itself.
  const labels = new Map<string, string>();
  for (const topic of [profiles, calendars, libraries]) {
    for (const [provider, source] of topic) labels.set(provider, source.label);
  }
  for (const [service, account] of accounts) labels.set(service, account.label ?? service);
  const columns = columnsOf(labels, text.matrix.thisDevice);

  const nameOf = (provider: string) =>
    provider === DEFAULT_PROVIDER ? text.thisDevice : (labels.get(provider) ?? provider);
  const includeLibrary = (provider: string, included: boolean) =>
    ctx
      .call(dataToggleLibraryService, { provider, included })
      .catch((error: unknown) => ctx.logger.warn(`Could not change the library: ${String(error)}`));
  const toggleUpload = (provider: string, enabled: boolean) =>
    ctx
      .call(dataToggleUploadService, { provider, enabled })
      .catch((error: unknown) =>
        ctx.logger.warn(`Could not toggle upload target: ${String(error)}`),
      );

  return (
    <section className="pv-section" data-testid="slot-settings-connection">
      <div className="st-matrix-scroll">
        <div
          className="st-matrix"
          data-testid="data-matrix"
          style={{ '--st-columns': columns.length } as CSSProperties}
        >
          <div className="st-corner">
            <h2 data-label>{text.dataSources}</h2>
            <p>{text.matrix.intro}</p>
          </div>
          {columns.map((column) =>
            column.provider === DEFAULT_PROVIDER ? (
              <div
                key={column.provider}
                className="st-col"
                data-column={column.provider}
                data-column-name={column.label}
              >
                <div className="st-col-head">
                  <DeviceMark />
                  <span className="st-col-service">{column.label}</span>
                  <span className="st-col-state">{text.matrix.alwaysOn}</span>
                </div>
              </div>
            ) : (
              <ServiceHead
                key={column.provider}
                ctx={ctx}
                column={column}
                account={accounts.get(column.provider)}
              />
            ),
          )}

          <div className="st-band">{text.matrix.readFrom}</div>
          <SourceRow
            ctx={ctx}
            type="athlete.profile"
            topic={athleteProfileState}
            name={text.athleteProfile}
            hint={text.matrix.athleteProfileHint}
            columns={columns}
          />
          <SourceRow
            ctx={ctx}
            type="training.calendar"
            topic={trainingCalendarState}
            name={text.plannedWorkouts}
            hint={text.matrix.plannedWorkoutsHint}
            columns={columns}
          />
          <div role="group" aria-label={text.workoutLibrary} data-row="training.library">
            <div className="st-rowhead">
              <strong>{text.workoutLibrary}</strong>
              <span>{text.matrix.workoutLibraryHint}</span>
            </div>
            {columns.map(({ provider }) => {
              const name = `${text.workoutLibrary}: ${nameOf(provider)}`;
              if (provider === DEFAULT_PROVIDER) {
                return (
                  <div key={provider} className="st-cell">
                    {libraries.has(provider) ? (
                      <>
                        <Switch name={name} on disabled text={text} />
                        <span className="st-status">{text.matrix.alwaysIncluded}</span>
                      </>
                    ) : (
                      <Dash />
                    )}
                  </div>
                );
              }
              const offered = libraries.has(provider) || excluded.has(provider);
              return (
                <div key={provider} className="st-cell">
                  {offered ? (
                    <>
                      <Switch
                        name={name}
                        on={!excluded.has(provider)}
                        text={text}
                        onChange={(on) => includeLibrary(provider, on)}
                      />
                      <span className="st-status">
                        {excluded.has(provider) ? text.matrix.leftOut : ''}
                      </span>
                    </>
                  ) : (
                    <Dash />
                  )}
                </div>
              );
            })}
          </div>

          <div className="st-band" data-next>
            {text.matrix.uploadTo}
          </div>
          <div role="group" aria-label={text.finishedRides} data-row="rides">
            <div className="st-rowhead">
              <strong>{text.finishedRides}</strong>
              <span>{text.matrix.finishedRidesHint}</span>
            </div>
            {columns.map(({ provider }) => {
              const name = `${text.finishedRides}: ${nameOf(provider)}`;
              if (provider === DEFAULT_PROVIDER) {
                return (
                  <div key={provider} className="st-cell">
                    <Switch name={name} on disabled text={text} />
                    <span className="st-status">{text.matrix.alwaysSaved}</span>
                  </div>
                );
              }
              return (
                <div key={provider} className="st-cell">
                  {accounts.has(provider) ? (
                    <>
                      <Switch
                        name={name}
                        on={!disabledUploads.has(provider)}
                        text={text}
                        onChange={(on) => toggleUpload(provider, on)}
                      />
                      <span className="st-status">
                        {disabledUploads.has(provider) ? text.matrix.notSent : ''}
                      </span>
                    </>
                  ) : (
                    <Dash />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {riding ? <p className="pv-muted">{text.riding}</p> : null}
    </section>
  );
}
