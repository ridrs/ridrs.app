// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type AthleteProfile,
  athleteProfileState,
  athleteProfileUpdateService,
  DEFAULT_PROVIDER,
  type DataWriteResult,
  dataSourceState,
} from '@ridrs/contracts';
import {
  ActionButton,
  AreaPage,
  reactComponent,
  TodayCard,
  Toggle,
  useBack,
  userDocument,
} from '@ridrs/ui-preview';
import { localizeNumber, type UiContext } from '@ridrs/ui-sdk';
import { useLanguage, useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { defaultHeartRateZones, defaultPowerZones } from '@ridrs/workout';
import { messages } from './i18n/index.ts';
import { ZONES_CSS, ZonesEditor, zonesProblem } from './zones.tsx';

/** From Lucide (ISC, see the folder's LICENSE), painted as a mask in the text colour. */
const USER = new URL('./assets/icons/user.svg', import.meta.url).href;

const CSS = `${ZONES_CSS}
.me-stepper { display: grid; grid-template-columns: 1fr auto auto auto; align-items: center; gap: 10px;
  max-width: 420px; }
.me-stepper output { min-width: 80px; font-size: 20px; font-weight: 500; text-align: center; }
`;

// The tile is drawn without the area's style sheet, so its bar carries its own style.
const BAR = {
  height: 10,
  overflow: 'hidden',
  borderRadius: 'var(--ridrs-radius-pill)',
  background: 'var(--ridrs-surface-raised)',
} as const;
const FILL = { display: 'block', height: '100%', background: 'var(--ridrs-accent)' } as const;

/** Hours ridden this week: a placeholder until rides are summed up. */
const RIDDEN_HOURS = 2.5;

/**
 * What the rider changed in this area, kept at once (ADR 0059). Not strict: documents kept before
 * the athlete profile (ADR 0075) still hold the FTP and weight, which the host side hands to the
 * profile on this device.
 */
const useMe = userDocument(
  {
    name: 'preview',
    version: 1,
    schema: z.object({
      weeklyHours: z.number().min(0.5).max(30),
      showOnToday: z.boolean(),
    }),
  },
  { weeklyHours: 5, showOnToday: true },
);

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

/** Where the first step of an unset FTP, weight or maximum heart rate starts. */
const FIRST_FTP = 200;
const FIRST_WEIGHT = 75;
const FIRST_MAX_HEART_RATE = 185;

/**
 * The athlete profile of the chosen data source (ADR 0075): its FTP, weight and maximum heart rate, whether it can be
 * changed, and a call that changes them through `athlete.profile.update`, which the host routes to
 * the provider. A step starts from the value last asked for while the source has not shown it yet
 * (two quick steps are two steps); a refused change says why and leaves the old value.
 */
function useAthleteProfile(ctx: UiContext) {
  const providers = useStateEntries(ctx, athleteProfileState);
  const chosen = useStateEntries(ctx, dataSourceState).get('athlete.profile')?.provider;
  const provider = chosen ?? DEFAULT_PROVIDER;
  const source = providers.get(provider);
  /**
   * A source behind an external API takes one explicit save (ADR 0078): the steppers change a
   * draft only. The values of the draft are the ones that differ from the source's.
   */
  const remote = source?.remote === true;
  const [draft, setDraft] = useState<Draft>({});
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState<DataWriteResult & { ok: false }>();
  const asked = useRef<Draft>({});
  // The source shows what was asked for: the value is its own again.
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
  /** Zones are always a draft, as the values of a source behind an API are (ADR 0078). */
  const dirty = Object.keys(changed).length > 0;
  const zonesProblems = ZONE_FIELDS.some((name) => draft[name] !== undefined && zonesProblem(draft[name]) !== undefined);
  return {
    source,
    update,
    refusal,
    remote,
    dirty,
    /** A draft of zones the contract refuses cannot be saved. */
    invalid: zonesProblems,
    /** Zones to show: the draft, else the source's. */
    zones: (name: ZoneField) => draft[name] ?? source?.data?.[name],
    setZones: (name: ZoneField, zones: Zones) => setDraft((open) => ({ ...open, [name]: zones })),
    saving,
    /** One call with every value of the draft; a refusal keeps the draft. */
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
    /** The value to show and to step from. */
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
  /** A value that cannot be changed here. */
  readonly disabled?: boolean;
  readonly onStep: (direction: 1 | -1) => void;
}) {
  const text = useMessages(ctx, messages);
  return (
    <div className="me-stepper">
      <span>{name}</span>
      <button
        type="button"
        className="pv-icon"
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
        className="pv-icon"
        aria-label={text.raise(name)}
        disabled={disabled}
        onClick={() => onStep(1)}
      >
        +
      </button>
    </div>
  );
}

/** What an unset FTP, weight or maximum heart rate shows. */
const NOT_SET = '–';

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Where services such as a training planner are connected and disconnected: other plugins contribute them. */
const CONNECTION_SLOT = 'me/connection';

function MeAreaView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const [state, change] = useMe(ctx);
  const connections = useRef<HTMLDivElement>(null);
  const save = useRef<HTMLButtonElement>(null);
  useEffect(() => (connections.current ? ctx.slot(CONNECTION_SLOT, connections.current) : undefined), [ctx]);
  const {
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
  // Only a source known to refuse a field holds its controls back: before it is known, they work.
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
  return (
    <AreaPage title={text.title} intro={text.intro}>
      <style>{CSS}</style>
      <section className="pv-section">
        <h2>{text.progress}</h2>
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
          value={weight === undefined ? NOT_SET : `${localizeNumber(weight.toFixed(1), language)} kg`}
          disabled={!canWrite('weight')}
          onStep={(d) => update({ weight: clamp((current('weight') ?? FIRST_WEIGHT) + 0.5 * d, 30, 200) })}
        />
        <Stepper
          ctx={ctx}
          name={text.maxHeartRate}
          testId="max-heart-rate"
          value={maxHeartRate === undefined ? NOT_SET : `${maxHeartRate} bpm`}
          disabled={!canWrite('maxHeartRate')}
          onStep={(d) =>
            update({ maxHeartRate: clamp((current('maxHeartRate') ?? FIRST_MAX_HEART_RATE) + d, 100, 230) })
          }
        />
        <Stepper
          ctx={ctx}
          name={text.weeklyGoal}
          testId="weekly-goal"
          value={`${localizeNumber(String(state.weeklyHours), language)} h`}
          onStep={(d) => change((s) => ({ ...s, weeklyHours: clamp(s.weeklyHours + 0.5 * d, 0.5, 30) }))}
        />
        {(remote && source?.writable) || dirty ? (
          <div className="pv-row" data-testid="profile-draft">
            <button ref={save} type="button" className="pv-button" disabled={!dirty || saving || invalid} onClick={saveDraft}>
              {text.save}
            </button>
            <button type="button" className="pv-button" disabled={!dirty || saving} onClick={discard}>
              {text.discard}
            </button>
            {dirty ? <span className="pv-muted">{text.unsaved}</span> : null}
          </div>
        ) : null}
        {source ? (
          <p className="pv-muted">
            {wattsPerKg ? `${text.wattsPerKg(wattsPerKg)} ` : ''}
            {text.fromSource(sourceName ?? '')}
            {!source.writable
              ? ` ${text.readOnly(sourceName ?? '')}`
              : weightOnly
                ? ` ${text.weightOnlyWritable(sourceName ?? '')}`
                : ''}
          </p>
        ) : null}
        {refusal ? (
          <p className="pv-muted" role="status">
            {text.refused(sourceName ?? '', refusal.reason)}
          </p>
        ) : null}
        <p className="pv-muted">{text.rideUses}</p>
      </section>
      <section className="pv-section">
        <h2>{text.zones}</h2>
        {zones('powerZones') ? (
          <>
            <h3>{text.powerZones}</h3>
            <ZonesEditor
              ctx={ctx}
              kind="power"
              zones={zones('powerZones') as Zones}
              ftp={ftp}
              readOnly={!canWrite('powerZones')}
              defaults={defaultPowerZones()}
              onChange={(next) => setZones('powerZones', next)}
            />
            {ftp === undefined ? (
              <p className="pv-muted" data-testid="zones-need-ftp">
                {text.zonesNeedFtp}
              </p>
            ) : null}
          </>
        ) : null}
        {zones('heartRateZones') ? (
          <>
            <h3>{text.heartRateZones}</h3>
            <ZonesEditor
              ctx={ctx}
              kind="heartRate"
              zones={zones('heartRateZones') as Zones}
              readOnly={!canWrite('heartRateZones')}
              defaults={source?.data?.lthr ? defaultHeartRateZones(source.data.lthr) : undefined}
              onChange={(next) => setZones('heartRateZones', next)}
            />
          </>
        ) : (
          <p className="pv-muted" data-testid="zones-need-lthr">
            {text.zonesNeedLthr}
          </p>
        )}
      </section>
      <section className="pv-section">
        <h2>{text.activities}</h2>
        <div className="pv-card">
          <span className="pv-muted">{text.activitiesSoon}</span>
        </div>
      </section>
      <section className="pv-section">
        <h2>{text.achievements}</h2>
        <div className="pv-cards">
          <article className="pv-card">
            <h3>{text.first100}</h3>
            <span className="pv-muted">{text.first100About}</span>
          </article>
          <article className="pv-card">
            <h3>{text.climber}</h3>
            <span className="pv-muted">{text.climberAbout}</span>
          </article>
        </div>
      </section>
      <section className="pv-section">
        <h2>{text.account}</h2>
        <div className="pv-card">
          <span className="pv-muted">{text.accountSoon}</span>
        </div>
      </section>
      <section className="pv-section">
        <h2>{text.connected}</h2>
        <div ref={connections} data-testid="slot-me-connection" />
      </section>
      <section className="pv-section">
        <h2>{text.onToday}</h2>
        <div className="pv-row">
          <Toggle
            label={text.showOnToday}
            on={state.showOnToday}
            onChange={(on) => change((s) => ({ ...s, showOnToday: on }))}
          />
        </div>
      </section>
    </AreaPage>
  );
}

/** The card on Today: this week's hours against the goal. */
function WeeklyGoalView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const [state, change] = useMe(ctx);
  if (!state.showOnToday) return null;
  const share = Math.min(1, RIDDEN_HOURS / state.weeklyHours);
  return (
    <TodayCard
      classifier={text.weeklyGoal}
      icon={USER}
      title={text.hoursOf(
        localizeNumber(String(RIDDEN_HOURS), language),
        localizeNumber(String(state.weeklyHours), language),
      )}
      details={[text.shareOfGoal(Math.round(share * 100))]}
      onHide={() => change((s) => ({ ...s, showOnToday: false }))}
    >
      <div role="progressbar" aria-label={text.weeklyGoal} aria-valuenow={Math.round(share * 100)} style={BAR}>
        <i style={{ ...FILL, width: `${share * 100}%` }} />
      </div>
      <div className="pv-row">
        <button type="button" className="pv-button" onClick={() => ctx.navigate('me')}>
          {text.changeGoal}
        </button>
      </div>
    </TodayCard>
  );
}

export const MeArea = reactComponent((ctx) => <MeAreaView ctx={ctx} />);
export const WeeklyGoalTile = reactComponent((ctx) => <WeeklyGoalView ctx={ctx} />);
function ProfileActionView({ ctx }: { readonly ctx: UiContext }) {
  return <ActionButton ctx={ctx} screen="me" label={useMessages(ctx, messages).profile} icon={USER} />;
}

export const ProfileAction = reactComponent((ctx) => <ProfileActionView ctx={ctx} />);
