// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type AthleteProfile,
  athleteProfileState,
  athleteProfileUpdateService,
  type DataSource,
  type DataSourceStatus,
  DEFAULT_PROVIDER,
  type DataWriteResult,
  dataSourceState,
  type TrainingAccount,
  trainingAccountState,
  trainingHistoryState,
} from '@ridrs/contracts';
import {
  ActionButton,
  PREVIEW_CSS,
  PreviewLabel,
  reactComponent,
  useBack,
} from '@ridrs/ui-preview';
import { localizeNumber, type UiContext } from '@ridrs/ui-sdk';
import { useLanguage, useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { defaultHeartRateZones, defaultPowerZones } from '@ridrs/workout';
import { useEffect, useRef, useState } from 'react';
import { messages } from './i18n/index.ts';
import { MeIcon, type MeIconName } from './icons.tsx';
import { summarizeRides } from './stats.ts';
import { ZONES_CSS, ZonesEditor, ZonesOverview, zonesProblem } from './zones.tsx';

/** From Lucide (ISC, see the folder's LICENSE), painted as a mask in the text colour. */
const USER = new URL('./assets/icons/user.svg', import.meta.url).href;

/** Other plugins' screens, there or not: Data & connections in the settings, else the settings (ADR 0140). */
const CONNECTIONS_SCREENS = ['settings-connections', 'settings'] as const;

const CSS = `${ZONES_CSS}
/* The Me performance profile (ADR 0132): Kinetic dark studio, angular navy panels, volt highlights.
   Class names avoid endings Kinetic restyles unintentionally (-title, -name, -label). */
.me-page { position: relative; isolation: isolate; container: me-page / inline-size; gap: 22px;
  min-height: 100%; padding: 30px 36px 34px 40px;
  background:
    linear-gradient(115deg, transparent 0 58%, rgb(150 185 235 / .038) 58% 64%, transparent 64% 69%,
      rgb(150 185 235 / .025) 69% 73%, transparent 73%),
    radial-gradient(65% 55% at 88% 8%, rgb(0 240 255 / .08), transparent 70%),
    linear-gradient(160deg, #0e1728 0%, #07090e 72%) #080c15; }
.me-page::before { content: ""; position: absolute; top: 28px; left: 0; width: 3px; height: 92px;
  border-radius: 0 2px 2px 0; background: var(--ridrs-accent); box-shadow: 0 0 14px rgb(204 255 0 / .5); }
[data-breakpoint="compact"] .me-page { padding: 18px 16px 24px 20px; gap: 18px; }

.me-svg-icon { flex: none; width: 18px; height: 18px; display: block; }

.me-head { position: relative; display: flex; align-items: center; justify-content: space-between;
  flex-wrap: wrap; gap: 10px 20px;
  padding: 0 52px 14px 0; border-bottom: 1px solid rgb(255 255 255 / .08); }
.me-head-text { display: flex; flex-direction: column; gap: 6px; flex: 1 1 260px; min-width: 0; }
.me-head::after { content: ""; position: absolute; left: 0; bottom: -1px; width: 48px; height: 2px;
  background: var(--ridrs-accent); }
.me-head-top { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.me-head h1 { margin: 0; font-size: 40px; line-height: 1; letter-spacing: .02em; }
.me-intro { margin: 0; color: var(--ridrs-text-muted); font-size: 15px; }
[data-breakpoint="compact"] .me-head h1 { font-size: 30px; }

/* The athlete data source, beside the title (ADR 0140): secondary to it, part of the header. */
.me-source { display: inline-flex; align-items: center; gap: 10px; flex: 0 1 auto; min-width: 0;
  margin-left: auto; color: var(--ridrs-text-muted); font: 500 13px/1.2 var(--ridrs-font-text); }
.me-source-mark { display: inline-grid; place-items: center; flex: none; width: 28px; height: 28px;
  border-radius: var(--ridrs-radius-sm); background: rgb(0 240 255 / .08);
  box-shadow: inset 0 0 0 1px rgb(0 240 255 / .18); color: var(--ridrs-info); }
.me-source-mark .me-svg-icon { width: 15px; height: 15px; }
.me-source-mark[data-provider="strava"] { background: rgb(252 76 2 / .12);
  box-shadow: inset 0 0 0 1px rgb(252 76 2 / .3); color: #fc4c02; }
.me-source-text { display: inline-flex; align-items: center; gap: 6px; min-width: 0; white-space: nowrap; }
.me-source-provider { overflow: hidden; text-overflow: ellipsis; color: var(--ridrs-text); font-weight: 600; }
.me-source-state { display: inline-flex; align-items: center; gap: 6px; flex: none; }
.me-source-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: rgb(176 189 209 / .45); }
.me-source-state[data-tone="ok"] .me-source-dot { background: var(--ridrs-ok); box-shadow: 0 0 8px rgb(61 220 132 / .6); }
.me-source-state[data-tone="local"] .me-source-dot { background: var(--ridrs-info); box-shadow: 0 0 8px rgb(0 240 255 / .45); }
.me-source-state[data-tone="warn"] { color: var(--ridrs-warn); }
.me-source-state[data-tone="warn"] .me-source-dot { background: var(--ridrs-warn); }
.me-source-divider { flex: none; width: 1px; height: 22px; background: rgb(255 255 255 / .12); }
.me-source-cog { display: inline-grid; place-items: center; flex: none; width: 32px; height: 32px; padding: 0;
  border: 0; border-radius: var(--ridrs-radius-sm); background: transparent; color: var(--ridrs-text-muted);
  cursor: pointer; transition: background var(--ridrs-ease), color var(--ridrs-ease); }
.me-source-cog:hover { background: rgb(0 240 255 / .1); color: var(--ridrs-info); }
.me-source-cog:focus-visible { outline: 2px solid var(--ridrs-focus, var(--ridrs-accent)); outline-offset: 2px; }
.me-source-cog .me-svg-icon { width: 17px; height: 17px; }

.me-top-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(340px, 1.12fr);
  gap: 18px; align-items: stretch; }
@container me-page (max-width: 820px) { .me-top-grid { grid-template-columns: minmax(0, 1fr); } }

.me-panel { position: relative; display: flex; flex-direction: column; gap: 14px; padding: 18px 20px;
  border-radius: var(--ridrs-radius); box-shadow: var(--ridrs-edge);
  background:
    radial-gradient(120% 90% at 92% 0%, rgb(42 74 120 / .28), transparent 58%),
    linear-gradient(160deg, #15233c, #0c1424) #0f192c; }
.me-ftp-card { background:
    radial-gradient(75% 85% at 10% 0%, rgb(204 255 0 / .09), transparent 62%),
    radial-gradient(110% 85% at 95% 0%, rgb(42 74 120 / .32), transparent 58%),
    linear-gradient(160deg, #172742, #0c1424) #101b30; }

.me-card-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.me-card-heading { display: inline-flex; align-items: center; gap: 10px; min-width: 0; }
.me-card-heading h2, .me-card-heading h3 { margin: 0; font-size: 17px; letter-spacing: .03em; }
.me-icon-badge { display: inline-grid; place-items: center; flex: none; width: 32px; height: 32px;
  border-radius: var(--ridrs-radius-sm); background: rgb(0 240 255 / .09);
  box-shadow: inset 0 0 0 1px rgb(0 240 255 / .2); color: var(--ridrs-info); }
.me-icon-badge[data-tone="accent"] { background: rgb(204 255 0 / .11);
  box-shadow: inset 0 0 0 1px rgb(204 255 0 / .26); color: var(--ridrs-accent); }

.me-edit-btn { display: inline-flex; align-items: center; gap: 7px; min-height: 36px; padding: 0 13px;
  border: 0; border-radius: var(--ridrs-radius-sm); box-shadow: var(--ridrs-edge);
  background: rgb(255 255 255 / .05); color: var(--ridrs-text);
  font: 500 13px var(--ridrs-font-text); cursor: pointer; white-space: nowrap;
  transition: background var(--ridrs-ease), color var(--ridrs-ease), box-shadow var(--ridrs-ease); }
.me-edit-btn .me-svg-icon { width: 14px; height: 14px; }
.me-edit-btn[aria-pressed="true"] { background: var(--ridrs-accent); color: var(--ridrs-accent-text);
  font-weight: 600; box-shadow: 0 0 14px rgb(204 255 0 / .3); }

/* Left top panel: 2 prominent ride statistics */
.me-stats-card { justify-content: space-between; }
.me-stats-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0;
  margin: auto 0; padding: 6px 0; }
.me-stat-cell { display: flex; flex-direction: column; align-items: flex-start; gap: 6px;
  padding: 4px 16px; border-left: 1px solid rgb(255 255 255 / .1); min-width: 0; }
.me-stat-cell:first-child { padding-left: 2px; border-left: 0; }
.me-stat-cell:last-child { padding-right: 2px; }
.me-stat-glyph { color: var(--ridrs-info); opacity: .9; }
.me-stat-glyph .me-svg-icon { width: 20px; height: 20px; }
.me-stat-num { font: 600 30px/1.05 var(--ridrs-font-display); font-style: italic;
  color: var(--ridrs-text); font-variant-numeric: tabular-nums; white-space: nowrap; }
.me-stat-caption { font: 500 11px/1.2 var(--ridrs-font-mono); color: var(--ridrs-text-muted);
  letter-spacing: .1em; text-transform: uppercase; }
@container me-page (max-width: 480px) {
  .me-stats-row { grid-template-columns: minmax(0, 1fr); gap: 12px; }
  .me-stat-cell { flex-direction: row; align-items: center; justify-content: space-between;
    padding: 8px 0 0; border-left: 0; border-top: 1px solid rgb(255 255 255 / .08); }
  .me-stat-cell:first-child { padding-top: 0; border-top: 0; }
  .me-stat-num { margin-left: auto; font-size: 24px; }
}

/* Right top panel: FTP performance overview & steppers */
.me-ftp-overview { display: flex; flex-direction: column; gap: 12px; }
.me-ftp-main { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.me-ftp-hero { display: inline-flex; align-items: baseline; gap: 6px;
  font: 600 44px/1 var(--ridrs-font-display); font-style: italic; color: var(--ridrs-text);
  font-variant-numeric: tabular-nums; letter-spacing: -.01em; }
.me-ftp-unit { font-size: 22px; color: var(--ridrs-accent); font-weight: 500; }

.me-perf-strip { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr));
  padding-top: 10px; border-top: 1px solid rgb(255 255 255 / .08); }
.me-perf-item { display: flex; flex-direction: column; gap: 3px; padding: 0 12px;
  border-left: 1px solid rgb(255 255 255 / .08); min-width: 0; }
.me-perf-item:first-child { padding-left: 0; border-left: 0; }
.me-perf-item:last-child { padding-right: 0; }
.me-perf-key { font: 500 11px/1.2 var(--ridrs-font-mono); color: var(--ridrs-text-muted);
  letter-spacing: .1em; text-transform: uppercase; }
.me-perf-val { font: 600 17px/1.25 var(--ridrs-font-text); color: var(--ridrs-text);
  font-variant-numeric: tabular-nums; white-space: nowrap; }
.me-perf-val[data-highlight-val] { color: var(--ridrs-accent); }

.me-steppers { display: flex; flex-direction: column; gap: 8px; }
.me-stepper { display: grid; grid-template-columns: minmax(0, 1fr) auto auto auto;
  align-items: center; gap: 10px; }
.me-stepper-key { font-size: 14px; color: var(--ridrs-text-muted); }
.me-step-btn { display: inline-grid; place-items: center; width: 38px; height: 38px; padding: 0;
  border: 0; border-radius: var(--ridrs-radius-sm); box-shadow: var(--ridrs-edge);
  background: linear-gradient(160deg, #1d2f4f, #101b2e) #15233b; color: var(--ridrs-text);
  font: 400 20px/1 var(--ridrs-font-text); cursor: pointer; }
.me-step-btn:disabled { opacity: .4; cursor: default; }
.me-stepper output { min-width: 94px; font: 600 18px var(--ridrs-font-text);
  text-align: center; font-variant-numeric: tabular-nums; }

.me-profile-foot { display: flex; flex-direction: column; gap: 8px; margin-top: auto; }
.me-meta-note { margin: 0; color: var(--ridrs-text-muted); font-size: 12.5px; line-height: 1.4; }
.me-warn-note { margin: 0; color: var(--ridrs-warn); font-size: 13px; }
.me-draft-bar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  padding-top: 8px; border-top: 1px solid rgb(255 255 255 / .08); }
.me-sub-btn { min-height: 36px; padding: 6px 13px; font-size: 13px; border-radius: var(--ridrs-radius-sm); }

/* Section: Training Zones */
.me-block { display: flex; flex-direction: column; gap: 12px; }
.me-sec-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.me-sec-heading { display: inline-flex; align-items: center; gap: 10px; }
.me-sec-heading h2 { margin: 0; font-size: 19px; letter-spacing: .03em; }
.me-sec-slash { font: 600 18px/1 var(--ridrs-font-display); color: var(--ridrs-accent); }

.me-zones-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px;
  align-items: start; }
@container me-page (max-width: 820px) { .me-zones-grid { grid-template-columns: minmax(0, 1fr); } }

`;

type Zones = NonNullable<AthleteProfile['powerZones']>;
type ZoneField = 'powerZones' | 'heartRateZones';
const ZONE_FIELDS: readonly ZoneField[] = ['powerZones', 'heartRateZones'];
/** The values of the profile changed in steps. */
const STEPPED = ['ftp', 'weight', 'maxHeartRate'] as const;
type Stepped = (typeof STEPPED)[number];
interface Draft {
  ftp?: number;
  weight?: number;
  maxHeartRate?: number;
  powerZones?: Zones;
  heartRateZones?: Zones;
}
const sameZones = (a: Zones | undefined, b: Zones | undefined) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Open drafts by provider, held while Me is closed (ADR 0140): the rider who goes to Settings to
 * connect again finds the draft on return. Keyed on the host's settings access, which is the same
 * object for all components of the plugin while the host runs, so a draft lives as long as the host.
 */
const heldDrafts = new WeakMap<object, Map<string, Draft>>();
function draftsOf(ctx: UiContext): Map<string, Draft> {
  let drafts = heldDrafts.get(ctx.settings);
  if (drafts === undefined) {
    drafts = new Map();
    heldDrafts.set(ctx.settings, drafts);
  }
  return drafts;
}

/** Where the first step of an unset FTP, weight or maximum heart rate starts. */
const FIRST_FTP = 200;
const FIRST_WEIGHT = 75;
const FIRST_MAX_HEART_RATE = 185;

/**
 * The athlete profile of the chosen data source (ADR 0075): its FTP, weight and maximum heart rate,
 * whether it can be changed, and a call that changes them through `athlete.profile.update`.
 */
function useAthleteProfile(ctx: UiContext) {
  const providers = useStateEntries(ctx, athleteProfileState);
  const chosen = useStateEntries(ctx, dataSourceState).get('athlete.profile')?.provider;
  const provider = chosen ?? DEFAULT_PROVIDER;
  const source = providers.get(provider);
  const remote = source?.remote === true;
  const held = draftsOf(ctx);
  const [draft, setOpenDraft] = useState<Draft>(() => held.get(provider) ?? {});
  const setDraft = (next: Draft | ((open: Draft) => Draft)) =>
    setOpenDraft((open) => {
      const value = typeof next === 'function' ? next(open) : next;
      if (Object.keys(value).length === 0) held.delete(provider);
      else held.set(provider, value);
      return value;
    });
  // The chosen provider may arrive after the first render: its held draft comes with it.
  useEffect(() => {
    setOpenDraft(held.get(provider) ?? {});
  }, [held, provider]);
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState<DataWriteResult & { ok: false }>();
  const asked = useRef<Draft>({});
  useEffect(() => {
    for (const name of STEPPED) {
      if (source?.data?.[name] === asked.current[name]) {
        delete asked.current[name];
      }
    }
  }, [source]);
  const send = (change: Draft): Promise<boolean> => {
    asked.current = { ...asked.current, ...change };
    return ctx.call(athleteProfileUpdateService, { key: provider, ...change }).then(
      (answer) => {
        setRefusal(answer.ok ? undefined : answer);
        if (!answer.ok) asked.current = {};
        return answer.ok;
      },
      (error: unknown) => {
        asked.current = {};
        ctx.logger.warn(`Could not change the athlete profile: ${String(error)}`);
        return false;
      },
    );
  };
  const update = (change: Partial<Record<Stepped, number>>) => {
    if (!remote) {
      void send(change);
      return;
    }
    setDraft((open) => {
      const next = { ...open, ...change };
      for (const name of STEPPED) {
        if (next[name] === source?.data?.[name]) delete next[name];
      }
      return next;
    });
  };
  const changed: Draft = {
    ...Object.fromEntries(
      STEPPED.filter((name) => draft[name] !== undefined && draft[name] !== source?.data?.[name]).map((name) => [
        name,
        draft[name],
      ]),
    ),
    ...Object.fromEntries(
      ZONE_FIELDS.filter((name) => draft[name] !== undefined && !sameZones(draft[name], source?.data?.[name])).map(
        (name) => [name, draft[name]],
      ),
    ),
  };
  const dirty = Object.keys(changed).length > 0;
  const zonesProblems = ZONE_FIELDS.some((name) => draft[name] !== undefined && zonesProblem(draft[name]) !== undefined);
  return {
    provider,
    source,
    update,
    refusal,
    remote,
    dirty,
    invalid: zonesProblems,
    zones: (name: ZoneField) => draft[name] ?? source?.data?.[name],
    setZones: (name: ZoneField, zones: Zones) => setDraft((open) => ({ ...open, [name]: zones })),
    saving,
    save: () => {
      if (!dirty || saving || zonesProblems) return;
      setSaving(true);
      void send(changed).then((ok) => {
        if (ok) setDraft({});
        setSaving(false);
      });
    },
    discard: () => {
      setDraft({});
      setRefusal(undefined);
    },
    current: (name: Stepped) => draft[name] ?? asked.current[name] ?? source?.data?.[name],
  };
}

/** A value changed in steps with two buttons: usable with arrows and Enter alone. */
function Stepper({
  ctx,
  name,
  value,
  testId,
  disabled = false,
  onStep,
}: {
  readonly ctx: UiContext;
  readonly name: string;
  readonly value: string;
  readonly testId: string;
  readonly disabled?: boolean;
  readonly onStep: (direction: 1 | -1) => void;
}) {
  const text = useMessages(ctx, messages);
  return (
    <div className="me-stepper">
      <span className="me-stepper-key">{name}</span>
      <button
        type="button"
        className="me-step-btn"
        aria-label={text.lower(name)}
        disabled={disabled}
        onClick={() => onStep(-1)}
      >
        −
      </button>
      <output data-testid={testId} aria-label={name}>
        {value}
      </output>
      <button
        type="button"
        className="me-step-btn"
        aria-label={text.raise(name)}
        disabled={disabled}
        onClick={() => onStep(1)}
      >
        +
      </button>
    </div>
  );
}

function StatCell({
  icon,
  value,
  caption,
  testId,
}: {
  readonly icon: MeIconName;
  readonly value: string;
  readonly caption: string;
  readonly testId: string;
}) {
  return (
    <div className="me-stat-cell">
      <span className="me-stat-glyph">
        <MeIcon name={icon} />
      </span>
      <output className="me-stat-num" data-testid={testId} aria-label={caption}>
        {value}
      </output>
      <span className="me-stat-caption">{caption}</span>
    </div>
  );
}

function EditToggle({
  label,
  text,
  pressed,
  onToggle,
}: {
  readonly label: string;
  readonly text: string;
  readonly pressed: boolean;
  readonly onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="me-edit-btn"
      aria-label={label}
      aria-pressed={pressed}
      onClick={onToggle}
    >
      <MeIcon name="pencil" />
      {text}
    </button>
  );
}

/** What an unset FTP, weight or maximum heart rate shows. */
const NOT_SET = '–';

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The mark of a provider: neutral marks, not the services' logos (ADR 0132). */
const PROVIDER_MARKS: Record<string, MeIconName> = {
  [DEFAULT_PROVIDER]: 'device',
  strava: 'pulse',
  'intervals.icu': 'bars',
};

type SourceTone = 'ok' | 'local' | 'warn' | 'off';
type SourceState = DataSourceStatus | 'local';

/**
 * The state the header shows: the account of the service where it has one (`training.account`),
 * as a cache stands in for a rejected token too; else what the provider says of its data.
 */
function sourceState(
  local: boolean,
  status: DataSourceStatus,
  account: TrainingAccount | undefined,
): { readonly state: SourceState; readonly tone: SourceTone } {
  if (local) return { state: 'local', tone: 'local' };
  if (account) {
    if (account.state === 'connected') {
      return status === 'offline' ? { state: 'offline', tone: 'warn' } : { state: 'ready', tone: 'ok' };
    }
    if (account.state === 'connecting') return { state: 'loading', tone: 'off' };
    return { state: 'unavailable', tone: account.state === 'failed' ? 'warn' : 'off' };
  }
  const tone: SourceTone = status === 'ready' ? 'ok' : status === 'offline' ? 'warn' : 'off';
  return { state: status, tone };
}

/**
 * The one data source of the athlete profile, in the header (ADR 0140): its mark, its name, its
 * state, and a cog to Data & connections in the settings. It never shows when it last synced.
 */
function SourceIndicator({
  ctx,
  provider,
  source,
}: {
  readonly ctx: UiContext;
  readonly provider: string;
  readonly source: DataSource<AthleteProfile> | undefined;
}) {
  const text = useMessages(ctx, messages);
  const account = useStateEntries(ctx, trainingAccountState).get(provider);
  const local = provider === DEFAULT_PROVIDER;
  const name = local ? text.thisDevice : (source?.label ?? provider);
  const { state: shown, tone } = sourceState(local, source?.status ?? 'loading', account);
  const state = shown === 'local' ? text.sourceLocal : text.sourceStatus[shown];
  const target = CONNECTIONS_SCREENS.find((screen) => ctx.hasScreen(screen));
  return (
    <div className="me-source" role="group" aria-label={text.dataSource} data-testid="me-source">
      <span className="me-source-mark" data-provider={provider} aria-hidden="true">
        <MeIcon name={PROVIDER_MARKS[provider] ?? 'link'} />
      </span>
      <span className="me-source-text">
        <span className="me-source-provider" data-testid="me-source-provider">
          {name}
        </span>
        <span aria-hidden="true">·</span>
        <span className="me-source-state" data-tone={tone} data-testid="me-source-state">
          <span className="me-source-dot" aria-hidden="true" />
          {state}
        </span>
      </span>
      {target ? (
        <>
          <span className="me-source-divider" aria-hidden="true" />
          <button
            type="button"
            className="me-source-cog"
            aria-label={text.dataConnections}
            title={text.dataConnections}
            onClick={() => ctx.navigate(target)}
          >
            <MeIcon name="cog" />
          </button>
        </>
      ) : null}
    </div>
  );
}

function MeAreaView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const histories = useStateEntries(ctx, trainingHistoryState);
  const save = useRef<HTMLButtonElement>(null);
  const [editingProfile, setEditingProfile] = useState(false);
  const [editingPowerZones, setEditingPowerZones] = useState(false);
  const [editingHeartRateZones, setEditingHeartRateZones] = useState(false);

  const {
    provider,
    source,
    update,
    refusal,
    remote,
    dirty,
    invalid,
    saving,
    save: saveDraft,
    discard,
    current,
    zones,
    setZones,
  } = useAthleteProfile(ctx);

  // Back never throws an open draft away, and never sends it: it offers Save (ADR 0078).
  useBack(ctx, () => {
    if (!dirty) return false;
    save.current?.focus();
    return true;
  });

  const ftp = current('ftp');
  const weight = current('weight');
  const maxHeartRate = current('maxHeartRate');
  const powerZones = zones('powerZones');
  const heartRateZones = zones('heartRateZones');
  const stats = summarizeRides(histories, language);

  const canWrite = (field: Stepped | ZoneField): boolean =>
    source === undefined ||
    (source.writable && (source.writableFields === undefined || source.writableFields.includes(field)));
  const weightOnly =
    source !== undefined &&
    source.writable &&
    source.writableFields?.length === 1 &&
    source.writableFields[0] === 'weight';
  const sourceName = source?.provider === DEFAULT_PROVIDER ? text.thisDevice : source?.label;
  const wattsPerKg =
    ftp !== undefined && weight !== undefined
      ? localizeNumber((ftp / weight).toFixed(2), language)
      : undefined;

  const weightDisplay = weight === undefined ? NOT_SET : `${localizeNumber(weight.toFixed(1), language)} kg`;
  const maxHrDisplay = maxHeartRate === undefined ? NOT_SET : `${maxHeartRate} bpm`;
  const wkgDisplay = wattsPerKg ? `${wattsPerKg} W/kg` : NOT_SET;
  const showDraftBar = (remote && source?.writable) || dirty;

  return (
    <div className="pv-page me-page" data-dialog-wide>
      <style>{PREVIEW_CSS}</style>
      <style>{CSS}</style>

      <header className="me-head" data-testid="me-header">
        <div className="me-head-text">
          <div className="me-head-top">
            <h1>{text.title}</h1>
            <PreviewLabel />
          </div>
          <p className="me-intro">{text.intro}</p>
        </div>
        <SourceIndicator ctx={ctx} provider={provider} source={source} />
      </header>

      <div className="me-top-grid">
        <section className="me-panel me-stats-card" aria-label={text.rideStats}>
          <span data-label>{text.rideStats}</span>
          <div className="me-stats-row">
            <StatCell icon="bike" value={stats.rides} caption={text.totalRides} testId="stat-rides" />
            <StatCell icon="clock" value={stats.ridingTime} caption={text.totalRidingTime} testId="stat-time" />
          </div>
        </section>

        <section className="me-panel me-ftp-card">
          <div className="me-card-bar">
            <div className="me-card-heading">
              <span className="me-icon-badge" data-tone="accent">
                <MeIcon name="zap" />
              </span>
              <h2>{text.progress}</h2>
            </div>
            <EditToggle
              label={text.editProfile}
              text={text.edit}
              pressed={editingProfile}
              onToggle={() => setEditingProfile((open) => !open)}
            />
          </div>

          {editingProfile ? (
            <div className="me-steppers">
              <Stepper
                ctx={ctx}
                name={text.ftp}
                testId="ftp"
                value={ftp === undefined ? NOT_SET : `${ftp} W`}
                disabled={!canWrite('ftp')}
                onStep={(d) => update({ ftp: clamp((current('ftp') ?? FIRST_FTP) + 5 * d, 50, 600) })}
              />
              <Stepper
                ctx={ctx}
                name={text.weight}
                testId="weight"
                value={weightDisplay}
                disabled={!canWrite('weight')}
                onStep={(d) => update({ weight: clamp((current('weight') ?? FIRST_WEIGHT) + 0.5 * d, 30, 200) })}
              />
              <Stepper
                ctx={ctx}
                name={text.maxHeartRate}
                testId="max-heart-rate"
                value={maxHrDisplay}
                disabled={!canWrite('maxHeartRate')}
                onStep={(d) =>
                  update({ maxHeartRate: clamp((current('maxHeartRate') ?? FIRST_MAX_HEART_RATE) + d, 100, 230) })
                }
              />
              <div className="me-perf-strip">
                <div className="me-perf-item">
                  <span className="me-perf-key">{text.wkg}</span>
                  <output
                    className="me-perf-val"
                    data-testid="watts-per-kg"
                    data-highlight-val={wattsPerKg ? '' : undefined}
                  >
                    {wkgDisplay}
                  </output>
                </div>
              </div>
            </div>
          ) : (
            <div className="me-ftp-overview">
              <div className="me-ftp-main">
                <output className="me-ftp-hero" data-testid="ftp" aria-label={text.ftp}>
                  {ftp === undefined ? (
                    NOT_SET
                  ) : (
                    <>
                      <span>{ftp}</span>
                      <span className="me-ftp-unit"> W</span>
                    </>
                  )}
                </output>
              </div>
              <div className="me-perf-strip">
                <div className="me-perf-item">
                  <span className="me-perf-key">{text.weight}</span>
                  <output className="me-perf-val" data-testid="weight" aria-label={text.weight}>
                    {weightDisplay}
                  </output>
                </div>
                <div className="me-perf-item">
                  <span className="me-perf-key">{text.maxHeartRate}</span>
                  <output className="me-perf-val" data-testid="max-heart-rate" aria-label={text.maxHeartRate}>
                    {maxHrDisplay}
                  </output>
                </div>
                <div className="me-perf-item">
                  <span className="me-perf-key">{text.wkg}</span>
                  <output
                    className="me-perf-val"
                    data-testid="watts-per-kg"
                    data-highlight-val={wattsPerKg ? '' : undefined}
                  >
                    {wkgDisplay}
                  </output>
                </div>
              </div>
            </div>
          )}

          <div className="me-profile-foot">
            {source && (!source.writable || weightOnly) ? (
              <p className="me-meta-note">
                {!source.writable ? text.readOnly(sourceName ?? '') : text.weightOnlyWritable(sourceName ?? '')}
              </p>
            ) : null}
            {refusal ? (
              <p className="me-warn-note" role="status">
                {text.refused(sourceName ?? '', refusal.reason)}
              </p>
            ) : null}
            {showDraftBar ? (
              <div className="me-draft-bar" data-testid="profile-draft">
                <button
                  ref={save}
                  type="button"
                  className={`pv-button me-sub-btn${dirty && !invalid ? ' pv-primary' : ''}`}
                  disabled={!dirty || saving || invalid}
                  onClick={saveDraft}
                >
                  {text.save}
                </button>
                <button
                  type="button"
                  className="pv-button me-sub-btn"
                  disabled={!dirty || saving}
                  onClick={discard}
                >
                  {text.discard}
                </button>
                {dirty ? <span className="me-meta-note">{text.unsaved}</span> : null}
              </div>
            ) : null}
          </div>
        </section>
      </div>

      <section className="me-block">
        <div className="me-sec-bar">
          <div className="me-sec-heading">
            <span className="me-sec-slash" aria-hidden="true">
              /
            </span>
            <h2>{text.zones}</h2>
          </div>
        </div>

        <div className="me-zones-grid">
          <div className="me-panel me-zone-card">
            <div className="me-card-bar">
              <div className="me-card-heading">
                <span className="me-icon-badge">
                  <MeIcon name="bars" />
                </span>
                <h3>{text.powerZones}</h3>
              </div>
              {powerZones ? (
                <EditToggle
                  label={text.editPowerZones}
                  text={text.editZones}
                  pressed={editingPowerZones}
                  onToggle={() => setEditingPowerZones((open) => !open)}
                />
              ) : null}
            </div>
            {powerZones ? (
              <>
                {editingPowerZones ? (
                  <ZonesEditor
                    ctx={ctx}
                    kind="power"
                    zones={powerZones}
                    ftp={ftp}
                    readOnly={!canWrite('powerZones')}
                    defaults={defaultPowerZones()}
                    onChange={(next) => setZones('powerZones', next)}
                  />
                ) : (
                  <ZonesOverview ctx={ctx} kind="power" zones={powerZones} ftp={ftp} />
                )}
                {ftp === undefined ? (
                  <p className="me-meta-note" data-testid="zones-need-ftp">
                    {text.zonesNeedFtp}
                  </p>
                ) : null}
              </>
            ) : (
              <p className="me-meta-note">{text.noZones}</p>
            )}
          </div>

          <div className="me-panel me-zone-card">
            <div className="me-card-bar">
              <div className="me-card-heading">
                <span className="me-icon-badge">
                  <MeIcon name="heart" />
                </span>
                <h3>{text.heartRateZones}</h3>
              </div>
              {heartRateZones ? (
                <EditToggle
                  label={text.editHeartRateZones}
                  text={text.editZones}
                  pressed={editingHeartRateZones}
                  onToggle={() => setEditingHeartRateZones((open) => !open)}
                />
              ) : null}
            </div>
            {heartRateZones ? (
              editingHeartRateZones ? (
                <ZonesEditor
                  ctx={ctx}
                  kind="heartRate"
                  zones={heartRateZones}
                  readOnly={!canWrite('heartRateZones')}
                  defaults={source?.data?.lthr ? defaultHeartRateZones(source.data.lthr) : undefined}
                  onChange={(next) => setZones('heartRateZones', next)}
                />
              ) : (
                <ZonesOverview ctx={ctx} kind="heartRate" zones={heartRateZones} />
              )
            ) : (
              <p className="me-meta-note" data-testid="zones-need-lthr">
                {text.zonesNeedLthr}
              </p>
            )}
          </div>
        </div>
      </section>

    </div>
  );
}

export const MeArea = reactComponent((ctx) => <MeAreaView ctx={ctx} />);
function ProfileActionView({ ctx }: { readonly ctx: UiContext }) {
  return <ActionButton ctx={ctx} screen="me" label={useMessages(ctx, messages).profile} icon={USER} />;
}

export const ProfileAction = reactComponent((ctx) => <ProfileActionView ctx={ctx} />);
