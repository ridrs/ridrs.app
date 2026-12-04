// SPDX-License-Identifier: AGPL-3.0-or-later

import { DEFAULT_PROVIDER } from '@ridrs/contracts';
import { localizeNumber, type UiContext } from '@ridrs/ui-sdk';
import { useLanguage, useMessages } from '@ridrs/ui-sdk/react';
import { heartRateZonesForLthr, recognizeZones } from '@ridrs/workout';
import { NumberField } from './fields.tsx';
import { messages } from './i18n/index.ts';
import { NOT_SET } from './parts.tsx';
import type { AthleteProfileAccess, ProfileChange } from './profile.ts';

/** Where the first step of an unset value starts from: a place on the scale, never an estimate. */
const FIRST = { ftp: 200, weight: 75, lthr: 160, maxHeartRate: 185 } as const;

type Value = keyof typeof FIRST;

/**
 * What a changed LTHR in the draft moves along (ADR 0142): heart rate zones follow it in the same
 * save, where the source lets them change (a model's zones as published are calculated again,
 * others keep their shares).
 */
export function lthrFollow(access: AthleteProfileAccess): {
  readonly movesZones: boolean;
  readonly along: ProfileChange;
} {
  const { profile, editor, canWrite } = access;
  const lthr = (editor.draft.lthr as number | undefined) ?? profile?.lthr;
  const heartRateZones = profile?.heartRateZones;
  const oldLthr = profile?.lthr;
  const movesZones =
    lthr !== profile?.lthr && lthr !== undefined && oldLthr !== undefined && heartRateZones !== undefined;
  const along: ProfileChange =
    movesZones && canWrite('heartRateZones')
      ? { heartRateZones: heartRateZonesForLthr(heartRateZones, oldLthr, lthr) }
      : {};
  return { movesZones, along };
}

/**
 * The performance values in the editor (ADR 0142), one row of plain fields: FTP, weight, LTHR and
 * maximum heart rate, W/kg calculated beside them. Under the row, only once something changed, what
 * saving changes: power zones keep their % FTP, heart rate zones follow a new LTHR, the maximum heart
 * rate changes no zones.
 */
export function PerformanceFields({
  ctx,
  access,
}: {
  readonly ctx: UiContext;
  readonly access: AthleteProfileAccess;
}) {
  const text = useMessages(ctx, messages);
  const language = useLanguage(ctx);
  const { profile, editor, canWrite, change, source } = access;
  const value = (name: Value): number | undefined => (editor.draft[name] as number | undefined) ?? profile?.[name];
  const changed = (name: Value) => value(name) !== profile?.[name];

  const ftp = value('ftp');
  const weight = value('weight');
  const wattsPerKg =
    ftp !== undefined && weight !== undefined ? localizeNumber((ftp / weight).toFixed(2), language) : undefined;

  const heartRateZones = profile?.heartRateZones;
  const { movesZones } = lthrFollow(access);
  const powerModel = profile?.powerZones ? recognizeZones('power', profile.powerZones).model : undefined;
  const heartRate = heartRateZones ? recognizeZones('heartRate', heartRateZones, profile?.lthr) : undefined;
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

  const field = (
    name: Value,
    label: string,
    about: string,
    unit: string,
    testId: string,
    limits: { step: number; min: number; max: number; decimals?: number },
  ) => (
    <div className="me-ed-value" title={about}>
      <span className="me-ed-label">{label}</span>
      <NumberField
        value={value(name)}
        unit={unit}
        label={label}
        first={FIRST[name]}
        {...limits}
        disabled={!canWrite(name)}
        testId={testId}
        onChange={(next) => change({ [name]: next })}
      />
    </div>
  );

  return (
    <section className="me-ed-section" data-testid="performance-editor">
      <h2 className="me-ed-h">{text.performance}</h2>
      <div className="me-ed-values">
        {field('ftp', text.ftp, text.ftpAbout, 'W', 'ftp', { step: 5, min: 50, max: 600 })}
        {field('weight', text.weight, text.weightAbout, 'kg', 'weight', { step: 0.5, min: 30, max: 200, decimals: 1 })}
        {field('lthr', text.lthr, text.lthrAbout, 'bpm', 'lthr', { step: 1, min: 80, max: 220 })}
        {field('maxHeartRate', text.maxHeartRate, text.maxHeartRateAbout, 'bpm', 'max-heart-rate', {
          step: 1,
          min: 100,
          max: 230,
        })}
        <div className="me-ed-value me-ed-wkg">
          <span className="me-ed-label">{text.wkg}</span>
          <output data-testid="watts-per-kg">{wattsPerKg ? `${wattsPerKg} W/kg` : NOT_SET}</output>
        </div>
      </div>
      {impacts.length > 0 ? (
        <ul className="me-ed-impacts" data-testid="save-impact" aria-label={text.whenSaved}>
          {impacts.map((impact) => (
            <li key={impact.key}>{impact.line}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
