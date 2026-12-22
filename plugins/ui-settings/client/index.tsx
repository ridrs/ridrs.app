// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  appLanguageSetService,
  DEFAULT_HUD,
  hudSettingsSetService,
  type Language,
  pluginsState,
  TRAINER_CATCH_UP_KEY,
  TRAINER_COMPENSATION_KEY,
  TRAINER_FREEWHEEL_KEY,
  TRAINER_SHIFTING_KEY,
  type TrainerShiftingMode,
  trainerCatchUpSetService,
  trainerCatchUpState,
  trainerCompensationSetService,
  trainerCompensationState,
  trainerFreewheelSetService,
  trainerFreewheelState,
  trainerShiftingSetService,
  trainerShiftingState,
} from '@ridrs/contracts';
import {
  ActionButton,
  buttonClass,
  DialogHeader,
  PREVIEW_CSS,
  PreviewLabel,
  reactComponent,
  Toggle,
  useBack,
  userDocument,
} from '@ridrs/ui-preview';
import type { UiContext } from '@ridrs/ui-sdk';
import { useLanguage, useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { type ReactNode, useId, useRef, useState } from 'react';
import { z } from 'zod';
import { appVersion } from './about.generated.ts';
import { ControllerTab } from './controller-tab.tsx';
import { DataMatrix, MATRIX_CSS } from './data-matrix.tsx';
import { HudTab } from './hud-tab.tsx';
import { messages } from './i18n/index.ts';
import { type Chosen, LicensesPage } from './licenses-page.tsx';
import { MediaPlaceSection } from './media-place.tsx';
import { PluginsTab } from './plugins-tab.tsx';
import { StreamCacheSection } from './stream-cache.tsx';
import { SETTINGS_CSS } from './style.ts';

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

/** Keep the explanation with the choice even when the controls wrap below it. */
function SettingRow({
  name,
  children,
  status,
  testId,
}: {
  readonly name: string;
  readonly children: ReactNode;
  readonly status?: string;
  readonly testId?: string;
}) {
  const id = useId();
  return (
    <div
      className="st-setting"
      role="group"
      aria-label={name}
      aria-describedby={status ? id : undefined}
    >
      <div>
        <span>{name}</span>
        {status ? (
          <p className="pv-muted" role="status" id={id} data-testid={testId}>
            {status}
          </p>
        ) : null}
      </div>
      <div className="st-options">{children}</div>
    </div>
  );
}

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
    <SettingRow name={name}>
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
    </SettingRow>
  );
}

/** The app's language: each language a button named in its own language, the chosen one pressed. */
function LanguageChoice({ ctx, name }: { readonly ctx: UiContext; readonly name: string }) {
  const language = useLanguage(ctx);
  const choose = (next: Language) =>
    ctx
      .call(appLanguageSetService, { language: next })
      .catch((error: unknown) =>
        ctx.logger.warn(`Could not change the language: ${String(error)}`),
      );
  return (
    <SettingRow name={name}>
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
    </SettingRow>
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
      .catch((error: unknown) =>
        ctx.logger.warn(`Could not change the shifting: ${String(error)}`),
      );
  const options: readonly { readonly value: TrainerShiftingMode; readonly label: string }[] = [
    { value: 'app', label: text.shiftingApp },
    { value: 'trainer', label: text.shiftingTrainer },
  ];
  return (
    <SettingRow
      name={text.shifting}
      testId="shifting-status"
      status={text.shiftingStatus(
        chosen,
        shifting?.active ?? 'app',
        shifting?.zwift ?? 'idle',
        shifting?.connected ?? false,
      )}
    >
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
    </SettingRow>
  );
}

function OnOff({
  name,
  on,
  choose,
  offLabel,
  onLabel,
}: {
  readonly name: string;
  readonly on: boolean;
  readonly choose: (enabled: boolean) => void;
  readonly offLabel: string;
  readonly onLabel: string;
}) {
  return (
    <>
      {[false, true].map((enabled) => {
        const label = enabled ? onLabel : offLabel;
        return (
          <button
            key={label}
            type="button"
            className="pv-chip"
            aria-label={`${name}: ${label}`}
            aria-pressed={on === enabled}
            onClick={() => choose(enabled)}
          >
            {label}
          </button>
        );
      })}
    </>
  );
}

/**
 * The virtual freewheel (ADR 0135): on, the app owns the virtual speed, the trainer gets its
 * minimum load while the pedals are slower than the bike, and the real load comes back in a ramp
 * when they catch up. Off by default and offered only with trainer shifting.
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
      .catch((error: unknown) =>
        ctx.logger.warn(`Could not change the freewheel: ${String(error)}`),
      );
  // Not offered with ridrs shifting: the study finds no robust gain there once the one scenario
  // that decides it is scored fairly (ADR 0135).
  if (chosen !== 'trainer') {
    return (
      <p className="pv-muted" role="status" data-testid="freewheel-status">
        <strong>{text.freewheel}:</strong> {text.trainerOnly}
      </p>
    );
  }
  return (
    <SettingRow
      name={text.freewheel}
      testId="freewheel-status"
      status={!on ? text.freewheelOff : active ? text.freewheelOn : text.waitingForTrainerShifting}
    >
      <OnOff name={text.freewheel} on={on} choose={choose} offLabel={text.off} onLabel={text.on} />
    </SettingRow>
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
        <strong>{text.compensation}:</strong> {text.compensationNeeds}
      </p>
    );
  }
  const choose = (enabled: boolean) =>
    ctx
      .call(trainerCompensationSetService, { enabled })
      .catch((error: unknown) =>
        ctx.logger.warn(`Could not change the compensation: ${String(error)}`),
      );
  return (
    <SettingRow
      name={text.compensation}
      testId="compensation-status"
      status={
        !on
          ? text.compensationOff
          : !freewheel
            ? text.compensationWaitingForFreewheel
            : active
              ? text.compensationOn
              : text.waitingForTrainerShifting
      }
    >
      <OnOff
        name={text.compensation}
        on={on}
        choose={choose}
        offLabel={text.off}
        onLabel={text.on}
      />
    </SettingRow>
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
        <strong>{text.catchUp}:</strong> {text.trainerOnly}
      </p>
    );
  }
  const choose = (enabled: boolean) =>
    ctx
      .call(trainerCatchUpSetService, { enabled })
      .catch((error: unknown) =>
        ctx.logger.warn(`Could not change the catch-up assist: ${String(error)}`),
      );
  return (
    <SettingRow
      name={text.catchUp}
      testId="catch-up-status"
      status={
        !on
          ? text.catchUpOff
          : freewheel
            ? text.catchUpWaitingForFreewheel
            : active
              ? text.catchUpOn
              : text.waitingForTrainerShifting
      }
    >
      <OnOff name={text.catchUp} on={on} choose={choose} offLabel={text.off} onLabel={text.on} />
    </SettingRow>
  );
}

/** Every language by its own name, so that anyone finds theirs. */
const LANGUAGE_NAMES: readonly { readonly value: Language; readonly label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'de', label: 'Deutsch' },
];

/** The tabs of the settings, in this order. */
const TABS = ['general', 'hud', 'connections', 'controller', 'plugins'] as const;

type Tab = (typeof TABS)[number];

// Simple line icons for the destinations. The labels stay visible at every width.
const TAB_PATHS: Record<Tab, string> = {
  hud: 'M3 19a10 10 0 1 1 18 0H3ZM12 15l5-6M6 13h1m5-7v1m5 6h1',
  general:
    'M3 7h3m4 0h11M3 17h11m4 0h3M10 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M18 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  connections: 'M9 15l6-6M7 10l-3 3a5 5 0 0 0 7 7l3-3M10 7l3-3a5 5 0 0 1 7 7l-3 3',
  controller: 'M8 5h8q4 0 5 6l1 6q0 5-6-1H8q-6 6-6 1l1-6q1-6 5-6ZM6 11h4m-2-2v4m7-1h.2M18 10h.2',
  plugins: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 17.5h7m-3.5-3.5v7',
};

/** The menu of tabs on the left (ADR 0150): one button each, the shown one selected. */
function Tabs({
  tab,
  tabs,
  names,
  label,
  onChoose,
}: {
  readonly tab: Tab;
  readonly tabs: readonly Tab[];
  readonly names: Record<Tab, string>;
  readonly label: string;
  readonly onChoose: (tab: Tab) => void;
}) {
  return (
    <div className="st-tabs" role="tablist" aria-label={label} aria-orientation="vertical">
      {tabs.map((each) => (
        <button
          key={each}
          type="button"
          role="tab"
          id={`settings-tab-${each}`}
          className="st-tab"
          aria-selected={tab === each}
          aria-controls={`settings-panel-${each}`}
          onClick={() => onChoose(each)}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d={TAB_PATHS[each]} />
          </svg>
          {names[each]}
        </button>
      ))}
    </div>
  );
}

function SettingsView({
  ctx,
  initialTab = 'general',
}: {
  readonly ctx: UiContext;
  readonly initialTab?: Tab;
}) {
  const text = useMessages(ctx, messages);
  const [state, change] = useSettings(ctx);
  const [advanced, setAdvanced] = useState(false);
  // The licenses are a page inside the settings, not a dialog of their own: Back from them lands
  // in the settings (ADR 0073).
  const [licenses, setLicenses] = useState(false);
  const [chosen, setChosen] = useState<Chosen>();
  const [tab, setTab] = useState<Tab>(initialTab);
  // The plugins page where the plugin manager lists plugins (ADR 0106).
  const plugins = useStateEntries(ctx, pluginsState).size > 0;
  const tabs = TABS.filter((each) =>
    each === 'hud' ? ctx.hasScreen('activity') : each !== 'plugins' || plugins,
  );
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
    if (tab !== 'general' || !advanced) return false;
    setAdvanced(false);
    return true;
  });
  const warn = (what: string) => (error: unknown) =>
    ctx.logger.warn(`Could not change ${what}: ${String(error)}`);
  const reset = () => {
    change(() => DEFAULTS);
    ctx.call(hudSettingsSetService, DEFAULT_HUD).catch(warn('the HUD'));
    ctx.call(trainerCatchUpSetService, { enabled: false }).catch(warn('the catch-up assist'));
    ctx.call(trainerCompensationSetService, { enabled: false }).catch(warn('the compensation'));
    ctx.call(trainerFreewheelSetService, { enabled: false }).catch(warn('the freewheel'));
    ctx.call(trainerShiftingSetService, { mode: 'app' }).catch(warn('the shifting'));
    ctx.call(appLanguageSetService, { language: DEFAULT_LANGUAGE }).catch(warn('the language'));
  };
  if (licenses) {
    return (
      <div className="st-licenses" data-dialog-fixed>
        <style>{SETTINGS_CSS}</style>
        <LicensesPage
          text={text}
          chosen={chosen}
          onChoose={setChosen}
          onBack={() => (chosen ? setChosen(undefined) : setLicenses(false))}
        />
      </div>
    );
  }
  return (
    <div className="st-settings" data-dialog-fixed>
      <style>{PREVIEW_CSS}</style>
      <style>{SETTINGS_CSS}</style>
      <style>{MATRIX_CSS}</style>
      <DialogHeader className="st-head" title={text.title} icon={SETTINGS} intro={text.intro} />
      <nav className="st-menu" data-settings-menu aria-label={text.title}>
        <Tabs tab={tab} tabs={tabs} names={text.tabs} label={text.title} onChoose={setTab} />
        {/* About ends the menu, so the settings end with it on every tab. */}
        <section className="st-about">
          <h2 data-label>{text.about}</h2>
          <p>
            <strong>{text.appName}</strong> · {text.version(appVersion)}
          </p>
          <p>{text.licensedUnder}</p>
          <a
            className={buttonClass('link')}
            href={SOURCE_CODE_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            {text.sourceCode}
          </a>
          <button type="button" className={buttonClass('link')} onClick={() => setLicenses(true)}>
            {text.licensesAndCredits}
          </button>
        </section>
      </nav>
      <div
        key={tab}
        role="tabpanel"
        id={`settings-panel-${tab}`}
        aria-labelledby={`settings-tab-${tab}`}
        className="st-panel"
      >
        {tab === 'general' ? (
          <>
            <section className="pv-section st-card" aria-labelledby="st-basics">
              <h2 id="st-basics">{text.basics}</h2>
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
              <SettingRow name={text.sounds}>
                <Toggle
                  label={text.sounds}
                  on={state.sounds}
                  onChange={(on) => change((s) => ({ ...s, sounds: on }))}
                >
                  {state.sounds ? text.on : text.off}
                </Toggle>
              </SettingRow>
              <div className="st-preview">
                <PreviewLabel />
                <span>{text.placeholder}</span>
              </div>
            </section>
            <section className="pv-section st-card" aria-labelledby="st-trainer">
              <h2 id="st-trainer">{text.trainer}</h2>
              <ShiftingChoice ctx={ctx} />
              <FreewheelChoice ctx={ctx} />
              <CompensationChoice ctx={ctx} />
              <CatchUpChoice ctx={ctx} />
            </section>
            <MediaPlaceSection ctx={ctx} />
            <StreamCacheSection ctx={ctx} />
            <section className="pv-section st-card" aria-labelledby="st-advanced">
              <div className="pv-row">
                <button
                  type="button"
                  id="st-advanced"
                  className="pv-button st-advanced"
                  aria-expanded={advanced}
                  onClick={() => setAdvanced((open) => !open)}
                >
                  {text.advanced}
                </button>
                <button type="button" className={buttonClass('link')} onClick={reset}>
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
                  <SettingRow name={text.frameRate}>
                    <Toggle
                      label={text.showFrameRate}
                      on={state.frameRate}
                      onChange={(on) => change((s) => ({ ...s, frameRate: on }))}
                    >
                      {state.frameRate ? text.shown : text.hidden}
                    </Toggle>
                  </SettingRow>
                </>
              ) : null}
            </section>
          </>
        ) : null}
        {tab === 'hud' ? <HudTab ctx={ctx} /> : null}
        {tab === 'connections' ? <DataMatrix ctx={ctx} /> : null}
        {tab === 'controller' ? <ControllerTab ctx={ctx} backRef={tabBack} /> : null}
        {tab === 'plugins' ? <PluginsTab ctx={ctx} /> : null}
      </div>
    </div>
  );
}

export const SettingsScreen = reactComponent((ctx) => <SettingsView ctx={ctx} />);
/** The settings opened on Data & connections, as other screens link there (ADR 0140). */
export const SettingsConnectionsScreen = reactComponent((ctx) => (
  <SettingsView ctx={ctx} initialTab="connections" />
));
function SettingsActionView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  return <ActionButton ctx={ctx} screen="settings" label={text.title} icon={SETTINGS} />;
}

export const SettingsAction = reactComponent((ctx) => <SettingsActionView ctx={ctx} />);
