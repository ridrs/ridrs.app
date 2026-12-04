// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  type AthleteProfile,
  type DataSource,
  type DataSourceStatus,
  DEFAULT_PROVIDER,
  type TrainingAccount,
  trainingAccountState,
} from '@ridrs/contracts';
import { ActionButton, PreviewLabel, reactComponent, useBack } from '@ridrs/ui-preview';
import { localizeNumber, type UiContext } from '@ridrs/ui-sdk';
import { useLanguage, useMessages, useStateEntries } from '@ridrs/ui-sdk/react';
import { type CSSProperties, useId, useRef } from 'react';
import { messages } from './i18n/index.ts';
import { MeIcon } from './icons.tsx';
import { MePage, NOT_SET, Section } from './parts.tsx';
import { PerformanceEditor } from './performance.tsx';
import { type AthleteProfileAccess, useAthleteProfile } from './profile.ts';
import { ZonesEditorPage, ZonesOverview } from './zones.tsx';

/** From Lucide (ISC, see the folder's LICENSE), painted as a mask in the text colour. */
const USER = new URL('./assets/icons/user.svg', import.meta.url).href;

/** The power meter behind the overview's title and performance values (see the folder's README). */
const PERFORMANCE_PICTURE = new URL('./assets/pictures/performance.webp', import.meta.url).href;

/** Other plugins' screens, there or not: Data & connections in the settings, else the settings (ADR 0140). */
const CONNECTIONS_SCREENS = ['settings-connections', 'settings'] as const;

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
 * The one data source of the athlete profile, in the header (ADR 0140): its name and its state with
 * one dot. Where Data & connections is there, the whole oval is the button to it, the cog at its
 * end only a sign. It never shows when it last synced.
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
  const describedBy = useId();
  const content = (
    <span className="me-source-text" id={describedBy}>
      <span className="me-source-provider" data-testid="me-source-provider">
        {name}
      </span>
      <span className="me-source-state" data-tone={tone} data-testid="me-source-state">
        <span className="me-source-dot" aria-hidden="true" />
        {state}
      </span>
    </span>
  );
  if (!target) {
    return (
      <div className="me-source" role="group" aria-label={text.dataSource} data-testid="me-source">
        {content}
      </div>
    );
  }
  return (
    <button
      type="button"
      className="me-source"
      aria-label={text.dataConnections}
      aria-describedby={describedBy}
      title={text.dataConnections}
      data-testid="me-source"
      onClick={() => ctx.navigate(target)}
    >
      {content}
      <span className="me-source-cog" aria-hidden="true">
        <MeIcon name="cog" />
      </span>
    </button>
  );
}

/**
 * Performance on the overview (ADR 0142), one translucent row: the FTP large, W/kg beside it in volt,
 * then weight, LTHR and maximum heart rate; read only, Edit performance at its end.
 */
function PerformanceOverview({
  ctx,
  profile,
  note,
  onEdit,
}: {
  readonly ctx: UiContext;
  readonly profile: AthleteProfile | undefined;
  readonly note: string | undefined;
  readonly onEdit: () => void;
}) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const { ftp, weight, lthr, maxHeartRate } = profile ?? {};
  const wattsPerKg = ftp !== undefined && weight !== undefined ? localizeNumber((ftp / weight).toFixed(2), language) : undefined;
  const item = (key: string, value: string | undefined, testId: string) => (
    <div className="me-perf-item">
      <span className="me-perf-key">{key}</span>
      <output className="me-perf-val" data-testid={testId} data-missing={value === undefined ? '' : undefined}>
        {value ?? NOT_SET}
      </output>
    </div>
  );
  return (
    <Section testId="performance-overview">
      <div className="me-perf">
        <div className="me-perf-ftp">
          <span className="me-perf-key">{text.ftp}</span>
          <output className="me-hero" data-testid="ftp">
            {ftp === undefined ? (
              NOT_SET
            ) : (
              <>
                <span>{ftp}</span>
                <span className="me-hero-unit"> W</span>
              </>
            )}
          </output>
        </div>
        <div className="me-perf-wkg">
          <span className="me-perf-key">{text.wkg}</span>
          <output className="me-wkg" data-missing={wattsPerKg ? undefined : ''} data-testid="watts-per-kg">
            {wattsPerKg ? (
              <>
                <span>{wattsPerKg}</span>
                <span className="me-wkg-unit"> W/kg</span>
              </>
            ) : (
              NOT_SET
            )}
          </output>
        </div>
        {item(text.weight, weight === undefined ? undefined : `${localizeNumber(weight.toFixed(1), language)} kg`, 'weight')}
        {item(text.lthr, lthr === undefined ? undefined : `${lthr} bpm`, 'lthr')}
        {item(text.maxHeartRate, maxHeartRate === undefined ? undefined : `${maxHeartRate} bpm`, 'max-heart-rate')}
        <div className="me-perf-edit">
          <button type="button" className="me-button me-small me-edit" onClick={onEdit}>
            <MeIcon name="pencil" />
            {text.editPerformance}
          </button>
        </div>
      </div>
      {note ? <p className="me-note">{note}</p> : null}
    </Section>
  );
}

/** Why a save was refused, and the way to Data & connections where the rider connects again. */
function RefusalNote({ ctx, access }: { readonly ctx: UiContext; readonly access: AthleteProfileAccess }) {
  const text = useMessages(ctx, messages);
  if (!access.refusal) return null;
  const name = access.provider === DEFAULT_PROVIDER ? text.thisDevice : (access.source?.label ?? '');
  const target = CONNECTIONS_SCREENS.find((screen) => ctx.hasScreen(screen));
  return (
    <>
      {text.refused(name, access.refusal.reason)}{' '}
      {target ? (
        <button type="button" className="me-button me-small" onClick={() => ctx.navigate(target)}>
          {text.dataConnections}
        </button>
      ) : null}
    </>
  );
}

function MeAreaView({ ctx }: { readonly ctx: UiContext }) {
  const text = useMessages(ctx, messages);
  const access = useAthleteProfile(ctx);
  const { provider, source, profile, editor, dirty } = access;
  const save = useRef<HTMLButtonElement>(null);

  // Back leaves an editor for the overview. A changed draft is never thrown away by Back and never
  // sent: Back goes to Save changes instead (ADR 0078); Cancel throws it away.
  useBack(ctx, () => {
    if (editor.view === 'overview') return false;
    if (dirty) save.current?.focus();
    else access.close();
    return true;
  });

  const sourceName = source?.provider === DEFAULT_PROVIDER ? text.thisDevice : source?.label;
  const refusal = <RefusalNote ctx={ctx} access={access} />;

  if (editor.view === 'performance') {
    return <PerformanceEditor ctx={ctx} access={access} saveRef={save} refusalNote={access.refusal ? refusal : undefined} />;
  }
  if (editor.view === 'power' || editor.view === 'heartRate') {
    return (
      <ZonesEditorPage
        // A new kind of zones is a new editor, with its own focus.
        key={editor.view}
        ctx={ctx}
        kind={editor.view}
        access={access}
        saveRef={save}
        onEnterReference={() => access.open('performance')}
      />
    );
  }

  const note =
    source && !source.writable
      ? text.readOnly(sourceName ?? '')
      : access.weightOnly
        ? text.weightOnlyWritable(sourceName ?? '')
        : undefined;

  return (
    <MePage>
      {/* The title and the performance values share one picture, which ends above the zones. */}
      <div className="me-top">
        {/* A background, not an <img>: decoration only, and no image load in a headless DOM. */}
        <div
          className="me-top-backdrop"
          aria-hidden="true"
          data-testid="me-top-picture"
          style={{ '--me-top-picture': `url("${PERFORMANCE_PICTURE}")` } as CSSProperties}
        />
        <header className="me-head me-head-overview" data-testid="me-header">
          <div className="me-head-text">
            <div className="me-head-top">
              <h1>{text.title}</h1>
              <PreviewLabel />
            </div>
          </div>
          <SourceIndicator ctx={ctx} provider={provider} source={source} />
        </header>
        <PerformanceOverview ctx={ctx} profile={profile} note={note} onEdit={() => access.open('performance')} />
      </div>
      <h2 className="me-visually-hidden">{text.zones}</h2>
      <ZonesOverview
        ctx={ctx}
        kind="power"
        profile={profile}
        onEdit={() => access.open('power')}
        onEnterReference={() => access.open('performance')}
      />
      <ZonesOverview
        ctx={ctx}
        kind="heartRate"
        profile={profile}
        onEdit={() => access.open('heartRate')}
        onEnterReference={() => access.open('performance')}
      />
    </MePage>
  );
}

export const MeArea = reactComponent((ctx) => <MeAreaView ctx={ctx} />);
function ProfileActionView({ ctx }: { readonly ctx: UiContext }) {
  return <ActionButton ctx={ctx} screen="me" label={useMessages(ctx, messages).profile} icon={USER} />;
}

export const ProfileAction = reactComponent((ctx) => <ProfileActionView ctx={ctx} />);
