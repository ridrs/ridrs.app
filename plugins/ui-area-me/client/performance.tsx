// SPDX-License-Identifier: AGPL-3.0-or-later

import { DEFAULT_PROVIDER } from '@ridrs/contracts';
import { localizeNumber, type UiContext } from '@ridrs/ui-sdk';
import { useLanguage, useMessages } from '@ridrs/ui-sdk/react';
import { heartRateZonesForLthr, recognizeZones } from '@ridrs/workout';
import type { ReactNode, RefObject } from 'react';
import { messages } from './i18n/index.ts';
import { MeIcon } from './icons.tsx';
import { clamp, EditorFrame, NOT_SET, Panel, Stepper } from './parts.tsx';
import type { AthleteProfileAccess, ProfileChange } from './profile.ts';

/** Where the first step of an unset value starts: a place on the stepper, never an estimate. */
const FIRST = { ftp: 200, weight: 75, lthr: 160, maxHeartRate: 185 } as const;

type Value = keyof typeof FIRST;

/** One row of the editor: the value's name and meaning, and its stepper. */
function FieldRow({ title, about, children }: { readonly title: string; readonly about: string; readonly children: ReactNode }) {
  return (
    <div className="me-field-row">
      <div className="me-field-text">
        <strong>{title}</strong>
        <span>{about}</span>
      </div>
      {children}
    </div>
  );
}

/**
 * The performance editor (ADR 0142): FTP, weight, LTHR and maximum heart rate, each on its own,
 * W/kg calculated from FTP and weight, and what saving changes beside them: power zones keep their
 * % FTP, heart rate zones follow a new LTHR (a model's zones as published are calculated again,
 * others keep their shares), the maximum heart rate changes no zones.
 */
export function PerformanceEditor({
  ctx,
  access,
  saveRef,
  refusalNote,
}: {
  readonly ctx: UiContext;
  readonly access: AthleteProfileAccess;
  readonly saveRef: RefObject<HTMLButtonElement | null>;
  readonly refusalNote: ReactNode;
}) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const { profile, editor, canWrite, change, reset, close, save, dirty, saving, source } = access;
  const value = (name: Value): number | undefined => (editor.draft[name] as number | undefined) ?? profile?.[name];
  const changed = (name: Value) => value(name) !== profile?.[name];
  const step = (name: Value, by: number, min: number, max: number) =>
    change((draft) => {
      const current = (draft[name] as number | undefined) ?? profile?.[name] ?? FIRST[name];
      return { [name]: clamp(Math.round((current + by) * 10) / 10, min, max) };
    });

  const ftp = value('ftp');
  const weight = value('weight');
  const lthr = value('lthr');
  const maxHeartRate = value('maxHeartRate');
  const wattsPerKg =
    ftp !== undefined && weight !== undefined ? localizeNumber((ftp / weight).toFixed(2), language) : undefined;

  // Heart rate zones move with a new LTHR, sent in the same save, where the source lets them change.
  const heartRateZones = profile?.heartRateZones;
  const oldLthr = profile?.lthr;
  const movesZones =
    changed('lthr') && lthr !== undefined && oldLthr !== undefined && heartRateZones !== undefined;
  const along: ProfileChange =
    movesZones && canWrite('heartRateZones')
      ? { heartRateZones: heartRateZonesForLthr(heartRateZones, oldLthr, lthr) }
      : {};

  const powerModel = profile?.powerZones ? recognizeZones('power', profile.powerZones).model : undefined;
  const heartRate = heartRateZones ? recognizeZones('heartRate', heartRateZones, oldLthr) : undefined;
  const heartRateTitle = heartRate?.model?.title ?? text.customModel;
  const impacts: { key: string; line: string }[] = [
    ...(changed('ftp') && profile?.powerZones
      ? [{ key: 'ftp', line: text.impactFtp(powerModel?.title ?? text.customModel) }]
      : []),
    ...(movesZones
      ? [
          {
            key: 'lthr',
            line: !canWrite('heartRateZones')
              ? text.impactLthrKeptBy(source?.label ?? '')
              : heartRate?.status === 'original'
                ? text.impactLthrOriginal(`${heartRateTitle} · ${text.modelStatus.original}`)
                : text.impactLthrKept(heartRateTitle),
          },
        ]
      : []),
    // The profile on this device derives the default zones from a first LTHR (ADR 0082).
    ...(changed('lthr') && heartRateZones === undefined && access.provider === DEFAULT_PROVIDER
      ? [{ key: 'lthr', line: text.impactLthrDerived }]
      : []),
    ...(changed('weight') || changed('ftp') ? [{ key: 'weight', line: text.impactWeight }] : []),
    ...(changed('maxHeartRate') ? [{ key: 'max', line: text.impactMaxHeartRate }] : []),
  ];

  const readOnly =
    source && !source.writable
      ? text.readOnly(source.label)
      : access.weightOnly
        ? text.weightOnlyWritable(source?.label ?? '')
        : undefined;

  return (
    <EditorFrame
      ctx={ctx}
      eyebrow={`${text.title} / ${text.performance}`}
      heading={text.performance}
      intro={text.performanceIntro}
      dirty={dirty}
      saving={saving}
      readOnlyNote={readOnly}
      refusalNote={refusalNote}
      resetLabel={text.resetToSaved}
      resetDisabled={!dirty}
      saveRef={saveRef}
      onReset={() => reset()}
      onCancel={close}
      onSave={() => save(along)}
      testId="performance-editor"
    >
      <div className="me-perf-grid">
        <Panel
          heading={text.ftp}
          className="me-ftp-card"
          icon={
            <span className="me-icon-badge" data-tone="accent">
              <MeIcon name="zap" />
            </span>
          }
        >
          <p className="me-note">{text.ftpAbout}</p>
          <Stepper
            ctx={ctx}
            name={text.ftp}
            testId="ftp"
            size="hero"
            className="me-hero"
            value={
              ftp === undefined ? (
                NOT_SET
              ) : (
                <>
                  <span>{ftp}</span>
                  <span className="me-hero-unit"> W</span>
                </>
              )
            }
            disabled={!canWrite('ftp')}
            onStep={(d) => step('ftp', 5 * d, 50, 600)}
          />
          <div className="me-wkg-live">
            <span className="me-perf-key">{text.wkg}</span>
            <output data-testid="watts-per-kg">{wattsPerKg ? `${wattsPerKg} W/kg` : NOT_SET}</output>
          </div>
        </Panel>

        <Panel
          heading={text.whenSaved}
          icon={
            <span className="me-icon-badge">
              <MeIcon name="link" />
            </span>
          }
          testId="save-impact"
        >
          <ul className="me-impact">
            {impacts.map((impact) => (
              <li key={impact.key}>{impact.line}</li>
            ))}
            {impacts.length === 0 && !dirty ? <li data-none="">{text.impactNone}</li> : null}
          </ul>
        </Panel>
      </div>

      <Panel
        heading={text.weightAndHeartRate}
        icon={
          <span className="me-icon-badge">
            <MeIcon name="heart" />
          </span>
        }
      >
        <div className="me-fields">
          <FieldRow title={text.weight} about={text.weightAbout}>
            <Stepper
              ctx={ctx}
              name={text.weight}
              testId="weight"
              value={weight === undefined ? NOT_SET : `${localizeNumber(weight.toFixed(1), language)} kg`}
              disabled={!canWrite('weight')}
              onStep={(d) => step('weight', 0.5 * d, 30, 200)}
            />
          </FieldRow>
          <FieldRow title={`${text.lthr} – ${text.lthrLong}`} about={text.lthrAbout}>
            <Stepper
              ctx={ctx}
              name={text.lthr}
              testId="lthr"
              value={lthr === undefined ? NOT_SET : `${lthr} bpm`}
              disabled={!canWrite('lthr')}
              onStep={(d) => step('lthr', d, 80, 220)}
            />
          </FieldRow>
          <FieldRow title={`${text.maxHeartRate} – ${text.maxHeartRateLong}`} about={text.maxHeartRateAbout}>
            <Stepper
              ctx={ctx}
              name={text.maxHeartRate}
              testId="max-heart-rate"
              value={maxHeartRate === undefined ? NOT_SET : `${maxHeartRate} bpm`}
              disabled={!canWrite('maxHeartRate')}
              onStep={(d) => step('maxHeartRate', d, 100, 230)}
            />
          </FieldRow>
        </div>
      </Panel>
    </EditorFrame>
  );
}
