// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  activityStateChangedEvent,
  appLanguageSetService,
  athleteProfileState,
  type DataSource,
  DEFAULT_PROVIDER,
  dataSelectService,
  dataSourceState,
  dataToggleUploadService,
  dataUploadTargetsState,
  type Language,
  type StateDefinition,
  type TrainerShiftingMode,
  TRAINER_CATCH_UP_KEY,
  TRAINER_COMPENSATION_KEY,
  TRAINER_FREEWHEEL_KEY,
  trainerCatchUpSetService,
  trainerCatchUpState,
  trainerCompensationSetService,
  trainerCompensationState,
  trainerFreewheelSetService,
  trainerFreewheelState,
  trainerShiftingSetService,
  trainerShiftingState,
  TRAINER_SHIFTING_KEY,
  trainingAccountState,
  trainingCalendarState,
  trainingLibraryState,
  pluginsState,
  UPLOAD_TARGETS_KEY,
} from '@ridrs/contracts';
import { ActionButton, AreaPage, reactComponent, Toggle, useBack, userDocument } from '@ridrs/ui-preview';
import type { UiContext } from '@ridrs/ui-sdk';
import { useLanguage, useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { appVersion } from './about.generated.ts';
import { ControllerTab } from './controller-tab.tsx';
import { PluginsTab } from './plugins-tab.tsx';
import { messages } from './i18n/index.ts';
import { MediaPlaceSection } from './media-place.tsx';
import { type Chosen, LicensesPage } from './licenses-page.tsx';

/** Where the source code of ridrs is offered (AGPL-3.0 section 13). */
const SOURCE_CODE_URL = 'https://github.com/ridrs/ridrs.app';

/** From Lucide (ISC, see the folder's LICENSE), painted as a mask in the text colour. */
const SETTINGS = new URL('./assets/icons/settings.svg', import.meta.url).href;

// Not strict: documents kept before ADR 0072 still hold the language, which lives apart now.
const settingsSchema = z.object({
  units: z.enum(['metric', 'imperial']),
  sounds: z.boolean(),
  smoothing: z.enum(['off', '3s', '10s']),
  frameRate: z.boolean(),
});

type Settings = z.infer<typeof settingsSchema>;

const DEFAULTS: Settings = { units: 'metric', sounds: true, smoothing: '3s', frameRate: false };

/** The language the app starts in and goes back to with Reset. */
const DEFAULT_LANGUAGE: Language = 'en';

/**
 * The settings, kept at once (ADR 0059). Placeholders of the early alpha: nothing reads them yet;
 * the HUD keeps its metric units. The language is the app's (ADR 0072): app state of this plugin's
 * host side, changed through `app.set-language`.
 */
const useSettings = userDocument({ name: 'preview', version: 1, schema: settingsSchema }, DEFAULTS);

/** One choice of a few: each option a button, the chosen one pressed. */
function Choice<K extends keyof Settings>({
  ctx,
  name,
  setting,
  options,
}: {
  readonly ctx: UiContext;
  readonly name: string;
  readonly setting: K;
  readonly options: readonly { readonly value: Settings[K]; readonly label: string }[];
}) {
  const [state, change] = useSettings(ctx);
  return (
    <div className="pv-row" role="group" aria-label={name}>
      <span style={{ minWidth: 140 }}>{name}</span>
      {options.map((option) => (
        <button
          key={option.label}
          type="button"
          className="pv-chip"
          aria-pressed={state[setting] === option.value}
          onClick={() => change((s) => ({ ...s, [setting]: option.value }))}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** The app's language: each language a button named in its own language, the chosen one pressed. */
function LanguageChoice({ ctx, name }: { readonly ctx: UiContext; readonly name: string }) {
  const language = useLanguage(ctx);
  const choose = (next: Language) =>
    ctx
      .call(appLanguageSetService, { language: next })
      .catch((error: unknown) => ctx.logger.warn(`Could not change the language: ${String(error)}`));
  return (
    <div className="pv-row" role="group" aria-label={name}>
      <span style={{ minWidth: 140 }}>{name}</span>
      {LANGUAGE_NAMES.map((option) => (
        <button
          key={option.value}
          type="button"
          className="pv-chip"
          lang={option.value}
          aria-pressed={language === option.value}
          onClick={() => choose(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Who shifts the virtual gears (ADR 0134): ridrs over FTMS or the trainer over the Zwift protocol,
 * the chosen one pressed. Takes effect at once, also during a ride. The line below says what really
 * happens: a trainer without the Zwift service, or one that does not answer, leaves ridrs shifting.
 */
function ShiftingChoice({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const shifting = useStateEntries(ctx, trainerShiftingState).get(TRAINER_SHIFTING_KEY);
  const chosen = shifting?.chosen ?? 'app';
  const choose = (mode: TrainerShiftingMode) =>
    ctx
      .call(trainerShiftingSetService, { mode })
      .catch((error: unknown) => ctx.logger.warn(`Could not change the shifting: ${String(error)}`));
  const options: readonly { readonly value: TrainerShiftingMode; readonly label: string }[] = [
    { value: 'app', label: text.shiftingApp },
    { value: 'trainer', label: text.shiftingTrainer },
  ];
  return (
    <>
      <div className="pv-row" role="group" aria-label={text.shifting}>
        <span style={{ minWidth: 140 }}>{text.shifting}</span>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className="pv-chip"
            aria-pressed={chosen === option.value}
            onClick={() => choose(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
      <p className="pv-muted" role="status" data-testid="shifting-status">
        {text.shiftingStatus(chosen, shifting?.active ?? 'app', shifting?.zwift ?? 'idle', shifting?.connected ?? false)}
      </p>
    </>
  );
}

/**
 * The virtual freewheel (ADR 0135): on, the app owns the virtual speed, the trainer gets its
 * minimum load while the pedals are slower than the bike, and the real load comes back in a ramp
 * when they catch up. Works with both ways of shifting; off by default.
 */
function FreewheelChoice({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const on = useStateEntries(ctx, trainerFreewheelState).get(TRAINER_FREEWHEEL_KEY) ?? false;
  const shiftingNow = useStateEntries(ctx, trainerShiftingState).get(TRAINER_SHIFTING_KEY);
  // Offered as soon as the trainer shifting is CHOSEN, so that the rider can set it before a trainer
  // is connected. It takes effect only while that shifting is ACTIVE (`control-freewheel` checks
  // it); until then the status says so.
  const chosen = shiftingNow?.chosen ?? 'app';
  const active = shiftingNow?.active === 'trainer';
  const choose = (enabled: boolean) =>
    ctx
      .call(trainerFreewheelSetService, { enabled })
      .catch((error: unknown) => ctx.logger.warn(`Could not change the freewheel: ${String(error)}`));
  // Not offered with ridrs shifting: the study finds no robust gain there once the one scenario
  // that decides it is scored fairly (ADR 0135).
  if (chosen !== 'trainer') {
    return (
      <p className="pv-muted" role="status" data-testid="freewheel-status">
        {text.freewheel}: {text.trainerOnly}
      </p>
    );
  }
  return (
    <>
      <div className="pv-row" role="group" aria-label={text.freewheel}>
        <span style={{ minWidth: 140 }}>{text.freewheel}</span>
        <button
          type="button"
          className="pv-chip"
          aria-label={`${text.freewheel}: ${text.off}`}
          aria-pressed={!on}
          onClick={() => choose(false)}
        >
          {text.off}
        </button>
        <button
          type="button"
          className="pv-chip"
          aria-label={`${text.freewheel}: ${text.on}`}
          aria-pressed={on}
          onClick={() => choose(true)}
        >
          {text.on}
        </button>
      </div>
      <p className="pv-muted" role="status" data-testid="freewheel-status">
        {!on ? text.freewheelOff : active ? text.freewheelOn : text.waitingForTrainerShifting}
      </p>
    </>
  );
}

/**
 * The inertia compensation (ADR 0136): on a descent the trainer's flywheel is spun up faster than the
 * bike's mass would be; with it on, ridrs adds resistance while you accelerate down a descent. Off by default.
 */
function CompensationChoice({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const on = useStateEntries(ctx, trainerCompensationState).get(TRAINER_COMPENSATION_KEY) ?? false;
  const shiftingNow = useStateEntries(ctx, trainerShiftingState).get(TRAINER_SHIFTING_KEY);
  const chosen = shiftingNow?.chosen ?? 'app';
  const active = shiftingNow?.active === 'trainer';
  const freewheel = useStateEntries(ctx, trainerFreewheelState).get(TRAINER_FREEWHEEL_KEY) ?? false;
  // Offered as soon as the trainer shifting is chosen; it takes effect only while that shifting is
  // active and the virtual freewheel is on (ADR 0136; `device-ftms-trainer` checks both), and the
  // status says which is missing.
  if (chosen !== 'trainer') {
    return (
      <p className="pv-muted" role="status" data-testid="compensation-status">
        {text.compensation}: {text.compensationNeeds}
      </p>
    );
  }
  const choose = (enabled: boolean) =>
    ctx
      .call(trainerCompensationSetService, { enabled })
      .catch((error: unknown) => ctx.logger.warn(`Could not change the compensation: ${String(error)}`));
  return (
    <>
      <div className="pv-row" role="group" aria-label={text.compensation}>
        <span style={{ minWidth: 140 }}>{text.compensation}</span>
        <button
          type="button"
          className="pv-chip"
          aria-label={`${text.compensation}: ${text.off}`}
          aria-pressed={!on}
          onClick={() => choose(false)}
        >
          {text.off}
        </button>
        <button
          type="button"
          className="pv-chip"
          aria-label={`${text.compensation}: ${text.on}`}
          aria-pressed={on}
          onClick={() => choose(true)}
        >
          {text.on}
        </button>
      </div>
      <p className="pv-muted" role="status" data-testid="compensation-status">
        {!on
          ? text.compensationOff
          : !freewheel
            ? text.compensationWaitingForFreewheel
            : active
              ? text.compensationOn
              : text.waitingForTrainerShifting}
      </p>
    </>
  );
}

/**
 * The catch-up assist (ADR 0137): after an upshift, while the pedals are slower than the bike, a
 * little more incline, so that the trainer's bike slows sooner and the load comes back sooner. Off
 * by default; offered as soon as the trainer shifting is chosen, so that the rider can set it
 * before a trainer is connected. It takes effect while that shifting is active and the virtual
 * freewheel is off (`device-ftms-trainer` checks both), and the status says which is missing.
 */
function CatchUpChoice({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const on = useStateEntries(ctx, trainerCatchUpState).get(TRAINER_CATCH_UP_KEY) ?? false;
  const shiftingNow = useStateEntries(ctx, trainerShiftingState).get(TRAINER_SHIFTING_KEY);
  const chosen = shiftingNow?.chosen ?? 'app';
  const active = shiftingNow?.active === 'trainer';
  const freewheel = useStateEntries(ctx, trainerFreewheelState).get(TRAINER_FREEWHEEL_KEY) ?? false;
  if (chosen !== 'trainer') {
    return (
      <p className="pv-muted" role="status" data-testid="catch-up-status">
        {text.catchUp}: {text.trainerOnly}
      </p>
    );
  }
  const choose = (enabled: boolean) =>
    ctx
      .call(trainerCatchUpSetService, { enabled })
      .catch((error: unknown) => ctx.logger.warn(`Could not change the catch-up assist: ${String(error)}`));
  return (
    <>
      <div className="pv-row" role="group" aria-label={text.catchUp}>
        <span style={{ minWidth: 140 }}>{text.catchUp}</span>
        <button
          type="button"
          className="pv-chip"
          aria-label={`${text.catchUp}: ${text.off}`}
          aria-pressed={!on}
          onClick={() => choose(false)}
        >
          {text.off}
        </button>
        <button
          type="button"
          className="pv-chip"
          aria-label={`${text.catchUp}: ${text.on}`}
          aria-pressed={on}
          onClick={() => choose(true)}
        >
          {text.on}
        </button>
      </div>
      <p className="pv-muted" role="status" data-testid="catch-up-status">
        {!on
          ? text.catchUpOff
          : freewheel
            ? text.catchUpWaitingForFreewheel
            : active
              ? text.catchUpOn
              : text.waitingForTrainerShifting}
      </p>
    </>
  );
}

/** Every language by its own name, so that anyone finds theirs. */
const LANGUAGE_NAMES: readonly { readonly value: Language; readonly label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'de', label: 'Deutsch' },
];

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

/** ridrs first, then the other providers by their id. */
function inOrder<D>(providers: ReadonlyMap<string, DataSource<D>>): readonly DataSource<D>[] {
  return [...providers.values()].sort(
    (a, b) =>
      Number(b.provider === DEFAULT_PROVIDER) - Number(a.provider === DEFAULT_PROVIDER) ||
      a.provider.localeCompare(b.provider),
  );
}

/**
 * The source of a data type with a choice (ADR 0075): one button per provider that offers it, the
 * chosen one pressed, and the status of the chosen one beside them. A provider chooses its own
 * name, except ridrs on this device, which is named in the app's language.
 */
function SourceRow<D>({
  ctx,
  type,
  topic,
  name,
}: {
  readonly ctx: UiContext;
  /** The data type, the key of `data.source`. */
  readonly type: string;
  readonly topic: StateDefinition<DataSource<D>>;
  readonly name: string;
}) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const providers = useStateEntries(ctx, topic);
  const chosen = useStateEntries(ctx, dataSourceState).get(type)?.provider;
  const current = chosen ?? DEFAULT_PROVIDER;
  const status = providers.get(current);
  const choose = (provider: string) =>
    ctx
      .call(dataSelectService, { key: type, provider })
      .catch((error: unknown) => ctx.logger.warn(`Could not choose the source: ${String(error)}`));
  return (
    <div className="pv-row" role="group" aria-label={name}>
      <span style={{ minWidth: 140 }}>{name}</span>
      {inOrder(providers).map((provider) => (
        <button
          key={provider.provider}
          type="button"
          className="pv-chip"
          aria-pressed={provider.provider === current}
          onClick={() => choose(provider.provider)}
        >
          {provider.provider === DEFAULT_PROVIDER ? text.thisDevice : provider.label}
        </button>
      ))}
      {status ? (
        <span className="pv-muted" role="status">
          {text.status(
            status.status,
            status.fetchedAt === undefined
              ? undefined
              : new Date(status.fetchedAt).toLocaleTimeString(language, {
                  hour: '2-digit',
                  minute: '2-digit',
                }),
          )}
        </span>
      ) : null}
    </div>
  );
}

/** The workout library has no choice: it lists every provider, read only. */
function LibraryRow({ ctx, name }: { readonly ctx: UiContext; readonly name: string }) {
  const text = useMessages(ctx, messages);
  const providers = useStateEntries(ctx, trainingLibraryState);
  return (
    <div className="pv-row" role="group" aria-label={name}>
      <span style={{ minWidth: 140 }}>{name}</span>
      <span data-testid="library-providers">
        {inOrder(providers)
          .map((provider) => (provider.provider === DEFAULT_PROVIDER ? text.thisDevice : provider.label))
          .join(', ')}
      </span>
      <span className="pv-muted">{text.allReadOnly}</span>
    </div>
  );
}

/**
 * Which connected services receive finished rides on Save (ADR 0116): one toggleable chip per
 * upload provider, all enabled unless the rider switched one off.
 */
function UploadTargetsRow({ ctx, name }: { readonly ctx: UiContext; readonly name: string }) {
  const accounts = useStateEntries(ctx, trainingAccountState);
  const targets = useStateEntries(ctx, dataUploadTargetsState).get(UPLOAD_TARGETS_KEY);
  const disabled = new Set(targets?.disabled ?? []);
  if (accounts.size === 0) return null;
  const sorted = [...accounts.values()].sort((a, b) => a.service.localeCompare(b.service));
  const toggle = (provider: string, enabled: boolean) =>
    ctx
      .call(dataToggleUploadService, { provider, enabled })
      .catch((error: unknown) => ctx.logger.warn(`Could not toggle upload target: ${String(error)}`));
  return (
    <div className="pv-row" role="group" aria-label={name}>
      <span style={{ minWidth: 140 }}>{name}</span>
      {sorted.map((account) => {
        const enabled = !disabled.has(account.service);
        return (
          <button
            key={account.service}
            type="button"
            className="pv-chip"
            aria-pressed={enabled}
            onClick={() => toggle(account.service, !enabled)}
          >
            {account.label ?? account.service}
          </button>
        );
      })}
    </div>
  );
}

/** The tabs of the settings, in this order. */
const TABS = ['general', 'connections', 'controller', 'plugins'] as const;

/**
 * Where services such as Strava and intervals.icu are connected and disconnected (ADR 0140):
 * other plugins contribute their account cards to the Data & connections tab.
 */
const CONNECTION_SLOT = 'settings/connection';

const CONNECTIONS_CSS = `
.st-connections { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 14px; }
.st-connections > [data-contribution] { display: flex; min-width: 0; }
.st-connections > [data-contribution] > * { flex: 1 1 auto; min-width: 0; }
`;

/** The services' account cards, mounted from the \`settings/connection\` extension point. */
function ConnectionsTab({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const slot = useRef<HTMLDivElement>(null);
  useEffect(() => (slot.current ? ctx.slot(CONNECTION_SLOT, slot.current) : undefined), [ctx]);
  return (
    <section className="pv-section">
      <style>{CONNECTIONS_CSS}</style>
      <h2>{text.connections}</h2>
      <p className="pv-muted">{text.connectionsIntro}</p>
      <div ref={slot} className="st-connections" data-testid="slot-settings-connection" />
    </section>
  );
}

type Tab = (typeof TABS)[number];

/** The row of tabs: one button each, the shown one selected. */
function Tabs({
  tab,
  tabs,
  names,
  onChoose,
}: {
  readonly tab: Tab;
  readonly tabs: readonly Tab[];
  readonly names: Record<Tab, string>;
  readonly onChoose: (tab: Tab) => void;
}) {
  return (
    <div className="pv-row" role="tablist" aria-label={names.general}>
      {tabs.map((each) => (
        <button
          key={each}
          type="button"
          role="tab"
          id={`settings-tab-${each}`}
          className="pv-chip"
          aria-selected={tab === each}
          aria-pressed={tab === each}
          aria-controls={`settings-panel-${each}`}
          onClick={() => onChoose(each)}
        >
          {names[each]}
        </button>
      ))}
    </div>
  );
}

function SettingsView({ ctx, initialTab = 'general' }: { readonly ctx: UiContext; readonly initialTab?: Tab }) {
  const text = useMessages(ctx, messages);
  const [state, change] = useSettings(ctx);
  const [advanced, setAdvanced] = useState(false);
  // The licenses are a page inside the settings, not a dialog of their own: Back from them lands
  // in the settings (ADR 0073).
  const [licenses, setLicenses] = useState(false);
  const [chosen, setChosen] = useState<Chosen>();
  const riding = useRiding(ctx);
  const [tab, setTab] = useState<Tab>(initialTab);
  // The plugins page where the plugin manager lists plugins (ADR 0106).
  const plugins = useStateEntries(ctx, pluginsState).size > 0;
  const tabs = TABS.filter((each) => each !== 'plugins' || plugins);
  const tabBack = useRef<() => boolean>(undefined);
  useBack(ctx, () => {
    if (tabBack.current?.()) {
      return true;
    }
    if (chosen) {
      setChosen(undefined);
      return true;
    }
    if (licenses) {
      setLicenses(false);
      return true;
    }
    if (!advanced) return false;
    setAdvanced(false);
    return true;
  });
  if (licenses) {
    return (
      <LicensesPage
        text={text}
        chosen={chosen}
        onChoose={setChosen}
        onBack={() => (chosen ? setChosen(undefined) : setLicenses(false))}
      />
    );
  }
  return (
    <AreaPage title={text.title} intro={text.intro}>
      <Tabs tab={tab} tabs={tabs} names={text.tabs} onChoose={setTab} />
      <div role="tabpanel" id={`settings-panel-${tab}`} aria-labelledby={`settings-tab-${tab}`} className="pv-section" style={{ gap: 28 }}>
        {tab === 'general' ? (
          <>
              <section className="pv-section">
                <h2>{text.basics}</h2>
                <Choice
                  ctx={ctx}
                  name={text.units}
                  setting="units"
                  options={[
                    { value: 'metric', label: text.metric },
                    { value: 'imperial', label: text.imperial },
                  ]}
                />
                <LanguageChoice ctx={ctx} name={text.language} />
                <div className="pv-row">
                  <span style={{ minWidth: 140 }}>{text.sounds}</span>
                  <Toggle label={text.sounds} on={state.sounds} onChange={(on) => change((s) => ({ ...s, sounds: on }))}>
                    {state.sounds ? text.on : text.off}
                  </Toggle>
                </div>
              </section>
              <section className="pv-section">
                <h2>{text.trainer}</h2>
                <ShiftingChoice ctx={ctx} />
                <FreewheelChoice ctx={ctx} />
                <CompensationChoice ctx={ctx} />
                <CatchUpChoice ctx={ctx} />
              </section>
              <section className="pv-section">
                <h2>{text.dataSources}</h2>
                <SourceRow ctx={ctx} type="athlete.profile" topic={athleteProfileState} name={text.athleteProfile} />
                <SourceRow ctx={ctx} type="training.calendar" topic={trainingCalendarState} name={text.plannedWorkouts} />
                <LibraryRow ctx={ctx} name={text.workoutLibrary} />
                <UploadTargetsRow ctx={ctx} name={text.rideUploads} />
                {riding ? <p className="pv-muted">{text.riding}</p> : null}
              </section>
              <MediaPlaceSection ctx={ctx} />
              <section className="pv-section">
                <div className="pv-row">
                  <button
                    type="button"
                    className="pv-button"
                    aria-expanded={advanced}
                    onClick={() => setAdvanced((open) => !open)}
                  >
                    {text.advanced}
                  </button>
                  <button
                    type="button"
                    className="pv-button"
                    onClick={() => {
                      change(() => DEFAULTS);
                      ctx
                        .call(trainerCatchUpSetService, { enabled: false })
                        .catch((error: unknown) =>
                          ctx.logger.warn(`Could not change the catch-up assist: ${String(error)}`),
                        );
                      ctx
                        .call(trainerCompensationSetService, { enabled: false })
                        .catch((error: unknown) =>
                          ctx.logger.warn(`Could not change the compensation: ${String(error)}`),
                        );
                      ctx
                        .call(trainerFreewheelSetService, { enabled: false })
                        .catch((error: unknown) =>
                          ctx.logger.warn(`Could not change the freewheel: ${String(error)}`),
                        );
                      ctx
                        .call(trainerShiftingSetService, { mode: 'app' })
                        .catch((error: unknown) =>
                          ctx.logger.warn(`Could not change the shifting: ${String(error)}`),
                        );
                      ctx
                        .call(appLanguageSetService, { language: DEFAULT_LANGUAGE })
                        .catch((error: unknown) =>
                          ctx.logger.warn(`Could not change the language: ${String(error)}`),
                        );
                    }}
                  >
                    {text.reset}
                  </button>
                </div>
                {advanced ? (
                  <>
                    <Choice
                      ctx={ctx}
                      name={text.smoothing}
                      setting="smoothing"
                      options={[
                        { value: 'off', label: text.off },
                        { value: '3s', label: text.seconds(3) },
                        { value: '10s', label: text.seconds(10) },
                      ]}
                    />
                    <div className="pv-row">
                      <span style={{ minWidth: 140 }}>{text.frameRate}</span>
                      <Toggle
                        label={text.showFrameRate}
                        on={state.frameRate}
                        onChange={(on) => change((s) => ({ ...s, frameRate: on }))}
                      >
                        {state.frameRate ? text.shown : text.hidden}
                      </Toggle>
                    </div>
                  </>
                ) : null}
              </section>
              <p className="pv-muted">{text.placeholder}</p>
          </>
        ) : null}
        {tab === 'connections' ? <ConnectionsTab ctx={ctx} /> : null}
        {tab === 'controller' ? <ControllerTab ctx={ctx} backRef={tabBack} /> : null}
        {tab === 'plugins' ? <PluginsTab ctx={ctx} /> : null}
      </div>
      {/* About stays at the end of the settings, below every tab. */}
      <section className="pv-section">
          <h2>{text.about}</h2>
          <p>
            <strong>{text.appName}</strong> · {text.version(appVersion)}
          </p>
          <p>{text.licensedUnder}</p>
          <div className="pv-row">
            <a className="pv-button" href={SOURCE_CODE_URL} target="_blank" rel="noopener noreferrer">
              {text.sourceCode}
            </a>
            <button type="button" className="pv-button" onClick={() => setLicenses(true)}>
              {text.licensesAndCredits}
            </button>
          </div>
        </section>
    </AreaPage>
  );
}

export const SettingsScreen = reactComponent((ctx) => <SettingsView ctx={ctx} />);
/** The settings opened on Data & connections, as other screens link there (ADR 0140). */
export const SettingsConnectionsScreen = reactComponent((ctx) => <SettingsView ctx={ctx} initialTab="connections" />);
function SettingsActionView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  return <ActionButton ctx={ctx} screen="settings" label={text.title} icon={SETTINGS} />;
}

export const SettingsAction = reactComponent((ctx) => <SettingsActionView ctx={ctx} />);
