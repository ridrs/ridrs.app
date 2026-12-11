// SPDX-License-Identifier: AGPL-3.0-or-later

import type { AthleteProfile } from '@ridrs/contracts';
import type { UiContext } from '@ridrs/ui-sdk';
import { useMessages } from '@ridrs/ui-sdk/react';
import { type ReactNode, type RefObject, useRef } from 'react';
import { messages } from './i18n/index.ts';
import { EditorFrame } from './parts.tsx';
import { FtpWindowSection } from './ftp-window.tsx';
import { lthrFollow, PerformanceFields } from './performance.tsx';
import type { AthleteProfileAccess, Zones } from './profile.ts';
import { ZonesEditorSection, zonesProblem } from './zones.tsx';

/**
 * The one editor of Me (ADR 0142), compact and plain: the performance values in one row, the power
 * and heart rate zones side by side below (one below the other on a narrow page), saved together with
 * one Save changes. Watts and bpm follow a changed FTP or LTHR at
 * once; heart rate zones without changes of their own move with a new LTHR as saving moves them.
 */
export function ProfileEditor({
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
  const { profile, editor, source, dirty, saving, reset, close, save } = access;
  const page = useRef<HTMLDivElement>(null);
  const { along } = lthrFollow(access);
  // The profile as it will be saved: the draft's values over the saved ones.
  const effective = profile ? ({ ...profile, ...along, ...editor.draft } as AthleteProfile) : undefined;
  const powerZones = effective?.powerZones as Zones | undefined;
  const heartRateZones = effective?.heartRateZones as Zones | undefined;
  const invalid = [powerZones, heartRateZones].some((zones) => zones !== undefined && zonesProblem(zones) !== undefined);

  const readOnly =
    source && !source.writable
      ? text.readOnly(source.label)
      : access.weightOnly
        ? text.weightOnlyWritable(source?.label ?? '')
        : undefined;

  // "Enter FTP" or "Enter LTHR" at the zones: the value's field, above on the same page.
  const toReference = (field: 'ftp' | 'lthr') =>
    page.current?.querySelector<HTMLInputElement>(`input[data-testid="${field}"]`)?.focus();

  return (
    <EditorFrame
      ctx={ctx}
      heading={text.editProfile}
      dirty={dirty}
      saving={saving}
      invalid={invalid}
      readOnlyNote={readOnly}
      refusalNote={refusalNote}
      resetLabel={text.resetToSaved}
      resetDisabled={!dirty}
      saveRef={saveRef}
      onReset={() => reset()}
      onCancel={close}
      onSave={() => save(along)}
      testId="profile-editor"
    >
      <div ref={page} className="me-ed-sections">
        <PerformanceFields ctx={ctx} access={access} />
        <FtpWindowSection ctx={ctx} {...(access.source?.label ? { providerLabel: access.source.label } : {})} />
        <div className="me-ed-zone-columns">
          <ZonesEditorSection
          ctx={ctx}
          kind="power"
          access={access}
          profile={effective}
          zones={powerZones}
          onEnterReference={() => toReference('ftp')}
        />
        <ZonesEditorSection
          ctx={ctx}
          kind="heartRate"
          access={access}
          profile={effective}
          zones={heartRateZones}
          onEnterReference={() => toReference('lthr')}
        />
        </div>
      </div>
    </EditorFrame>
  );
}
